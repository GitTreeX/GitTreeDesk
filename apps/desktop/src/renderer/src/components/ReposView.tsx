import { useCallback, useEffect, useMemo, useRef, useState, type JSX, type KeyboardEvent, type MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useVirtualizer } from '@tanstack/react-virtual'
import { filterStatusByIgnored, type RepoRecord, type RepoStatus } from '@gitreedesk/shared'
import { api } from '../api'
import { isEditableTarget } from '../commands/keybinding'
import { useOperations } from '../contexts/operations-context'
import { useSettings } from '../contexts/settings'
import { useSubmodules } from '../contexts/submodules'
import { HighlightText } from './HighlightText'
import { DEFAULT_TREE_FILTERS, useTreeUi } from '../contexts/tree'
import { useWorkspace } from '../contexts/workspace'
import { workspaceStateKey } from '../lib/workspace-state'
import { rowHeightFor } from '../theme'
import { nextSelectable } from '../tree/nav'
import { useRepoMenu } from '../use-repo-menu'
import { useRepoStates } from '../use-repo-states'
import {
  buildReposTree,
  checkoutKey,
  fetchAllTargets,
  hasActiveFilters,
  type PendingSubmodule,
  type RepoNode,
  type RepoScope,
  type ReposRow
} from '../tree/repos-model'
import { ContextMenu } from './ContextMenu'
import { branchLabel, RepoBadges } from './RepoBadges'
import { ArchiveIcon, CheckSquareIcon, ChevronRightIcon, IgnoreIcon, RestoreIcon, SquareIcon } from './icons'

const NO_RECORDS: readonly RepoRecord[] = []

function isRepoRow(row: ReposRow): row is Extract<ReposRow, { type: 'repo' }> {
  return row.type === 'repo'
}

export function ReposView({
  filter,
  onClearFilter
}: {
  filter: string
  onClearFilter: () => void
}): JSX.Element {
  const { t } = useTranslation()
  const { descriptor, statuses, focusRepos } = useWorkspace()
  const tree = useTreeUi()
    const operations = useOperations()
  const settings = useSettings()
  const rowHeight = rowHeightFor(settings.density)
  const { submodulesFor } = useSubmodules()
  const records = descriptor?.records ?? NO_RECORDS
  const query = filter.trim()
  const repoStates = useRepoStates()

  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [cursorKey, setCursorKey] = useState<string | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; node: RepoNode } | null>(null)
  const [selecting, setSelecting] = useState(false)
  const reposRoot = descriptor?.root ?? ''
  const reposRecordsRef = useRef(records)
  reposRecordsRef.current = records
  const reposHydratedRef = useRef(false)

  // Restore collapsed repository groups and the cursor for this workspace.
  useEffect(() => {
    reposHydratedRef.current = false
    setCollapsed(new Set())
    setCursorKey(null)
    if (reposRoot === '') return
    let live = true
    void api
      .invoke('ui-state:get', { key: workspaceStateKey(reposRoot, 'repos.state') })
      .then(({ value }) => {
        if (!live) return
        if (typeof value === 'object' && value !== null) {
          const stored = value as { collapsed?: unknown; cursorKey?: unknown }
          const paths = new Set(reposRecordsRef.current.map((record) => record.path))
          if (Array.isArray(stored.collapsed)) {
            setCollapsed(
              new Set(
                stored.collapsed.filter(
                  (key): key is string => typeof key === 'string' && paths.has(key)
                )
              )
            )
          }
          if (typeof stored.cursorKey === 'string' && paths.has(stored.cursorKey)) {
            setCursorKey(stored.cursorKey)
          }
        }
        reposHydratedRef.current = true
      })
      .catch((error: unknown) => {
        if (!live) return
        console.error('[repos] loading saved state failed', error)
        reposHydratedRef.current = true
      })
    return () => {
      live = false
    }
  }, [reposRoot])

  useEffect(() => {
    if (reposRoot === '' || !reposHydratedRef.current) return
    void api
      .invoke('ui-state:set', {
        key: workspaceStateKey(reposRoot, 'repos.state'),
        value: { collapsed: [...collapsed], cursorKey }
      })
      .catch((error: unknown) => console.error('[repos] persisting state failed', error))
  }, [reposRoot, collapsed, cursorKey])

  const ignoredChanges = descriptor?.config.ignoredChanges
  const statusFor = useCallback(
    (record: RepoRecord): RepoStatus | null => {
      // Archived repositories are not refreshed; never show a stale cached status.
      if (repoStates.isArchived(record)) return null
      const raw = statuses.get(record.gitDir)?.status ?? null
      if (raw === null) return null
      const patterns = ignoredChanges?.[record.relPath]
      return patterns !== undefined && patterns.length > 0
        ? filterStatusByIgnored(raw, patterns)
        : raw
    },
    [statuses, ignoredChanges, repoStates]
  )

  const expanded = useMemo<ReadonlySet<string> | null>(() => {
    if (collapsed.size === 0) return null
    return new Set(records.filter((record) => !collapsed.has(record.path)).map((record) => record.path))
  }, [records, collapsed])

  // Uninitialized submodules without a checkout render as placeholder rows.
  const pendingSubmodules = useMemo(() => {
    const map = new Map<string, PendingSubmodule[]>()
    for (const record of records) {
      const listed = submodulesFor(record)
      if (listed === null) continue
      const uninitialized = listed.filter((submodule) => submodule.checkout === 'uninitialized')
      if (uninitialized.length === 0) continue
      const covered = new Set(
        records
          .filter(
            (child) =>
              child.parentId === record.id &&
              child.id !== record.id &&
              child.path.startsWith(`${record.path}/`)
          )
          .map((child) => child.path.slice(record.path.length + 1))
      )
      const pending = uninitialized
        .filter((submodule) => !covered.has(submodule.path))
        .map((submodule) => ({
          path: submodule.path,
          name: submodule.path.split('/').pop() ?? submodule.path
        }))
      if (pending.length > 0) map.set(record.path, pending)
    }
    return map
  }, [records, submodulesFor])

  const rows = useMemo(
    () =>
      buildReposTree(records, {
        showExternal: tree.viewOptions.showExternalWorktrees,
        filters: selecting ? DEFAULT_TREE_FILTERS : tree.filters,
        groups: descriptor?.config.groups ?? null,
        statusFor,
        isActive: (record) => tree.isScmSelected(checkoutKey(record)),
        expanded,
        pendingSubmodules,
        query
      }),
    [
      records,
      selecting,
      tree.viewOptions.showExternalWorktrees,
      tree.filters,
      tree.isScmSelected,
      descriptor,
      statusFor,
      expanded,
      pendingSubmodules,
      query
    ]
  )

  // Repositories currently on screen warm first; collapsed or filtered-out ones wait in
// the background queue until a folder is expanded or the filter cleared.
  useEffect(() => {
    const gitDirs: string[] = []
    const seen = new Set<string>()
    for (const row of rows) {
      if (!isRepoRow(row)) continue
      const gitDir = row.node.record.gitDir
      if (gitDir.length === 0 || seen.has(gitDir)) continue
      seen.add(gitDir)
      gitDirs.push(gitDir)
    }
    focusRepos(gitDirs)
  }, [rows, focusRepos])

  const cursorIndex = useMemo(() => {
    if (cursorKey === null) return -1
    return rows.findIndex((row) => isRepoRow(row) && row.node.key === cursorKey)
  }, [rows, cursorKey])

  const scrollRef = useRef<HTMLDivElement | null>(null)
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
    overscan: 12
  })

  useEffect(() => {
    virtualizer.measure()
  }, [rowHeight, virtualizer])

  // Drop selections pointing at repositories that no longer exist.
  useEffect(() => {
    const keys = new Set(records.map((record) => record.path))
    setSelected((current) => {
      const next = new Set([...current].filter((key) => keys.has(key)))
      return next.size === current.size ? current : next
    })
    setCursorKey((current) => (current !== null && !keys.has(current) ? null : current))
    setCollapsed((current) => {
      const next = new Set([...current].filter((key) => keys.has(key)))
      return next.size === current.size ? current : next
    })
  }, [records])

  // Quick-open navigation: reveal and select the requested repository.
  useEffect(() => {
    const focus = tree.pendingRepoFocus
    if (focus === null) return
    const index = rows.findIndex((row) => isRepoRow(row) && row.node.key === focus)
    if (index === -1) {
      // A filtered-out repository is revealed by clearing the filter first.
      if (query !== '') {
        onClearFilter()
        return
      }
      if (collapsed.size > 0) {
        setCollapsed(new Set())
        return
      }
      const record = records.find((candidate) => candidate.path === focus)
      if (record !== undefined) {
        if (record.external && !tree.viewOptions.showExternalWorktrees) {
          tree.setViewOptions({ ...tree.viewOptions, showExternalWorktrees: true })
          return
        }
        if (hasActiveFilters(tree.filters)) {
          tree.setFilters({ ...DEFAULT_TREE_FILTERS })
          return
        }
      }
      tree.consumeRepoFocus()
      return
    }
    setCursorKey(focus)
    setSelected(new Set([focus]))
    virtualizer.scrollToIndex(index, { align: 'center' })
    tree.consumeRepoFocus()
  }, [tree, rows, records, collapsed, virtualizer, query, onClearFilter])

  const expandable = (node: RepoNode): boolean => node.hasChildren

  // Commands consult the selection through this ref while the view is mounted.
  useEffect(() => {
    tree.reposActions.current = {
      selectedRecords: () => {
        const picked: RepoRecord[] = []
        for (const row of rows) {
          if (isRepoRow(row) && selected.has(row.node.key)) picked.push(row.node.record)
        }
        return picked
      }
    }
    return () => {
      tree.reposActions.current = null
    }
  }, [tree, rows, selected])

  const toggleCollapsed = (node: RepoNode): void => {
    if (!expandable(node)) return
    setCollapsed((current) => {
      const next = new Set(current)
      if (next.has(node.record.path)) next.delete(node.record.path)
      else next.add(node.record.path)
      return next
    })
  }

  const scrollToIndex = (index: number): void => {
    virtualizer.scrollToIndex(index, { align: 'auto' })
  }

  const moveCursor = (direction: 1 | -1): void => {
    const next = nextSelectable(rows, cursorIndex, direction, isRepoRow)
    const row = rows[next]
    if (row === undefined || !isRepoRow(row)) return
    setCursorKey(row.node.key)
    setSelected(new Set([row.node.key]))
    scrollToIndex(next)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (isEditableTarget(event.target as { tagName?: string; isContentEditable?: boolean })) return
    const row = cursorIndex >= 0 ? rows[cursorIndex] : undefined
    const node = row !== undefined && isRepoRow(row) ? row.node : null

    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault()
        moveCursor(1)
        break
      case 'ArrowUp':
        event.preventDefault()
        moveCursor(-1)
        break
      case 'ArrowRight':
        event.preventDefault()
        if (node !== null && expandable(node) && collapsed.has(node.record.path)) {
          setCollapsed((current) => {
            const next = new Set(current)
            next.delete(node.record.path)
            return next
          })
        }
        break
      case 'ArrowLeft':
        event.preventDefault()
        if (node !== null && expandable(node) && !collapsed.has(node.record.path)) {
          setCollapsed((current) => new Set(current).add(node.record.path))
        }
        break
      case 'Enter':
        event.preventDefault()
        if (node !== null && expandable(node)) toggleCollapsed(node)
        break
      case ' ': {
        if (node === null || !selecting) return
        event.preventDefault()
        tree.setScmSelected(checkoutKey(node.record), !tree.isScmSelected(checkoutKey(node.record)))
        break
      }
      default:
        break
    }
  }

  const onRowMouseDown = (event: MouseEvent<HTMLDivElement>, node: RepoNode): void => {
    if (event.button !== 0) return
    const key = node.key
    if (event.ctrlKey || event.metaKey) {
      setSelected((current) => {
        const next = new Set(current)
        if (next.has(key)) next.delete(key)
        else next.add(key)
        return next
      })
      setCursorKey(key)
      return
    }
    if (event.shiftKey && cursorKey !== null && cursorKey !== key) {
      const from = rows.findIndex((candidate) => isRepoRow(candidate) && candidate.node.key === cursorKey)
      const to = rows.findIndex((candidate) => isRepoRow(candidate) && candidate.node.key === key)
      if (from >= 0 && to >= 0) {
        const [start, end] = from <= to ? [from, to] : [to, from]
        const keys = rows
          .slice(start, end + 1)
          .filter(isRepoRow)
          .map((candidate) => candidate.node.key)
        setSelected(new Set(keys))
        return
      }
    }
    setCursorKey(key)
    setSelected(new Set([key]))
    tree.requestScmReveal(node.record.path)
  }

  const repoMenu = useRepoMenu()
  const selectedEntries = useCallback(
    () =>
      rows
        .filter(isRepoRow)
        .filter((row) => selected.has(row.node.key))
        .map((row) => ({ key: row.node.key, record: row.node.record })),
    [rows, selected]
  )

  const toggleScm = (record: RepoRecord): void => {
    const key = checkoutKey(record)
    tree.setScmSelected(key, !tree.isScmSelected(key))
  }

  if (records.length === 0) {
    return (
      <div className="px-3 py-4">
        <p className="text-sm text-ink">{t('repos.empty')}</p>
        <p className="mt-1 text-xs text-muted">{t('repos.emptyHint')}</p>
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ReposToolbar
        selecting={selecting}
        onStartSelecting={() => setSelecting(true)}
        onExitSelecting={() => setSelecting(false)}
      />
      <div
        ref={scrollRef}
        tabIndex={0}
        role="tree"
        aria-label={t('view.repos')}
        className="min-h-0 flex-1 overflow-auto outline-none"
        onKeyDown={onKeyDown}
        onMouseDown={(event) => {
          if (event.target === scrollRef.current) setSelected(new Set())
        }}
      >
        {rows.length === 0 && (
          <p className="px-3 py-4 text-sm text-muted">
            {query !== '' ? t('repos.noMatches', { query }) : t('repos.emptyFiltered')}
          </p>
        )}
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
          {virtualizer.getVirtualItems().map((item) => {
            const row = rows[item.index]
            if (row === undefined) return null
            if (row.type === 'group') {
              return (
                <div
                  key={row.key}
                  className="flex items-center pr-2"
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    right: 0,
                    height: rowHeight,
                    transform: `translateY(${item.start}px)`,
                    paddingLeft: 6
                  }}
                >
                  <span className="truncate text-xs font-semibold tracking-wide text-muted uppercase">
                    {row.label}
                  </span>
                </div>
              )
            }

            if (row.type === 'pendingSubmodule') {
              return (
                <div
                  key={row.key}
                  title={`${row.parent.path}/${row.path}`}
                  className="flex cursor-default items-center gap-1.5 pr-2 text-sm opacity-60"
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    right: 0,
                    height: rowHeight,
                    transform: `translateY(${item.start}px)`,
                    paddingLeft: 6 + row.depth * 14
                  }}
                >
                  <button type="button" tabIndex={-1} aria-hidden className="invisible shrink-0 rounded p-0.5">
                    <ChevronRightIcon className="size-3.5" />
                  </button>
                  {selecting && (
                    <input
                      type="checkbox"
                      tabIndex={-1}
                      aria-hidden
                      disabled
                      className="invisible shrink-0 accent-accent"
                    />
                  )}
                  <span className="min-w-0 max-w-[50%] shrink-0 truncate font-medium text-ink">
                    {row.name}
                  </span>
                  <span className="min-w-0 truncate text-xs text-muted">{t('submodule.notInitialized')}</span>
                  <span className="min-w-0 flex-1" />
                  <button
                    type="button"
                    className="shrink-0 rounded border border-line bg-panel px-1.5 py-0.5 text-xs text-muted hover:bg-ink/5 hover:text-ink"
                    onMouseDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation()
                      operations.updateSubmodule(row.parent, row.path, { init: true })
                    }}
                  >
                    {t('submodule.initialize')}
                  </button>
                </div>
              )
            }

            const node = row.node
            const record = node.record
            const archived = repoStates.isArchived(record)
            const status = statusFor(record)
            const isCursor = node.key === cursorKey
            const isSelected = selected.has(node.key)
            const label = branchLabel(record, status)
            const prunable =
              record.kind === 'worktree' &&
              record.worktreePrunable !== undefined &&
              record.worktreePrunable !== null
            const listed = submodulesFor(record)
            const submoduleAttention =
              listed !== null &&
              listed.some(
                (submodule) =>
                  submodule.checkout === 'uninitialized' || submodule.checkout === 'different'
              )

            return (
              <div
                key={row.key}
                role="treeitem"
                aria-level={node.depth + 1}
                aria-selected={isSelected}
                aria-expanded={node.hasChildren ? node.expanded : undefined}
                title={record.path}
                className={`group/repo flex cursor-default items-center gap-1.5 pr-2 text-sm ${
                  isCursor ? 'bg-accent/10' : isSelected ? 'bg-ink/5' : 'hover:bg-ink/5'
                } ${archived ? 'opacity-50' : record.external || prunable ? 'opacity-60' : ''}`}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  height: rowHeight,
                  transform: `translateY(${item.start}px)`,
                  paddingLeft: 6 + node.depth * 14
                }}
                onMouseDown={(event) => onRowMouseDown(event, node)}
                onContextMenu={(event) => {
                  event.preventDefault()
                  setCursorKey(node.key)
                  if (!selected.has(node.key)) setSelected(new Set([node.key]))
                  setMenu({ x: event.clientX, y: event.clientY, node })
                }}
              >
                <button
                  type="button"
                  tabIndex={-1}
                  aria-hidden={!node.hasChildren}
                  className={`shrink-0 rounded p-0.5 text-muted ${
                    node.hasChildren ? 'hover:bg-ink/10 hover:text-ink' : 'invisible'
                  }`}
                  onMouseDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation()
                    toggleCollapsed(node)
                  }}
                >
                  <ChevronRightIcon className={`size-3.5 ${node.expanded ? 'rotate-90' : ''}`} />
                </button>
                {selecting && (
                  <input
                    type="checkbox"
                    checked={tree.isScmSelected(checkoutKey(record))}
                    title={t('repos.includeInScm')}
                    aria-label={t('repos.includeInScm')}
                    className="shrink-0 accent-accent"
                    onMouseDown={(event) => event.stopPropagation()}
                    onChange={() => toggleScm(record)}
                  />
                )}
                {archived && (
                  <span title={t('repoStates.archivedBadge')} className="flex shrink-0 items-center">
                    <ArchiveIcon className="size-3.5 text-muted" />
                  </span>
                )}
                <span className="max-w-[50%] min-w-0 shrink-0 truncate font-medium text-ink">
                  {query !== '' ? <HighlightText text={record.name} query={query} /> : record.name}
                </span>
                {label !== '' && (
                  <span className="min-w-0 truncate font-mono text-xs text-muted">{label}</span>
                )}
                {record.kind === 'worktree' && (
                  <span className="min-w-0 shrink truncate text-xs text-muted">
                    @ {record.external ? record.path : record.relPath}
                  </span>
                )}
                <span className="min-w-0 flex-1" />
                <button
                  type="button"
                  tabIndex={-1}
                  title={t('menu.moreActions')}
                  aria-label={t('menu.moreActions')}
                  className="hidden shrink-0 rounded p-0.5 text-muted hover:bg-ink/10 hover:text-ink group-hover/repo:block"
                  onMouseDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation()
                    setCursorKey(node.key)
                    if (!selected.has(node.key)) setSelected(new Set([node.key]))
                    const rect = event.currentTarget.getBoundingClientRect()
                    setMenu({ x: rect.left, y: rect.bottom, node })
                  }}
                >
                  …
                </button>
                <RepoBadges
                  record={record}
                  status={status}
                  options={tree.viewOptions}
                  main={node.isMain && node.hasWorktreeChildren}
                  submoduleAttention={submoduleAttention}
                />
              </div>
            )
          })}
        </div>
      </div>

      {menu !== null && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={repoMenu({ key: menu.node.key, record: menu.node.record, selection: selectedEntries() })}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  )
}

function ReposToolbar({
  selecting,
  onStartSelecting,
  onExitSelecting
}: {
  selecting: boolean
  onStartSelecting: () => void
  onExitSelecting: () => void
}): JSX.Element {
  const { t } = useTranslation()
  const { descriptor } = useWorkspace()
  const tree = useTreeUi()
  const operations = useOperations()
  const records = descriptor?.records ?? NO_RECORDS
  const { ignoredPatterns, restoreIgnored } = useRepoStates()
  const [ignoredOpen, setIgnoredOpen] = useState(false)
  const canFetchAll = fetchAllTargets(records, descriptor?.config).length > 0

  const chips: readonly { key: 'dirty' | 'aheadBehind' | 'worktrees'; label: string }[] = [
    { key: 'dirty', label: t('filters.dirty') },
    { key: 'aheadBehind', label: t('filters.aheadBehind') },
    { key: 'worktrees', label: t('filters.worktrees') }
  ]
  const scopes: readonly RepoScope[] = ['all', 'active', 'disabled']

  return (
    <>
    <div className="flex min-h-8 shrink-0 flex-wrap items-center gap-1 border-b border-line px-2 py-1">
      {!selecting && (
        <>
          <select
            value={tree.filters.scope}
            title={t('filters.scopeLabel')}
            aria-label={t('filters.scopeLabel')}
            className="h-6 min-w-0 rounded border border-line bg-canvas px-1.5 text-xs text-ink outline-none focus:border-accent"
            onChange={(event) =>
              tree.setFilters({ ...tree.filters, scope: event.target.value as RepoScope })
            }
          >
            {scopes.map((scope) => (
              <option key={scope} value={scope}>
                {t(`filters.scope.${scope}`)}
              </option>
            ))}
          </select>
          {chips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              aria-pressed={tree.filters[chip.key]}
              title={t(`filters.hints.${chip.key}`)}
              className={`whitespace-nowrap rounded border px-1.5 py-0.5 text-xs ${
                tree.filters[chip.key]
                  ? 'border-accent/60 bg-accent/15 text-ink'
                  : 'border-line text-muted hover:bg-ink/5 hover:text-ink'
              }`}
              onClick={() => tree.setFilters({ ...tree.filters, [chip.key]: !tree.filters[chip.key] })}
            >
              {chip.label}
            </button>
          ))}
        </>
      )}
      <div className="ml-auto flex shrink-0 items-center gap-1">
        {selecting ? (
          <>
            <button
              type="button"
              title={t('repos.selectAll')}
              aria-label={t('repos.selectAll')}
              className="rounded p-1 text-muted hover:bg-ink/5 hover:text-ink"
              onClick={() => tree.setScmDeselected([])}
            >
              <CheckSquareIcon className="size-4" />
            </button>
            <button
              type="button"
              title={t('repos.selectNone')}
              aria-label={t('repos.selectNone')}
              className="rounded p-1 text-muted hover:bg-ink/5 hover:text-ink"
              onClick={() => tree.setScmDeselected(records.map((record) => checkoutKey(record)))}
            >
              <SquareIcon className="size-4" />
            </button>
            <button
              type="button"
              title={t('repos.exitSelectionHint')}
              className="whitespace-nowrap rounded border border-line px-1.5 py-0.5 text-xs text-muted hover:bg-ink/5 hover:text-ink"
              onClick={onExitSelecting}
            >
              {t('repos.exitSelection')}
            </button>
          </>
        ) : (
          <>
            {ignoredPatterns.length > 0 && (
              <button
                type="button"
                aria-pressed={ignoredOpen}
                title={t('repoStates.ignoredListHint')}
                className={`whitespace-nowrap rounded border px-1.5 py-0.5 text-xs ${
                  ignoredOpen
                    ? 'border-accent/60 bg-accent/15 text-ink'
                    : 'border-line text-muted hover:bg-ink/5 hover:text-ink'
                }`}
                onClick={() => setIgnoredOpen((current) => !current)}
              >
                {t('repoStates.ignoredList', { count: ignoredPatterns.length })}
              </button>
            )}
            <button
              type="button"
              disabled={!canFetchAll}
              title={t('repos.fetchAllHint')}
              aria-label={t('repos.fetchAllHint')}
              className="whitespace-nowrap rounded border border-line px-1.5 py-0.5 text-xs text-muted hover:bg-ink/5 hover:text-ink disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-muted"
              onClick={() => operations.fetchAllRepos()}
            >
              {t('repos.fetchAll')}
            </button>
            <button
              type="button"
              title={t('repos.chooseVisibleHint')}
              className="whitespace-nowrap rounded border border-line px-1.5 py-0.5 text-xs text-muted hover:bg-ink/5 hover:text-ink"
              onClick={onStartSelecting}
            >
              {t('repos.chooseVisible')}
            </button>
          </>
        )}
      </div>
    </div>
    {!selecting && ignoredOpen && ignoredPatterns.length > 0 && (
      <div className="shrink-0 border-b border-line bg-ink/[0.02] px-2 py-1.5">
        <p className="pb-1 text-[11px] text-muted">{t('repoStates.ignoredListHint')}</p>
        <ul className="flex flex-col gap-1">
          {ignoredPatterns.map((pattern) => (
            <li key={pattern} className="flex items-center gap-1.5">
              <IgnoreIcon className="size-3.5 shrink-0 text-muted" />
              <span className="min-w-0 flex-1 truncate font-mono text-xs text-ink">{pattern}</span>
              <button
                type="button"
                title={t('repoStates.restoreIgnoredHint')}
                className="flex shrink-0 items-center gap-1 rounded border border-line px-1.5 py-0.5 text-xs text-muted hover:bg-ink/5 hover:text-ink"
                onClick={() => void restoreIgnored(pattern)}
              >
                <RestoreIcon className="size-3.5" />
                {t('repoStates.restore')}
              </button>
            </li>
          ))}
        </ul>
      </div>
    )}
    </>
  )
}
