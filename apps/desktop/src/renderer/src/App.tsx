import { useCallback, useEffect, useRef, useState, type DragEvent, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { isRepoArchived, type RepoRecord } from '@gitreedesk/shared'
import { api } from './api'
import { createBuiltinCommands, type BuiltinContext } from './commands/builtin'
import { AboutDialog } from './components/AboutDialog'
import { AppShell } from './components/AppShell'
import { CommandPalette } from './components/CommandPalette'
import { OutputPanel } from './components/OutputPanel'
import { PerfOverlay } from './components/PerfOverlay'
import { QuickOpen } from './components/QuickOpen'
import { QuickPick } from './components/QuickPick'
import { StatusBar } from './components/StatusBar'
import { TerminalPanel } from './components/TerminalPanel'
import { ToastHost } from './components/ToastHost'
import { TrustDialog } from './components/TrustDialog'
import { UpdateDialog } from './components/UpdateDialog'
import { UpdateNotice } from './components/UpdateNotice'
import { WelcomeView } from './components/WelcomeView'
import { ExternalToolPicker } from './components/ExternalToolPicker'
import { CommandsProvider, useCommands } from './contexts/commands'
import { EditorProvider, useEditor } from './contexts/editor'
import { ExternalToolsProvider } from './contexts/external-tools'
import { GraphProvider, useGraph } from './contexts/graph'
import { OperationsProvider } from './contexts/operations'
import { useOperations } from './contexts/operations-context'
import { RepoPickerProvider, useRepoPicker } from './contexts/repo-picker'
import { SearchProvider, useSearch } from './contexts/search'
import { SettingsProvider, useSettings, type InitialSettings } from './contexts/settings'
import { SubmodulesProvider, useSubmodules } from './contexts/submodules'
import { TerminalProvider, useTerminal } from './contexts/terminal'
import { ShellLayoutProvider, useShellLayout } from './contexts/layout'
import { TreeUiProvider, useTreeUi } from './contexts/tree'
import { UpdateProvider, useUpdate } from './contexts/update'
import { WorkspaceProvider, useWorkspace } from './contexts/workspace'
import { installButtonTooltips } from './lib/button-tooltips'
import { nextTheme } from './theme'
import { allColumns, findColumn } from './shell/layout-model'
import { checkoutKey, fetchAllTargets } from './tree/repos-model'

/** Keeps quick restores from flashing the message; slower ones still show it. */
function RestoringSplash(): JSX.Element {
  const { t } = useTranslation()
  const [showText, setShowText] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setShowText(true), 200)
    return () => window.clearTimeout(timer)
  }, [])
  return (
    <div
      className="flex min-h-0 flex-1 items-center justify-center text-sm text-muted"
      aria-busy="true"
    >
      {showText ? t('welcome.restoring') : null}
    </div>
  )
}

const TRUST_PROMPTED_KEY = 'trust.promptedRoots'

function persist(key: string, value: unknown): void {
  void api.invoke('ui-state:set', { key, value }).catch((error: unknown) => {
    console.error(`[app] persisting ${key} failed`, error)
  })
}

export function App({ initialSettings }: { initialSettings: InitialSettings }): JSX.Element {
  return (
    <SettingsProvider initial={initialSettings}>
      <CommandsProvider>
        <ShellLayoutProvider>
          <WorkspaceProvider>
            <TreeUiProvider>
              <SearchProvider>
                <EditorProvider>
                  <GraphProvider>
                    <TerminalProvider>
                      <ExternalToolsProvider>
                        <SubmodulesProvider>
                          <OperationsProvider>
                            <UpdateProvider>
                              <RepoPickerProvider>
                                <AppRoot />
                              </RepoPickerProvider>
                            </UpdateProvider>
                          </OperationsProvider>
                        </SubmodulesProvider>
                      </ExternalToolsProvider>
                    </TerminalProvider>
                  </GraphProvider>
                </EditorProvider>
              </SearchProvider>
            </TreeUiProvider>
          </WorkspaceProvider>
        </ShellLayoutProvider>
      </CommandsProvider>
    </SettingsProvider>
  )
}

function AppRoot(): JSX.Element {
  const { t } = useTranslation()
  const settings = useSettings()
  const workspace = useWorkspace()
  const tree = useTreeUi()
  const search = useSearch()
  const layout = useShellLayout()
  const editor = useEditor()
  const graph = useGraph()
  const repoPicker = useRepoPicker()
  const operations = useOperations()
  const submodules = useSubmodules()
  const terminal = useTerminal()
  const update = useUpdate()
  const { registry, keybindings } = useCommands()
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [trustPromptedRoots, setTrustPromptedRoots] = useState<readonly string[]>([])
  const [dropActive, setDropActive] = useState(false)
  const [perfOpen, setPerfOpen] = useState(false)
  const [aboutOpen, setAboutOpen] = useState(false)
  const dragDepth = useRef(0)

  const builtinRef = useRef<BuiltinContext | null>(null)

  const eligibleRecords = (): RepoRecord[] => {
    const records = workspace.descriptor?.records ?? []
    return records.filter(
      (record) =>
        record.gitDir.length > 0 && !isRepoArchived(workspace.descriptor?.config, record.relPath)
    )
  }

  // Global Git commands carry no implicit current checkout: a single candidate runs
  // directly, otherwise the user picks the target repository for this action.
  const pickTarget = async (
    filter?: (record: RepoRecord) => boolean
  ): Promise<RepoRecord | null> => {
    const candidates = eligibleRecords().filter((record) => filter === undefined || filter(record))
    if (candidates.length === 0) return null
    if (candidates.length === 1) return candidates[0] ?? null
    return repoPicker.pickRepository(filter === undefined ? undefined : { filter })
  }

  const withRepo = (
    task: (record: RepoRecord) => void | Promise<void>,
    filter?: (record: RepoRecord) => boolean
  ): void => {
    void pickTarget(filter).then(async (record) => {
      if (record !== null) await task(record)
    })
  }

  const resolveSyncTarget = async (
    record: RepoRecord
  ): Promise<{ record: RepoRecord; branch: string; hasUpstream: boolean } | null> => {
    if (record === null || record.kind === 'bare' || record.gitDir.length === 0) return null
    let status = workspace.statuses.get(record.gitDir)?.status ?? null
    if (status === null) {
      try {
        status = (await api.invoke('git:status', { gitDir: record.gitDir, refresh: true })).status
      } catch {
        return null
      }
    }
    const branch = status.head.ref
    if (branch === null) return null
    return { record, branch, hasUpstream: status.upstream !== null }
  }

  const nonBare = (record: RepoRecord): boolean => record.kind !== 'bare'
  const hasSubmodules = (record: RepoRecord): boolean =>
    (submodules.submodulesFor(record)?.length ?? 0) > 0

  builtinRef.current = {
    openFolder: () => {
      void (async () => {
        try {
          const { path } = await api.invoke('workspace:pick')
          if (path !== null) await workspace.open(path)
        } catch (error) {
          console.error('[app] open folder failed', error)
        }
      })()
    },
    closeFolder: () => void workspace.close(),
    rescan: () => void workspace.rescan(),
    toggleSidebar: () => {
      const collapsed = allColumns(layout.layout).some((column) => !column.collapsed)
      layout.setAllPanelsCollapsed(collapsed)
    },
    showExplorer: () => {
      layout.setPanelCollapsed('explorer', false)
      tree.setView('explorer')
    },
    showRepos: () => {
      layout.setPanelCollapsed('explorer', false)
      tree.setView('repos')
    },
    showScm: () => {
      const column = findColumn(layout.layout, 'scm')
      if (column !== null && column.collapsed) {
        layout.setPanelCollapsed('scm', false)
        tree.requestScmFocus()
      } else if (column !== null) {
        layout.togglePanel('scm')
      }
    },
    showSearch: () => {
      layout.setPanelCollapsed('search', false)
      search.requestFocus()
    },
    goToRepo: () => tree.openQuickPick(),
    selectAllRepos: () => tree.setScmDeselected([]),
    selectNoneRepos: () =>
      tree.setScmDeselected((workspace.descriptor?.records ?? []).map((record) => checkoutKey(record))),
    cycleTheme: () => void settings.setTheme(nextTheme(settings.theme)),
    toggleLocale: () => void settings.setLocale(settings.locale === 'en' ? 'zh-Hans' : 'en'),
    openSettings: () => editor.openSettings(),
    openShortcuts: () => editor.openShortcuts(),
    trust: () => void workspace.setTrusted(true),
    revokeTrust: () => void workspace.setTrusted(false),
    togglePalette: () => setPaletteOpen((current) => !current),
    dismiss: () => {
      setPaletteOpen(false)
      tree.closeQuickPick()
      editor.closeQuickOpen()
    },
    hasWorkspace: () => workspace.descriptor !== null,
    isTrusted: () => workspace.descriptor?.trusted === true,
    hasExplorerActions: () => tree.explorerActions.current !== null,
    explorerHasCursor: () => tree.explorerActions.current?.hasCursor() ?? false,
    explorerNewFile: () => tree.explorerActions.current?.newFile(),
    explorerNewFolder: () => tree.explorerActions.current?.newFolder(),
    explorerRename: () => tree.explorerActions.current?.rename(),
    explorerDelete: () => tree.explorerActions.current?.remove(),
    explorerReveal: () => tree.explorerActions.current?.reveal(),
    explorerCopyPath: () => tree.explorerActions.current?.copyPath(),
    explorerOpenInEditor: () => tree.explorerActions.current?.openInEditor(),
    explorerSelectForCompare: () => tree.explorerActions.current?.selectForCompare(),
    explorerCanCompare: () => tree.explorerActions.current?.canCompareWithSelection() ?? false,
    explorerCompareWithSelected: () => tree.explorerActions.current?.compareWithSelection(),
    scmCanStage: () => tree.scmActions.current?.canStage() ?? false,
    scmCanUnstage: () => tree.scmActions.current?.canUnstage() ?? false,
    scmCanDiscard: () => tree.scmActions.current?.canDiscard() ?? false,
    scmStageSelected: () => tree.scmActions.current?.stageSelected(),
    scmUnstageSelected: () => tree.scmActions.current?.unstageSelected(),
    scmDiscardSelected: () => tree.scmActions.current?.discardSelected(),
    editorCanSave: () => editor.canSaveActive(),
    editorSave: () => editor.saveActiveFile(),
    editorHasTab: () => editor.activeId !== null,
    editorCloseTab: () => {
      const activeId = editor.activeId
      if (activeId !== null) editor.requestClose([activeId])
    },
    editorQuickOpen: () => editor.openQuickOpen(),
    editorCanNavigateBack: () => editor.canNavigateBack(),
    editorNavigateBack: () => editor.navigateBack(),
    editorCanNavigateForward: () => editor.canNavigateForward(),
    editorNavigateForward: () => editor.navigateForward(),
    diffCanNavigate: () => editor.canNavigateDiff(),
    diffNavigate: (direction) => editor.navigateDiff(direction),
    commitCanRun: () => tree.commitActions.current?.canCommit() ?? false,
    commitStaged: () => tree.commitActions.current?.commit(),
    gitBranches: () => withRepo((record) => operations.openBranches(record), nonBare),
    gitCreateBranch: () => withRepo((record) => operations.openCreateBranch(record), nonBare),
    gitOpenGraph: () => withRepo((record) => graph.openGraph(record)),
    gitOpenWorkspaceActivity: () => graph.openWorkspaceActivity(),
    gitMergeInto: () => withRepo((record) => operations.openBranches(record), nonBare),
    gitRebaseCurrent: () => withRepo((record) => operations.openBranches(record), nonBare),
    gitFetch: () => {
      const selected = tree.reposActions.current?.selectedRecords() ?? []
      if (selected.length > 0) {
        operations.fetchRepos(selected)
        return
      }
      withRepo((record) => operations.fetchRepos([record]))
    },
    gitFetchAll: () => operations.fetchAllRepos(),
    gitPull: () => {
      withRepo(async (record) => {
        const target = await resolveSyncTarget(record)
        if (target !== null) operations.pullRepos([target.record])
      }, nonBare)
    },
    gitPush: () => {
      withRepo(async (record) => {
        const target = await resolveSyncTarget(record)
        if (target !== null) {
          operations.pushBranch(target.record, target.branch, { hasUpstream: target.hasUpstream })
        }
      }, nonBare)
    },
    gitRemotes: () => withRepo((record) => operations.openRemotes(record)),
    gitTags: () => withRepo((record) => operations.openTags(record)),
    gitStashCreate: () => withRepo((record) => operations.openStashCreate(record), nonBare),
    gitStashes: () => withRepo((record) => operations.openStashes(record), nonBare),
    gitRestoreBackup: () => withRepo((record) => operations.openBackupRestore(record)),
    gitNewWorktree: () => withRepo((record) => operations.openCreateWorktree(record), nonBare),
    gitUpdateSubmodules: () =>
      withRepo((record) => operations.updateSubmodules(record), hasSubmodules),
    gitHasTarget: () => eligibleRecords().length > 0,
    gitHasRepos: () => (workspace.descriptor?.records.length ?? 0) > 0,
    gitCanFetchAll: () =>
      fetchAllTargets(workspace.descriptor?.records ?? [], workspace.descriptor?.config).length > 0,
    gitHasGraph: () => eligibleRecords().some((record) => record.gitDir.length > 0),
    gitHasSubmodules: () => eligibleRecords().some((record) => hasSubmodules(record)),
    gitCanSync: () => eligibleRecords().some((record) => nonBare(record)),
    gitHasWorktree: () => eligibleRecords().some((record) => nonBare(record)),
    toggleOutput: () => operations.setOutputOpen(!operations.outputOpen),
    toggleTerminal: () => terminal.toggle(),
    newTerminal: () => {
      const dir = terminal.newTerminalDir
      if (dir !== null) terminal.open(dir)
    },
    closeTerminal: () => {
      const id = terminal.activeId
      if (id !== null) terminal.closeSession(id)
    },
    terminalHasSession: () => terminal.sessions.length > 0,
    openAbout: () => setAboutOpen(true),
    checkForUpdates: () => update.check(),
    togglePerfOverlay: () => setPerfOpen((current) => !current)
  }

  const getBuiltin = useCallback((): BuiltinContext => {
    const context = builtinRef.current
    if (context === null) throw new Error('The builtin command context is not ready')
    return context
  }, [])

  useEffect(() => {
    for (const definition of createBuiltinCommands(getBuiltin)) registry.register(definition)
  }, [registry, getBuiltin])

  useEffect(() => {
    return api.on('app:command', (event) => {
      void registry.execute(event.command).catch((error: unknown) => {
        console.error(`[app] command ${event.command} failed`, error)
      })
    })
  }, [registry])

  useEffect(() => keybindings.attach(window), [keybindings])

  useEffect(() => installButtonTooltips(), [])

  // Quick commands of the resolved directory surface in the palette by their literal names.
  const quickRunRef = useRef(terminal.quickRun)
  quickRunRef.current = terminal.quickRun

  useEffect(() => {
    const resolution = terminal.resolution
    if (resolution === null) return
    const definitions = resolution.info.quickCommands.map((command) => ({
      id: `terminal.quickRun:${command.name}`,
      title: command.name,
      categoryKey: 'commands.categories.terminal',
      run: () => quickRunRef.current(resolution.dir, command.name)
    }))
    for (const definition of definitions) registry.register(definition)
    return () => {
      for (const definition of definitions) registry.unregister(definition.id)
    }
  }, [terminal.resolution, registry])

  useEffect(() => {
    let live = true
    api.invoke('ui-state:get', { key: TRUST_PROMPTED_KEY }).then(
      ({ value }) => {
        if (live && Array.isArray(value)) {
          setTrustPromptedRoots(value.filter((item): item is string => typeof item === 'string'))
        }
      },
      () => {}
    )
    return () => {
      live = false
    }
  }, [])

  const onDragEnter = (event: DragEvent<HTMLDivElement>): void => {
    if (!event.dataTransfer.types.includes('Files')) return
    dragDepth.current += 1
    setDropActive(true)
  }

  const onDragOver = (event: DragEvent<HTMLDivElement>): void => {
    if (event.dataTransfer.types.includes('Files')) event.preventDefault()
  }

  const onDragLeave = (): void => {
    dragDepth.current = Math.max(0, dragDepth.current - 1)
    if (dragDepth.current === 0) setDropActive(false)
  }

  const onDrop = (event: DragEvent<HTMLDivElement>): void => {
    dragDepth.current = 0
    setDropActive(false)
    const file = event.dataTransfer.files[0]
    if (file === undefined) return
    event.preventDefault()
    const path = api.getPathForFile(file)
    if (path.length > 0) void workspace.open(path)
  }

  const descriptor = workspace.descriptor
  const trustPrompt =
    descriptor !== null && !descriptor.trusted && !trustPromptedRoots.includes(descriptor.root)

  return (
    <div
      className="relative flex h-full flex-col bg-canvas text-ink"
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {workspace.restoring ? (
        <RestoringSplash />
      ) : descriptor === null ? (
        <WelcomeView />
      ) : (
        <>
          <AppShell />
          <TerminalPanel />
          <OutputPanel />
        </>
      )}
      <StatusBar />
      {paletteOpen && (
        <CommandPalette
          registry={registry}
          keybindings={keybindings}
          onClose={() => setPaletteOpen(false)}
        />
      )}
      {tree.quickPickOpen && <QuickPick />}
      {editor.quickOpen && <QuickOpen />}
      <ExternalToolPicker />
      <ToastHost />
      {import.meta.env.DEV && perfOpen && <PerfOverlay />}
      {aboutOpen && <AboutDialog onClose={() => setAboutOpen(false)} />}
      <UpdateNotice />
      <UpdateDialog />
      {trustPrompt && descriptor !== null && (
        <TrustDialog
          root={descriptor.root}
          onDecide={(trusted) => {
            const next = [...trustPromptedRoots, descriptor.root]
            setTrustPromptedRoots(next)
            persist(TRUST_PROMPTED_KEY, next)
            void workspace.setTrusted(trusted)
          }}
        />
      )}
      {dropActive && (
        <div className="pointer-events-none absolute inset-1 z-30 rounded-md border-2 border-dashed border-accent/70 bg-accent/5" />
      )}
    </div>
  )
}
