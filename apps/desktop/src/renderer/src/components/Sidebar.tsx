import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { RepoRecord, RepoStatus } from '@gitreedesk/shared'
import { isRepoArchived } from '@gitreedesk/shared'
import { api } from '../api'
import { useShellLayout } from '../contexts/layout'
import { useOperations } from '../contexts/operations-context'
import { useTreeUi, type TreeViewKind } from '../contexts/tree'
import { useWorkspace } from '../contexts/workspace'
import { workspaceStateKey } from '../lib/workspace-state'
import { checkoutKey, fetchAllTargets } from '../tree/repos-model'
import {
  buildScmModel,
  DEFAULT_SCM_GROUPS,
  repoCollapseKey,
  SCM_GROUPS,
  type ScmGroup
} from '../tree/scm-model'
import { ExplorerView } from './ExplorerView'
import { IgnoredView } from './IgnoredView'
import { ReposView } from './ReposView'
import { ScmOptionsPopover } from './ScmOptionsPopover'
import { ScmView } from './ScmView'
import { ViewOptionsPopover } from './ViewOptionsPopover'
import {
  ChangesIcon,
  CollapseAllIcon,
  ExpandAllIcon,
  FetchIcon,
  FolderIcon,
  IgnoreIcon,
  ListIcon,
  RepoIcon,
  SearchIcon,
  SlidersIcon,
  TreeIcon,
  XIcon
} from './icons'

const VIEWS: readonly TreeViewKind[] = ['explorer', 'repos']
const VIEW_ICON: Record<TreeViewKind, typeof FolderIcon> = {
  explorer: FolderIcon,
  repos: RepoIcon
}
const NO_RECORDS: readonly RepoRecord[] = []
const NO_PATTERNS: readonly string[] = []

export function ExplorerSidebar(): JSX.Element {
  const { descriptor } = useWorkspace()
  const tree = useTreeUi()
  const [filter, setFilter] = useState('')
  const root = descriptor?.root ?? ''
  const rootRef = useRef(root)
  rootRef.current = root
  const filterHydratedRef = useRef(false)

  // Restore the tree search for each workspace; switching starts from a clean filter.
  useEffect(() => {
    filterHydratedRef.current = false
    setFilter('')
    if (root === '') return
    let live = true
    void api
      .invoke('ui-state:get', { key: workspaceStateKey(root, 'tree.searchFilter') })
      .then(({ value }) => {
        if (!live) return
        if (typeof value === 'string') setFilter(value.slice(0, 500))
        filterHydratedRef.current = true
      })
      .catch((error: unknown) => {
        if (!live) return
        console.error('[sidebar] loading saved filter failed', error)
        filterHydratedRef.current = true
      })
    return () => {
      live = false
    }
  }, [root])

  const updateFilter = useCallback((next: string) => {
    setFilter(next)
    const currentRoot = rootRef.current
    if (!filterHydratedRef.current || currentRoot === '') return
    void api
      .invoke('ui-state:set', {
        key: workspaceStateKey(currentRoot, 'tree.searchFilter'),
        value: next
      })
      .catch((error: unknown) => console.error('[sidebar] persisting filter failed', error))
  }, [])
  const clearFilter = useCallback(() => updateFilter(''), [updateFilter])

  if (descriptor === null) return <div className="min-h-0 flex-1 overflow-auto" />

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <TreeHeader />
      <TreeSearchInput value={filter} onChange={updateFilter} />
      {tree.view === 'explorer' ? (
        <ExplorerView key={descriptor.root} filter={filter} onClearFilter={clearFilter} />
      ) : (
        <ReposView key={descriptor.root} filter={filter} onClearFilter={clearFilter} />
      )}
    </div>
  )
}

/** Always-visible filter box above the Explorer / Repositories trees. */
function TreeSearchInput({
  value,
  onChange
}: {
  value: string
  onChange: (value: string) => void
}): JSX.Element {
  const { t } = useTranslation()
  const inputRef = useRef<HTMLInputElement | null>(null)
  return (
    <div className="flex h-8 shrink-0 items-center gap-1.5 border-b border-line px-2">
      <SearchIcon className="size-3.5 shrink-0 text-muted" />
      <input
        ref={inputRef}
        type="text"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return
          event.stopPropagation()
          onChange('')
        }}
        placeholder={t('explorer.filterPlaceholder')}
        aria-label={t('explorer.filterPlaceholder')}
        spellCheck={false}
        autoComplete="off"
        className="min-w-0 flex-1 bg-transparent text-xs text-ink outline-none placeholder:text-muted"
      />
      {value !== '' && (
        <button
          type="button"
          title={t('explorer.filterClear')}
          aria-label={t('explorer.filterClear')}
          className="shrink-0 rounded p-0.5 text-muted hover:bg-ink/5 hover:text-ink"
          onClick={() => {
            onChange('')
            inputRef.current?.focus()
          }}
        >
          <XIcon className="size-3.5" />
        </button>
      )}
    </div>
  )
}

import type { ScmTab } from '../contexts/tree'

export function ScmSidebar(): JSX.Element {
  const { descriptor } = useWorkspace()
  const tree = useTreeUi()
  const tab = tree.scmTab
  const setTab = tree.setScmTab

  if (descriptor === null) return <div className="min-h-0 flex-1 overflow-auto" />

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ScmHeader tab={tab} onTabChange={setTab} />
      {tab === 'changes' ? (
        <ScmView key={descriptor.root} />
      ) : (
        <IgnoredView key={descriptor.root} />
      )}
    </div>
  )
}

function TreeHeader(): JSX.Element {
  const { t } = useTranslation()
  const tree = useTreeUi()
  const [optionsOpen, setOptionsOpen] = useState(false)

  return (
    <header className="relative flex h-9 shrink-0 items-center gap-1 border-b border-line px-2">
      <div
        role="tablist"
        aria-label={t('view.explorer')}
        className="flex items-center rounded-md bg-ink/5 p-0.5"
      >
        {VIEWS.map((view) => {
          const Icon = VIEW_ICON[view]
          const selected = tree.view === view
          return (
            <button
              key={view}
              type="button"
              role="tab"
              aria-selected={selected}
              title={t(`viewHints.${view}`)}
              aria-label={t(`viewHints.${view}`)}
              className={`flex items-center gap-1 rounded px-2 py-0.5 text-xs ${
                selected ? 'bg-panel text-ink shadow-sm' : 'text-muted hover:text-ink'
              }`}
              onClick={() => tree.setView(view)}
            >
              <Icon className={`size-3.5 shrink-0 ${selected ? 'text-accent' : ''}`} />
              {t(`view.${view}`)}
            </button>
          )
        })}
      </div>
      <span className="min-w-0 flex-1" />
      <button
        type="button"
        aria-pressed={optionsOpen}
        title={t('view.options')}
        aria-label={t('view.options')}
        className={`rounded p-1 ${
          optionsOpen ? 'bg-ink/10 text-ink' : 'text-muted hover:bg-ink/5 hover:text-ink'
        }`}
        onClick={() => setOptionsOpen((current) => !current)}
      >
        <SlidersIcon className="size-4" />
      </button>
      {optionsOpen && (
        <ViewOptionsPopover
          options={tree.viewOptions}
          onChange={tree.setViewOptions}
          onClose={() => setOptionsOpen(false)}
        />
      )}
    </header>
  )
}

function ScmHeader({
  tab,
  onTabChange
}: {
  tab: ScmTab
  onTabChange: (tab: ScmTab) => void
}): JSX.Element {
  const { t } = useTranslation()
  const { descriptor, statuses } = useWorkspace()
  const tree = useTreeUi()
  const layout = useShellLayout()
  const operations = useOperations()
  const [optionsOpen, setOptionsOpen] = useState(false)
  const records = descriptor?.records ?? NO_RECORDS
  const ignoredChanges = descriptor?.config.ignoredChanges

  const canFetchAll = useMemo(
    () => fetchAllTargets(records, descriptor?.config).length > 0,
    [records, descriptor]
  )

  const statusFor = useCallback(
    (record: RepoRecord): RepoStatus | null => statuses.get(record.gitDir)?.status ?? null,
    [statuses]
  )
  const isArchived = useCallback(
    (record: RepoRecord): boolean => isRepoArchived(descriptor?.config, record.relPath),
    [descriptor]
  )

  const sections = useMemo(
    () =>
      buildScmModel({
        records,
        statusFor,
        isSelected: tree.isScmSelected,
        onlySelected: tree.scmOnlySelected,
        groups: DEFAULT_SCM_GROUPS,
        ignoredFor: (record) => ignoredChanges?.[record.relPath] ?? NO_PATTERNS,
        isArchived
      }),
    [records, statusFor, tree.isScmSelected, tree.scmOnlySelected, ignoredChanges, isArchived]
  )

  const ignoredCount = useMemo(() => {
    let total = 0
    for (const record of records) {
      if (isRepoArchived(descriptor?.config, record.relPath)) continue
      total += ignoredChanges?.[record.relPath]?.length ?? 0
    }
    return total
  }, [records, ignoredChanges, descriptor])

  const counts = useMemo(() => {
    const totals: Record<ScmGroup, number> = {
      conflicts: 0,
      staged: 0,
      unstaged: 0,
      untracked: 0
    }
    for (const section of sections) {
      for (const group of SCM_GROUPS) totals[group] += section.counts[group]
    }
    return totals
  }, [sections])

  const allCollapsed = useMemo(
    () =>
      sections.length > 0 &&
      sections.every((section) => tree.scmCollapsed.includes(repoCollapseKey(section.key))),
    [sections, tree.scmCollapsed]
  )

  const checked = useMemo(
    () => records.filter((record) => tree.isScmSelected(checkoutKey(record))).length,
    [records, tree.isScmSelected]
  )
  const filtered =
    SCM_GROUPS.some((group) => !tree.scmGroups[group]) ||
    (tree.scmOnlySelected && checked < records.length)

  return (
    <header className="relative flex h-9 shrink-0 items-center gap-1 border-b border-line px-2">
      <div
        role="tablist"
        aria-label={t('view.scm')}
        className="flex min-w-0 items-center rounded-md bg-ink/5 p-0.5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'changes'}
          title={t('scm.tabChangesHint')}
          className={`flex items-center gap-1 rounded px-2 py-0.5 text-xs ${
            tab === 'changes' ? 'bg-panel text-ink shadow-sm' : 'text-muted hover:text-ink'
          }`}
          onClick={() => onTabChange('changes')}
        >
          <ChangesIcon className={`size-3.5 shrink-0 ${tab === 'changes' ? 'text-accent' : ''}`} />
          {t('scm.tabChanges')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'ignored'}
          title={t('scm.ignoreForNowHint')}
          className={`flex items-center gap-1 rounded px-2 py-0.5 text-xs ${
            tab === 'ignored' ? 'bg-panel text-ink shadow-sm' : 'text-muted hover:text-ink'
          }`}
          onClick={() => onTabChange('ignored')}
        >
          <IgnoreIcon className={`size-3.5 shrink-0 ${tab === 'ignored' ? 'text-accent' : ''}`} />
          {t('scm.tabIgnored')}
          {ignoredCount > 0 && (
            <span className="font-normal tabular-nums text-muted">{ignoredCount}</span>
          )}
        </button>
      </div>
      <span className="min-w-0 flex-1" />
      <button
        type="button"
        disabled={!canFetchAll}
        title={t('scm.fetchAllHint')}
        aria-label={t('scm.fetchAll')}
        className="rounded p-1 text-muted hover:bg-ink/5 hover:text-ink disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-muted"
        onClick={() => operations.fetchAllRepos()}
      >
        <FetchIcon className="size-4" />
      </button>
      {tab === 'changes' && sections.length > 0 && (
        <button
          type="button"
          title={tree.scmLayout === 'tree' ? t('scm.switchToList') : t('scm.switchToTree')}
          aria-label={tree.scmLayout === 'tree' ? t('scm.switchToList') : t('scm.switchToTree')}
          className="rounded p-1 text-muted hover:bg-ink/5 hover:text-ink"
          onClick={() => tree.setScmLayout(tree.scmLayout === 'tree' ? 'list' : 'tree')}
        >
          {tree.scmLayout === 'tree' ? (
            <ListIcon className="size-4" />
          ) : (
            <TreeIcon className="size-4" />
          )}
        </button>
      )}
      {tab === 'changes' && sections.length > 0 && (
        <button
          type="button"
          title={allCollapsed ? t('scm.expandAll') : t('scm.collapseAll')}
          aria-label={allCollapsed ? t('scm.expandAll') : t('scm.collapseAll')}
          className="rounded p-1 text-muted hover:bg-ink/5 hover:text-ink"
          onClick={() => {
            tree.setScmCollapsed(
              allCollapsed ? [] : sections.map((section) => repoCollapseKey(section.key))
            )
          }}
        >
          {allCollapsed ? (
            <ExpandAllIcon className="size-4" />
          ) : (
            <CollapseAllIcon className="size-4" />
          )}
        </button>
      )}
      {tab === 'changes' && (
        <button
          type="button"
          aria-pressed={optionsOpen}
          title={t('scm.optionsHint')}
        aria-label={t('scm.options')}
        className={`relative rounded p-1 ${
          optionsOpen ? 'bg-ink/10 text-ink' : 'text-muted hover:bg-ink/5 hover:text-ink'
        }`}
        onClick={() => setOptionsOpen((current) => !current)}
      >
        <SlidersIcon className="size-4" />
        {!optionsOpen && filtered && (
          <span className="absolute top-1 right-1 size-1.5 rounded-full bg-accent" />
        )}
        </button>
      )}
      {tab === 'changes' && optionsOpen && (
        <ScmOptionsPopover
          layout={tree.scmLayout}
          onLayoutChange={tree.setScmLayout}
          groups={tree.scmGroups}
          counts={counts}
          onGroupsChange={tree.setScmGroups}
          onlySelected={tree.scmOnlySelected}
          onOnlySelectedChange={tree.setScmOnlySelected}
          checked={checked}
          total={records.length}
          onCheckAll={() => tree.setScmDeselected([])}
          onCheckNone={() => tree.setScmDeselected(records.map((record) => checkoutKey(record)))}
          onOpenRepos={() => {
            tree.setView('repos')
            layout.setPanelCollapsed('explorer', false)
          }}
          onClose={() => setOptionsOpen(false)}
        />
      )}
    </header>
  )
}
