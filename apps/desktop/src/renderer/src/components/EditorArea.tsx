import { useCallback, useEffect, useMemo, useState, type JSX, type MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { RepoRecord, TabLayoutValue } from '@gitreedesk/shared'
import { api } from '../api'
import {
  tabLabel,
  useEditor,
  type EditorTab,
  type FileDiffTab,
  type FileTab,
  type FileViewMode
} from '../contexts/editor'
import { useExternalTools } from '../contexts/external-tools'
import { useSettings } from '../contexts/settings'
import { useTreeUi } from '../contexts/tree'
import { useWorkspace } from '../contexts/workspace'
import { loadMonaco } from '../editor/monaco'
import { notifyError } from '../notify'
import { normalizeTabLayout, resolveTheme } from '../theme'
import { useSettingValue } from '../use-setting-value'
import { CompareFilesView } from './CompareFilesView'
import { ContextMenu, type ContextMenuItem } from './ContextMenu'
import { FileDiffView } from './FileDiffView'
import { FileEditor } from './FileEditor'
import { GraphView } from './GraphView'
import { KeyboardShortcutsView } from './KeyboardShortcutsView'
import { PromptDialog } from './PromptDialog'
import { SettingsView } from './SettingsView'
import { WorkspaceOverview } from './WorkspaceOverview'
import {
  GraphIcon,
  HorizontalTabsIcon,
  SettingsIcon,
  VerticalTabsIcon
} from './icons'
import { FileTypeIcon } from './FileTypeIcon'

const THEME_DARK = 'gtd-dark'
const THEME_LIGHT = 'gtd-light'

function baseName(path: string): string {
  const index = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return index >= 0 ? path.slice(index + 1) : path
}

/** Per-kind tab icon, with file-type specific icons for file-backed tabs. */
function tabIcon(tab: EditorTab): JSX.Element | null {
  switch (tab.kind) {
    case 'file':
      return <FileTypeIcon name={tab.name} className="size-3.5" />
    case 'commit':
      return <FileTypeIcon name={baseName(tab.path)} className="size-3.5" />
    case 'compare':
      return <FileTypeIcon name={baseName(tab.rightPath)} className="size-3.5" />
    case 'graph':
      return <GraphIcon className="size-3.5 shrink-0 text-muted" />
    case 'settings':
      return <SettingsIcon className="size-3.5 shrink-0 text-muted" />
    default:
      return null
  }
}

function defineThemes(monaco: Awaited<ReturnType<typeof loadMonaco>>): void {
  monaco.editor.defineTheme(THEME_DARK, {
    base: 'vs-dark',
    inherit: true,
    rules: [],
    colors: { 'editor.background': '#121214' }
  })
  monaco.editor.defineTheme(THEME_LIGHT, {
    base: 'vs',
    inherit: true,
    rules: [],
    colors: { 'editor.background': '#ffffff' }
  })
}

export function EditorArea(): JSX.Element {
  const editor = useEditor()
  const { theme } = useSettings()
  const [tabLayout, setTabLayout] = useSettingValue<TabLayoutValue>(
    ['appearance', 'tabLayout'],
    'horizontal',
    normalizeTabLayout
  )
  const vertical = tabLayout === 'vertical'

  useEffect(() => {
    let live = true
    let media: MediaQueryList | null = null
    let onSystemChange: (() => void) | null = null
    void loadMonaco().then((monaco) => {
      if (!live) return
      defineThemes(monaco)
      const apply = (): void => {
        const resolved = resolveTheme(theme, window.matchMedia('(prefers-color-scheme: dark)').matches)
        monaco.editor.setTheme(resolved === 'dark' ? THEME_DARK : THEME_LIGHT)
      }
      apply()
      media = window.matchMedia('(prefers-color-scheme: dark)')
      onSystemChange = apply
      media.addEventListener('change', apply)
    })
    return () => {
      live = false
      if (media !== null && onSystemChange !== null) media.removeEventListener('change', onSystemChange)
    }
  }, [theme])

  if (editor.tabs.length === 0) return <WorkspaceOverview />

  return (
    <div className={`flex min-h-0 flex-1 ${vertical ? 'flex-row' : 'flex-col'}`}>
      <TabStrip
        vertical={vertical}
        onToggleLayout={() => setTabLayout(vertical ? 'horizontal' : 'vertical')}
      />
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        {editor.tabs.map((tab) => (
          <div
            key={tab.id}
            data-tab-id={tab.id}
            data-active={tab.id === editor.activeId ? 'true' : undefined}
            className={tab.id === editor.activeId ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}
          >
            {tab.kind === 'file' ? (
              <FileTabView tab={tab} active={tab.id === editor.activeId} />
            ) : tab.kind === 'graph' ? (
              <GraphView tab={tab} />
            ) : tab.kind === 'settings' ? (
              <SettingsView />
            ) : tab.kind === 'shortcuts' ? (
              <KeyboardShortcutsView />
            ) : tab.kind === 'compare' ? (
              <CompareFilesView tab={tab} />
            ) : (
              <FileDiffView tab={tab} />
            )}
          </div>
        ))}
        {editor.closePrompt !== null && <ClosePrompt />}
      </div>
    </div>
  )
}

const VIEW_MODES: readonly FileViewMode[] = ['file', 'unstaged', 'staged']

/** Which standard comparison a file tab currently shows; custom comparisons highlight none. */
function viewModeOf(tab: FileTab): FileViewMode | 'custom' {
  if (tab.view !== 'diff' || tab.diff === undefined) return 'file'
  const { from, to } = tab.diff
  if (from.kind === 'index' && to.kind === 'worktree') return 'unstaged'
  if (from.kind === 'rev' && from.rev === 'HEAD' && to.kind === 'index') return 'staged'
  return 'custom'
}

/**
 * One tab per file: the editable document stays mounted (so unsaved edits survive) while the
 * diff views take its place, and both headers share the File / Changes / Staged switcher.
 */
function FileTabView({ tab, active }: { tab: FileTab; active: boolean }): JSX.Element {
  const view = tab.view === 'diff' && tab.diff !== undefined ? 'diff' : 'file'
  const [fileMounted, setFileMounted] = useState(view === 'file')

  useEffect(() => {
    if (view === 'file') setFileMounted(true)
  }, [view])

  const switcher = tab.repo !== undefined ? <FileViewSwitcher tab={tab} /> : undefined

  return (
    <>
      {fileMounted && (
        <div className={view === 'file' ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>
          <FileEditor tab={tab} active={active && view === 'file'} headerExtra={switcher} />
        </div>
      )}
      {view === 'diff' && tab.repo !== undefined && tab.diff !== undefined && (
        <FileDiffView tab={tab as FileDiffTab} headerExtra={switcher} />
      )}
    </>
  )
}

function FileViewSwitcher({ tab }: { tab: FileTab }): JSX.Element {
  const { t } = useTranslation()
  const editor = useEditor()
  const current = viewModeOf(tab)
  return (
    <div
      role="group"
      aria-label={t('editor.viewSwitcher')}
      className="flex shrink-0 items-center rounded-md bg-ink/5 p-0.5 text-xs"
    >
      {VIEW_MODES.map((mode) => (
        <button
          key={mode}
          type="button"
          aria-pressed={current === mode}
          title={t(`editor.viewHints.${mode}`)}
          className={`rounded px-1.5 py-0.5 whitespace-nowrap ${
            current === mode ? 'bg-panel text-ink shadow-sm' : 'text-muted hover:text-ink'
          }`}
          onClick={() => editor.setFileView(tab.id, mode)}
        >
          {t(`editor.views.${mode}`)}
        </button>
      ))}
    </div>
  )
}

function TabStrip({
  vertical,
  onToggleLayout
}: {
  vertical: boolean
  onToggleLayout: () => void
}): JSX.Element {
  const { t } = useTranslation()
  const editor = useEditor()
  const externalTools = useExternalTools()
  const tree = useTreeUi()
  const workspace = useWorkspace()
  const [menu, setMenu] = useState<{ x: number; y: number; tab: EditorTab } | null>(null)
  const [renaming, setRenaming] = useState<FileTab | null>(null)

  const copyPath = useCallback((text: string): void => {
    void api.invoke('app:copyText', { text }).catch((error: unknown) => {
      notifyError(error instanceof Error ? error.message : String(error))
    })
  }, [])

  const renameTab = useCallback(
    async (tab: FileTab, newName: string): Promise<void> => {
      try {
        if (editor.dirtyIds.has(tab.id)) {
          const actions = editor.fileActions.current.get(tab.id)
          const saved = actions === undefined ? true : await actions.save()
          if (!saved) return
        }
        const { path } = await api.invoke('fs:rename', { path: tab.path, newName })
        editor.remapFileTab(tab.path, path)
        setRenaming(null)
      } catch (error) {
        notifyError(error instanceof Error ? error.message : String(error))
      }
    },
    [editor]
  )

  const validateTabName = useCallback(
    (value: string): string | null => {
      const name = value.trim()
      if (
        name.length === 0 ||
        name === '.' ||
        name === '..' ||
        /[/\\\u0000-\u001f]/.test(name)
      ) {
        return t('explorer.errors.invalidName')
      }
      return null
    },
    [t]
  )

  const absolutePath = useCallback((tab: EditorTab): string | null => {
    if (tab.kind === 'file') return tab.path
    if (tab.kind === 'graph') return tab.repo.repoPath
    if (tab.kind === 'settings' || tab.kind === 'shortcuts' || tab.kind === 'compare') return null
    return `${tab.repo.repoPath}/${tab.path}`
  }, [])

  const repoForTab = useCallback(
    (tab: EditorTab, path: string): RepoRecord | null => {
      const records = workspace.descriptor?.records ?? []
      if (tab.kind === 'commit' || tab.kind === 'graph') {
        const direct = records.find((record) => record.gitDir === tab.repo.gitDir)
        if (direct !== undefined) return direct
      } else if (tab.kind === 'file' && tab.repo !== undefined) {
        const direct = records.find((record) => record.gitDir === tab.repo?.gitDir)
        if (direct !== undefined) return direct
      }
      // File tabs opened from outside the tree may lack RepoTabInfo; fall back to the
      // deepest checkout containing the path.
      let best: RepoRecord | null = null
      for (const record of records) {
        if (record.gitDir.length === 0) continue
        if (path !== record.path && !path.startsWith(`${record.path}/`)) continue
        if (best === null || record.path.length > best.path.length) best = record
      }
      return best
    },
    [workspace.descriptor]
  )

  const menuItems = useCallback(
    (tab: EditorTab): ContextMenuItem[] => {
      const tabs = editor.tabs
      const index = tabs.findIndex((item) => item.id === tab.id)
      const items: ContextMenuItem[] = [
        {
          label: t('tabs.close'),
          ...(tab.id === editor.activeId ? { command: 'editor.closeTab' } : {}),
          onSelect: () => editor.requestClose([tab.id])
        },
        {
          label: t('tabs.closeLeft'),
          disabled: index < 1,
          onSelect: () => editor.closeLeft(tab.id)
        },
        {
          label: t('tabs.closeRight'),
          disabled: index === -1 || index === tabs.length - 1,
          onSelect: () => editor.closeRight(tab.id)
        },
        { label: t('tabs.closeOthers'), disabled: tabs.length < 2, onSelect: () => editor.closeOthers(tab.id) },
        { label: t('tabs.closeAll'), onSelect: () => editor.closeAll() },
        { label: '', separator: true },
        {
          label: t(vertical ? 'tabs.switchToHorizontal' : 'tabs.switchToVertical'),
          onSelect: onToggleLayout
        }
      ]
      const path = absolutePath(tab)
      if (path === null) return items
      const fileItems: ContextMenuItem[] = [{ label: '', separator: true }]
      if (tab.kind === 'file') {
        fileItems.push({ label: t('menu.rename'), onSelect: () => setRenaming(tab) })
      }
      fileItems.push(
        { label: t('menu.copyPath'), onSelect: () => copyPath(path) },
        {
          label: t('menu.openWith'),
          onSelect: () =>
            externalTools.openWith({
              path,
              kind: tab.kind === 'graph' ? 'dir' : 'file'
            })
        },
        {
          label: t('menu.reveal'),
          onSelect: () => {
            void api.invoke('fs:reveal', { path }).catch((error: unknown) => {
              notifyError(error instanceof Error ? error.message : String(error))
            })
          }
        }
      )
      const repo = repoForTab(tab, path)
      fileItems.push(
        // Keep revealing in the OS file manager apart from in-app panel locations.
        { label: '', separator: true },
        {
          label: t('menu.revealInExplorer'),
          onSelect: () => tree.requestExplorerReveal(path)
        },
        {
          label: t('menu.revealInRepos'),
          disabled: repo === null,
          onSelect: () => {
            if (repo !== null) tree.requestRepoFocus(repo.path)
          }
        },
        {
          label: t('menu.revealInScm'),
          disabled: repo === null,
          onSelect: () => {
            if (repo !== null) tree.requestScmReveal(path)
          }
        }
      )
      return [...items, ...fileItems]
    },
    [absolutePath, copyPath, editor, externalTools, repoForTab, t, tree, vertical, onToggleLayout]
  )

  const toggleLabel = t(vertical ? 'tabs.switchToHorizontal' : 'tabs.switchToVertical')

  return (
    <div
      className={
        vertical
          ? 'flex w-44 shrink-0 flex-col border-r border-line bg-panel'
          : 'flex h-9 shrink-0 items-stretch border-b border-line bg-panel'
      }
    >
      <div
        role="tablist"
        aria-orientation={vertical ? 'vertical' : 'horizontal'}
        className={
          vertical
            ? 'flex min-h-0 flex-1 flex-col overflow-y-auto'
            : 'flex min-w-0 flex-1 items-stretch overflow-x-auto'
        }
      >
      {editor.tabs.map((tab) => {
        const active = tab.id === editor.activeId
        const dirty = editor.dirtyIds.has(tab.id)
        const preview = tab.id === editor.previewId
        const label =
          tab.kind === 'settings'
            ? t('settings.title')
            : tab.kind === 'shortcuts'
              ? t('keyboard.title')
              : tabLabel(tab)
        return (
          <div
            key={tab.id}
            role="tab"
            aria-selected={active}
            title={absolutePath(tab) ?? label}
            className={`group flex shrink-0 cursor-default items-center gap-1.5 px-2.5 text-xs select-none ${
              vertical
                ? 'h-8 w-full border-b border-line'
                : 'h-full max-w-56 border-r border-line'
            } ${active ? 'bg-canvas text-ink' : 'text-muted hover:bg-ink/5 hover:text-ink'}`}
            onClick={() => {
              editor.activateTab(tab.id)
              editor.pinTab(tab.id)
            }}
            onDoubleClick={() => editor.pinTab(tab.id)}
            onAuxClick={(event: MouseEvent<HTMLDivElement>) => {
              if (event.button === 1) editor.requestClose([tab.id])
            }}
            onContextMenu={(event: MouseEvent<HTMLDivElement>) => {
              event.preventDefault()
              setMenu({ x: event.clientX, y: event.clientY, tab })
            }}
          >
            {tabIcon(tab)}
            {dirty && <span className="size-1.5 shrink-0 rounded-full bg-accent" />}
            <span className={`min-w-0 truncate ${vertical ? 'flex-1' : ''} ${preview ? 'italic' : ''}`}>
              {label}
            </span>
            <button
              type="button"
              tabIndex={-1}
              aria-label={t('tabs.close')}
              className={`shrink-0 rounded p-0.5 hover:bg-ink/10 hover:text-ink ${
                dirty ? '' : 'invisible group-hover:visible'
              }`}
              onClick={(event) => {
                event.stopPropagation()
                editor.requestClose([tab.id])
              }}
            >
              ✕
            </button>
          </div>
        )
      })}
      </div>

      <button
        type="button"
        title={toggleLabel}
        aria-label={toggleLabel}
        className={
          vertical
            ? 'flex h-8 shrink-0 items-center justify-center border-t border-line text-muted hover:bg-ink/5 hover:text-ink'
            : 'flex w-8 shrink-0 items-center justify-center border-l border-line text-muted hover:bg-ink/5 hover:text-ink'
        }
        onClick={onToggleLayout}
      >
        {vertical ? (
          <HorizontalTabsIcon className="size-4" />
        ) : (
          <VerticalTabsIcon className="size-4" />
        )}
      </button>

      {menu !== null && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={menuItems(menu.tab)}
          onClose={() => setMenu(null)}
        />
      )}

      {renaming !== null && (
        <PromptDialog
          title={t('menu.rename')}
          label={t('dialogs.nameLabel')}
          initialValue={renaming.name}
          submitLabel={t('dialogs.rename')}
          validate={validateTabName}
          onSubmit={(name) => void renameTab(renaming, name.trim())}
          onClose={() => setRenaming(null)}
        />
      )}
    </div>
  )
}

function ClosePrompt(): JSX.Element {
  const { t } = useTranslation()
  const editor = useEditor()
  const ids = editor.closePrompt ?? []
  const names = useMemo(
    () =>
      editor.tabs
        .filter((tab) => ids.includes(tab.id))
        .map((tab) =>
          tab.kind === 'settings'
            ? t('settings.title')
            : tab.kind === 'shortcuts'
              ? t('keyboard.title')
              : tabLabel(tab)
        ),
    [editor.tabs, ids, t]
  )
  const body =
    names.length === 1
      ? t('editor.closePromptOne', { name: names[0] ?? '' })
      : t('editor.closePromptMany', { count: names.length })

  return (
    <div className="fixed inset-0 z-40 flex justify-center bg-black/40 pt-32" onMouseDown={() => editor.resolveClosePrompt('cancel')}>
      <div
        role="alertdialog"
        aria-modal="true"
        className="h-fit w-full max-w-sm rounded-lg border border-line bg-panel p-4 shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <h2 className="text-sm font-semibold text-ink">{t('editor.closePromptTitle')}</h2>
        <p className="mt-2 text-sm break-words text-muted">{body}</p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            className="rounded px-3 py-1 text-sm text-muted hover:bg-ink/5 hover:text-ink"
            onClick={() => editor.resolveClosePrompt('cancel')}
          >
            {t('dialogs.cancel')}
          </button>
          <button
            type="button"
            className="rounded border border-line px-3 py-1 text-sm text-ink hover:bg-ink/5"
            onClick={() => editor.resolveClosePrompt('discard')}
          >
            {t('editor.closePromptDiscard')}
          </button>
          <button
            type="button"
            className="rounded bg-accent px-3 py-1 text-sm text-white hover:opacity-90"
            onClick={() => editor.resolveClosePrompt('save')}
          >
            {t('editor.closePromptSave')}
          </button>
        </div>
      </div>
    </div>
  )
}
