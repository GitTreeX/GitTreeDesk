import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type JSX,
  type PointerEvent as ReactPointerEvent
} from 'react'
import { useTranslation } from 'react-i18next'
import type { TerminalSessionInfo } from '@gitreedesk/shared'
import { useTerminal } from '../contexts/terminal'
import { useWorkspace } from '../contexts/workspace'
import {
  clampPanelHeight,
  DEFAULT_PANEL_HEIGHT,
  DEFAULT_TERMINAL_LAYOUT,
  sanitizePanelHeight,
  sanitizeTerminalLayout,
  sessionLabel,
  type TerminalLayout
} from '../lib/terminal'
import { buildTerminalTree, terminalDirAncestors, type TerminalDirNode } from '../lib/terminal-tree'
import { useUiState } from '../use-ui-state'
import { ContextMenu, type ContextMenuItem } from './ContextMenu'
import { FileTypeIcon } from './FileTypeIcon'
import { PromptDialog } from './PromptDialog'
import {
  ChevronDownIcon,
  ChevronRightIcon,
  ListIcon,
  PlusIcon,
  TerminalIcon,
  TreeIcon,
  XIcon
} from './icons'
import { TerminalView } from './TerminalView'

const NO_COLLAPSED_DIRS: readonly string[] = []

function sanitizeCollapsedDirs(stored: unknown): string[] | null {
  if (!Array.isArray(stored)) return null
  return stored.filter((entry): entry is string => typeof entry === 'string')
}

export function TerminalPanel(): JSX.Element | null {
  const { t } = useTranslation()
  const terminal = useTerminal()
  const workspace = useWorkspace()
  const [storedHeight, setStoredHeight] = useUiState<number>(
    'terminal.panelHeight',
    DEFAULT_PANEL_HEIGHT,
    sanitizePanelHeight
  )
  const [dragHeight, setDragHeight] = useState<number | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const [sessionMenu, setSessionMenu] = useState<{
    x: number
    y: number
    session: TerminalSessionInfo
  } | null>(null)
  const [dirMenu, setDirMenu] = useState<{ x: number; y: number; path: string } | null>(null)
  const [renaming, setRenaming] = useState<TerminalSessionInfo | null>(null)
  const [layout, setLayout] = useUiState<TerminalLayout>(
    'terminal.layout',
    DEFAULT_TERMINAL_LAYOUT,
    sanitizeTerminalLayout
  )
  const [collapsedDirs, setCollapsedDirs] = useUiState<string[]>(
    'terminal.collapsedDirs',
    [...NO_COLLAPSED_DIRS],
    sanitizeCollapsedDirs
  )
  const rootPath = workspace.descriptor?.root ?? null
  const tree = useMemo(
    () => buildTerminalTree(terminal.sessions, rootPath),
    [terminal.sessions, rootPath]
  )

  // Keep the active session's folder branch visible when it is chosen from outside the tree.
  useEffect(() => {
    if (layout !== 'tree' || terminal.activeSession === null) return
    const needed = terminalDirAncestors(terminal.activeSession.cwd, rootPath)
    const missing = needed.filter((path) => collapsedDirs.includes(path))
    if (missing.length === 0) return
    setCollapsedDirs(collapsedDirs.filter((path) => !missing.includes(path)))
  }, [layout, terminal.activeSession, rootPath, collapsedDirs, setCollapsedDirs])

  const onHandlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      event.preventDefault()
      const startY = event.clientY
      const startHeight = dragHeight ?? storedHeight
      let last = startHeight
      const onMove = (moveEvent: PointerEvent): void => {
        last = clampPanelHeight(startHeight + (startY - moveEvent.clientY))
        setDragHeight(last)
      }
      const onUp = (): void => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        setDragHeight(null)
        setStoredHeight(last)
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
    },
    [dragHeight, setStoredHeight, storedHeight]
  )

  if (!terminal.visible) return null

  const height = dragHeight ?? storedHeight
  const trusted = workspace.descriptor?.trusted === true
  const resolution = terminal.resolution

  const toggleDir = (path: string): void => {
    setCollapsedDirs(
      collapsedDirs.includes(path)
        ? collapsedDirs.filter((entry) => entry !== path)
        : [...collapsedDirs, path]
    )
  }

  const openSessionMenu = (event: { clientX: number; clientY: number; preventDefault: () => void }, session: TerminalSessionInfo): void => {
    event.preventDefault()
    setSessionMenu({ x: event.clientX, y: event.clientY, session })
  }

  const openDirMenu = (
    event: { clientX: number; clientY: number; preventDefault: () => void },
    path: string
  ): void => {
    event.preventDefault()
    setDirMenu({ x: event.clientX, y: event.clientY, path })
  }

  const sessionMenuItems = (session: TerminalSessionInfo): ContextMenuItem[] => [
    { label: t('terminal.rename'), onSelect: () => setRenaming(session) },
    {
      label: t('terminal.close'),
      ...(session.id === terminal.activeId ? { command: 'terminal.close' } : {}),
      onSelect: () => terminal.closeSession(session.id)
    }
  ]

  const renderDirNode = (node: TerminalDirNode, depth: number): JSX.Element => {
    const expanded = !collapsedDirs.includes(node.path)
    return (
      <div key={node.path}>
        <div
          className="group flex h-6 items-center pr-1 text-xs text-muted hover:text-ink"
          style={{ paddingLeft: 6 + depth * 14 }}
          onContextMenu={(event) => openDirMenu(event, node.path)}
        >
          <button
            type="button"
            aria-expanded={expanded}
            title={`${t('terminal.toggleDir')} · ${node.path}`}
            className="flex min-w-0 flex-1 items-center gap-1 rounded px-1 py-0.5 text-left hover:bg-ink/5"
            onClick={() => toggleDir(node.path)}
          >
            <ChevronRightIcon className={`size-3 shrink-0 ${expanded ? 'rotate-90' : ''}`} />
            <FileTypeIcon
              name={node.name}
              isDir
              expanded={expanded}
              className="size-3.5"
            />
            <span className="min-w-0 flex-1 truncate text-ink">{node.name}</span>
            <span
              title={t('terminal.sessionCount', { count: node.total })}
              className="shrink-0 rounded-full bg-ink/10 px-1.5 text-[10px] leading-4 text-muted tabular-nums"
            >
              {node.total}
            </span>
          </button>
          <button
            type="button"
            aria-label={`${t('terminal.newHere')} · ${node.path}`}
            title={`${t('terminal.newHere')} · ${node.path}`}
            className="ml-0.5 shrink-0 rounded p-0.5 text-muted invisible hover:bg-ink/10 hover:text-ink group-hover:visible focus-visible:visible"
            onClick={() => terminal.open(node.path)}
          >
            <PlusIcon className="size-3" />
          </button>
        </div>
        {expanded && (
          <>
            {node.dirs.map((child) => renderDirNode(child, depth + 1))}
            {node.sessions.map((session) => renderTreeSession(session, depth + 1))}
          </>
        )}
      </div>
    )
  }

  const renderTreeSession = (
    session: TerminalSessionInfo,
    depth: number
  ): JSX.Element => {
    const active = session.id === terminal.activeId
    return (
      <div
        key={session.id}
        role="treeitem"
        aria-selected={active}
        title={`${sessionLabel(session)} · ${session.profileName} · ${session.cwd}`}
        className={`group flex h-6 cursor-default items-center gap-1.5 pr-1 text-xs select-none ${
          active ? 'bg-accent/10 text-ink' : 'text-muted hover:bg-ink/5 hover:text-ink'
        }`}
        style={{ paddingLeft: 6 + depth * 14 + 13 }}
        onClick={() => terminal.activate(session.id)}
        onDoubleClick={(event) => {
          event.stopPropagation()
          setRenaming(session)
        }}
        onContextMenu={(event) => openSessionMenu(event, session)}
        onAuxClick={(event) => {
          if (event.button === 1) terminal.closeSession(session.id)
        }}
      >
        {session.color !== null ? (
          <span
            aria-hidden="true"
            className="size-2 shrink-0 rounded-full"
            style={{ backgroundColor: session.color }}
          />
        ) : (
          <TerminalIcon className="size-3 shrink-0 text-muted" />
        )}
        <span className={`min-w-0 flex-1 truncate ${session.running ? '' : 'opacity-60'}`}>
          {session.icon !== null ? `${session.icon} ` : ''}
          {sessionLabel(session)}
        </span>
        <button
          type="button"
          tabIndex={-1}
          aria-label={t('tabs.close')}
          className="shrink-0 rounded p-0.5 invisible hover:bg-ink/10 hover:text-ink group-hover:visible"
          onClick={(event) => {
            event.stopPropagation()
            terminal.closeSession(session.id)
          }}
        >
          <XIcon className="size-3" />
        </button>
      </div>
    )
  }

  const menuItems: ContextMenuItem[] = []
  if (resolution !== null) {
    for (const profile of resolution.info.profiles) {
      const missing = profile.missing === true
      menuItems.push({
        label: missing ? `${profile.name} — ${t('terminal.notFound')}` : profile.name,
        disabled: missing,
        onSelect: () => terminal.open(resolution.dir, { profileId: profile.id })
      })
    }
  }
  if (trusted) {
    const commands = resolution?.info.quickCommands ?? []
    if (commands.length > 0) {
      menuItems.push({ label: t('terminal.profilesQuick'), disabled: true, divider: true, onSelect: () => undefined })
      for (const command of commands) {
        menuItems.push({
          label: command.name,
          onSelect: () => {
            if (resolution !== null) terminal.quickRun(resolution.dir, command.name)
          }
        })
      }
    }
  } else {
    menuItems.push({
      label: t('terminal.quickDisabledUntrusted'),
      disabled: true,
      divider: menuItems.length > 0,
      onSelect: () => undefined
    })
  }

  return (
    <section
      aria-label={t('terminal.title')}
      className="flex shrink-0 flex-col border-t border-line bg-panel"
      style={{ height }}
    >
      <div
        role="separator"
        aria-orientation="horizontal"
        className="h-1 shrink-0 cursor-row-resize bg-transparent hover:bg-accent/40"
        onPointerDown={onHandlePointerDown}
      />
      <header className="flex h-8 shrink-0 items-stretch border-b border-line">
        {layout === 'tabs' ? (
          <div role="tablist" className="flex min-w-0 flex-1 items-stretch overflow-x-auto">
            {terminal.sessions.map((session) => {
              const active = session.id === terminal.activeId
              return (
                <div
                  key={session.id}
                  role="tab"
                  aria-selected={active}
                  title={`${sessionLabel(session)} · ${session.profileName} · ${session.cwd}`}
                  className={`group flex max-w-48 shrink-0 cursor-default items-center gap-1.5 border-r border-line px-2 text-xs select-none ${
                    active ? 'bg-canvas text-ink' : 'text-muted hover:bg-ink/5 hover:text-ink'
                  }`}
                  onClick={() => terminal.activate(session.id)}
                  onDoubleClick={(event) => {
                    event.stopPropagation()
                    setRenaming(session)
                  }}
                  onContextMenu={(event) => openSessionMenu(event, session)}
                  onAuxClick={(event) => {
                    if (event.button === 1) terminal.closeSession(session.id)
                  }}
                >
                  {session.color !== null && (
                    <span
                      aria-hidden="true"
                      className="size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: session.color }}
                    />
                  )}
                  <span className={`min-w-0 truncate ${session.running ? '' : 'opacity-60'}`}>
                    {session.icon !== null ? `${session.icon} ` : ''}
                    {sessionLabel(session)}
                  </span>
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label={t('tabs.close')}
                    className="shrink-0 rounded p-0.5 invisible hover:bg-ink/10 hover:text-ink group-hover:visible"
                    onClick={(event) => {
                      event.stopPropagation()
                      terminal.closeSession(session.id)
                    }}
                  >
                    <XIcon className="size-3" />
                  </button>
                </div>
              )
            })}
          </div>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-2 px-2 text-xs">
            <TerminalIcon className="size-3.5 shrink-0 text-muted" />
            {terminal.activeSession !== null ? (
              <>
                <span
                  title={sessionLabel(terminal.activeSession)}
                  className={`max-w-[40%] shrink-0 truncate ${
                    terminal.activeSession.running ? 'text-ink' : 'text-muted opacity-60'
                  }`}
                >
                  {terminal.activeSession.icon !== null ? `${terminal.activeSession.icon} ` : ''}
                  {sessionLabel(terminal.activeSession)}
                </span>
                <span
                  title={terminal.activeSession.cwd}
                  className="min-w-0 truncate font-mono text-[11px] text-muted"
                >
                  {terminal.activeSession.cwd}
                </span>
              </>
            ) : (
              <span className="truncate text-muted">{t('terminal.title')}</span>
            )}
          </div>
        )}
        <div className="flex shrink-0 items-center gap-1 border-l border-line px-1.5">
          <div
            role="group"
            aria-label={t('terminal.layoutLabel')}
            className="flex shrink-0 items-center rounded-md bg-ink/5 p-0.5"
          >
            <button
              type="button"
              aria-label={t('terminal.layoutTree')}
              aria-pressed={layout === 'tree'}
              title={t('terminal.layoutTree')}
              className={`rounded p-1 ${
                layout === 'tree' ? 'bg-panel text-ink shadow-sm' : 'text-muted hover:text-ink'
              }`}
              onClick={() => setLayout('tree')}
            >
              <TreeIcon className="size-3.5" />
            </button>
            <button
              type="button"
              aria-label={t('terminal.layoutTabs')}
              aria-pressed={layout === 'tabs'}
              title={t('terminal.layoutTabs')}
              className={`rounded p-1 ${
                layout === 'tabs' ? 'bg-panel text-ink shadow-sm' : 'text-muted hover:text-ink'
              }`}
              onClick={() => setLayout('tabs')}
            >
              <ListIcon className="size-3.5" />
            </button>
          </div>
          <button
            type="button"
            aria-label={t('terminal.new')}
            title={t('terminal.new')}
            disabled={terminal.newTerminalDir === null}
            className="rounded p-1 text-muted hover:bg-ink/5 hover:text-ink disabled:opacity-40"
            onClick={() => {
              if (terminal.newTerminalDir !== null) terminal.open(terminal.newTerminalDir)
            }}
          >
            <PlusIcon className="size-3.5" />
          </button>
          <button
            type="button"
            aria-label={t('terminal.more')}
            title={t('terminal.more')}
            className="rounded p-1 text-muted hover:bg-ink/5 hover:text-ink"
            onClick={(event) => setMenu({ x: event.clientX, y: event.clientY })}
          >
            <ChevronDownIcon className="size-3.5" />
          </button>
          <button
            type="button"
            aria-label={t('dialogs.close')}
            title={t('dialogs.close')}
            className="rounded p-1 text-muted hover:bg-ink/5 hover:text-ink"
            onClick={() => terminal.setVisible(false)}
          >
            <XIcon className="size-3.5" />
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {layout === 'tree' && terminal.sessions.length > 0 && (
          <aside className="flex w-56 shrink-0 flex-col border-r border-line">
            <div
              role="tree"
              aria-label={t('terminal.treeLabel')}
              className="min-h-0 flex-1 overflow-auto py-1"
            >
              {tree.map((node) => renderDirNode(node, 0))}
            </div>
          </aside>
        )}
        <div className="relative min-h-0 min-w-0 flex-1">
          {terminal.sessions.map((session) => {
            const active = session.id === terminal.activeId
            return (
              <div
                key={session.id}
                data-terminal-id={session.id}
                data-active={active ? 'true' : undefined}
                className={active ? 'absolute inset-0' : 'hidden'}
              >
                <TerminalView session={session} active={active} />
              </div>
            )
          })}
          {terminal.sessions.length === 0 && (
            <div className="flex h-full items-center justify-center gap-2 text-xs text-muted">
              <TerminalIcon className="size-4" />
              {t('terminal.empty')}
            </div>
          )}
        </div>
      </div>

      {menu !== null && (
        <ContextMenu x={menu.x} y={menu.y} items={menuItems} onClose={() => setMenu(null)} />
      )}

      {sessionMenu !== null && (
        <ContextMenu
          x={sessionMenu.x}
          y={sessionMenu.y}
          items={sessionMenuItems(sessionMenu.session)}
          onClose={() => setSessionMenu(null)}
        />
      )}

      {dirMenu !== null && (
        <ContextMenu
          x={dirMenu.x}
          y={dirMenu.y}
          items={[
            {
              label: t('terminal.newHere'),
              command: 'terminal.new',
              onSelect: () => terminal.open(dirMenu.path)
            }
          ]}
          onClose={() => setDirMenu(null)}
        />
      )}

      {renaming !== null && (
        <PromptDialog
          title={t('terminal.renameTitle')}
          label={t('terminal.renameLabel')}
          initialValue={renaming.title}
          submitLabel={t('dialogs.save')}
          validate={(value) => (value.trim().length === 0 ? t('terminal.renameRequired') : null)}
          onSubmit={(value) => {
            terminal.rename(renaming.id, value)
            setRenaming(null)
          }}
          onClose={() => setRenaming(null)}
        />
      )}
    </section>
  )
}
