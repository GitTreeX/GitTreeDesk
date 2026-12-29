import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent,
  type MouseEvent
} from 'react'
import { useTranslation } from 'react-i18next'
import type { CommitInfo, ConflictSide, RepoRecord, RepoStatus } from '@gitreedesk/shared'
import { isRepoArchived, normalizeIgnoredPattern } from '@gitreedesk/shared'
import { api } from '../api'
import { isEditableTarget } from '../commands/keybinding'
import { repoInfoOf, scmDiffSpec, useEditor } from '../contexts/editor'
import { useExternalTools } from '../contexts/external-tools'
import { useGraph } from '../contexts/graph'
import { useOperations } from '../contexts/operations-context'
import { useSettings } from '../contexts/settings'
import { useTerminal } from '../contexts/terminal'
import { useTreeUi, type ScmActions } from '../contexts/tree'
import { useWorkspace } from '../contexts/workspace'
import { workspaceStateKey } from '../lib/workspace-state'
import { useUiState } from '../use-ui-state'
import { notify, notifyError } from '../notify'
import { notifyServiceError } from '../lib/reporting'
import { useUntrackedChildren } from '../use-untracked-children'
import { rowHeightFor } from '../theme'
import { checkoutKey, recordForPath } from '../tree/repos-model'
import {
  buildScmModel,
  countScmQuickFilters,
  DEFAULT_SCM_GROUPS,
  groupCollapseKey,
  repoCollapseKey,
  stagePathspecs,
  SCM_GROUPS,
  SCM_QUICK_FILTERS,
  unstagePathspecs,
  UNTRACKED_PAGE,
  type ScmGroup,
  type ScmGroupBlock,
  type ScmQuickFilter,
  type ScmRepoSection,
  type ScmRow
} from '../tree/scm-model'
import { CommitBox } from './CommitBox'
import { FileTypeIcon } from './FileTypeIcon'
import { ConfirmDialog } from './ConfirmDialog'
import { ContextMenu, type ContextMenuItem } from './ContextMenu'
import { HighlightText } from './HighlightText'
import { OperationBanner } from './OperationBanner'
import { RemotePushMenu } from './RemotePushMenu'
import { branchLabel } from './RepoBadges'
import { RowButton, ScmRowActions } from './ScmRowActions'
import {
  ArchiveIcon,
  ChevronRightIcon,
  GraphIcon,
  MinusIcon,
  PlusIcon,
  SearchIcon,
  UploadIcon,
  XIcon
} from './icons'
import {
  ancestorDirCollapseKeys,
  buildScmFileNodes,
  type ScmFileNode
} from '../tree/scm-tree'

const NO_RECORDS: readonly RepoRecord[] = []
const NO_ROWS: FlatItem[] = []
const NO_PATTERNS: readonly string[] = []

const LETTER_TONE: Record<string, string> = {
  M: 'text-warn',
  T: 'text-warn',
  A: 'text-success',
  U: 'text-success',
  D: 'text-danger',
  '!': 'text-danger',
  R: 'text-accent',
  C: 'text-accent'
}

type ScmMenuState =
  | { kind: 'row'; x: number; y: number; item: FlatItem }
  | { kind: 'dir'; x: number; y: number; section: ScmRepoSection; path: string; group: ScmGroup }
  | { kind: 'repo'; x: number; y: number; section: ScmRepoSection }

interface FlatItem {
  id: string
  section: ScmRepoSection
  row: ScmRow
}

function itemId(section: ScmRepoSection, row: ScmRow): string {
  return `${section.key}\u0000${row.id}`
}

function absPath(record: RepoRecord, relPath: string): string {
  return `${record.path}/${relPath.replace(/\/$/, '')}`
}

/**
 * One thing a hover/menu action can operate on: a single changed row or a folder. Both
 * are described the same way so the row action component can drive either.
 */
interface ScmActionTarget {
  section: ScmRepoSection
  group: ScmGroup
  /** Shown in the discard confirmation. */
  name: string
  stagePaths: readonly string[]
  unstagePaths: readonly string[]
  trackedPaths: readonly string[]
  trashPath: string
  ignorePath: string
}

function rowActionTarget(section: ScmRepoSection, row: ScmRow): ScmActionTarget {
  return {
    section,
    group: row.group,
    name: row.name,
    stagePaths: row.group === 'staged' ? [] : stagePathspecs([row]),
    unstagePaths: row.group === 'staged' ? unstagePathspecs([row]) : [],
    trackedPaths: row.group === 'unstaged' ? [row.path] : [],
    trashPath: row.group === 'untracked' ? absPath(section.record, row.path) : '',
    ignorePath: row.path
  }
}

/** Directory a row's terminal starts in: the folder itself for directory rows, else the file's parent. */
function dirOf(item: FlatItem): string {
  const record = item.section.record
  if (item.row.path.endsWith('/')) {
    return `${record.path}/${item.row.path.replace(/\/+$/, '')}`
  }
  const file = absPath(record, item.row.path)
  const slash = file.lastIndexOf('/')
  return slash <= 0 ? record.path : file.slice(0, slash)
}

interface RepoBatch {
  record: RepoRecord
  paths: Set<string>
}

function collectBatches(
  picked: readonly FlatItem[],
  pathsFor: (row: ScmRow) => readonly string[]
): RepoBatch[] {
  const batches = new Map<string, RepoBatch>()
  for (const item of picked) {
    const paths = pathsFor(item.row)
    if (paths.length === 0) continue
    let batch = batches.get(item.section.key)
    if (batch === undefined) {
      batch = { record: item.section.record, paths: new Set() }
      batches.set(item.section.key, batch)
    }
    for (const path of paths) batch.paths.add(path)
  }
  return [...batches.values()]
}

interface OutgoingCommitsState {
  signature: string
  upstream: string
  total: number
  commits: CommitInfo[]
}

function outgoingSignature(status: RepoStatus | null): string | null {
  if (status === null || status.upstream === null || status.upstream.ahead <= 0) return null
  return `${status.head.sha ?? ''}|${status.upstream.ref}|${String(status.upstream.ahead)}`
}

async function invokeBatches(
  batches: readonly RepoBatch[],
  channel: 'git:stage' | 'git:unstage' | 'git:discard'
): Promise<void> {
  for (const batch of batches) {
    try {
      await api.invoke(channel, { gitDir: batch.record.gitDir, paths: [...batch.paths] })
    } catch (error) {
      notifyError(error instanceof Error ? error.message : String(error))
    }
  }
}

function sanitizeScmQuickFilter(stored: unknown): ScmQuickFilter | null {
  return typeof stored === 'string' &&
    (SCM_QUICK_FILTERS as readonly string[]).includes(stored)
    ? (stored as ScmQuickFilter)
    : null
}

function sanitizeScmQuery(stored: unknown): string | null {
  return typeof stored === 'string' ? stored.slice(0, 500) : null
}

export function ScmView(): JSX.Element {
  const { t } = useTranslation()
  const { descriptor, statuses, setIgnoredChanges, focusRepos } = useWorkspace()
  const tree = useTreeUi()
  const editor = useEditor()
  const externalTools = useExternalTools()
    const operations = useOperations()
  const graph = useGraph()
  const terminal = useTerminal()
  const settings = useSettings()
  const rowHeight = rowHeightFor(settings.density)
  const records = descriptor?.records ?? NO_RECORDS
  const trusted = descriptor?.trusted ?? false

  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [cursorId, setCursorId] = useState<string | null>(null)
  const [untrackedLimits, setUntrackedLimits] = useState<ReadonlyMap<string, number>>(new Map())
  const [menu, setMenu] = useState<ScmMenuState | null>(null)
  const [discardTargets, setDiscardTargets] = useState<ScmActionTarget[] | null>(null)
  const [scrollTarget, setScrollTarget] = useState<string | null>(null)
  const [repoScrollTarget, setRepoScrollTarget] = useState<string | null>(null)
  const stateRoot = workspaceStateKey(descriptor?.root ?? '', 'scm')
  const [quickFilter, setQuickFilter] = useUiState<ScmQuickFilter>(
    `${stateRoot}.quickFilter`,
    'changes',
    sanitizeScmQuickFilter
  )
  const [query, setQuery] = useUiState<string>(`${stateRoot}.query`, '', sanitizeScmQuery)
  const [outgoingByRepo, setOutgoingByRepo] = useState<
    ReadonlyMap<string, OutgoingCommitsState>
  >(new Map())
  const outgoingRequested = useRef(new Set<string>())
  const anchorRef = useRef<string | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  const rowRefs = useRef(new Map<string, HTMLDivElement>())
  const repoRefs = useRef(new Map<string, HTMLDivElement>())

  const statusFor = useCallback(
    (record: RepoRecord): RepoStatus | null => statuses.get(record.gitDir)?.status ?? null,
    [statuses]
  )

  const ignoredChanges = descriptor?.config.ignoredChanges
  const ignoredPatternsFor = useCallback(
    (record: RepoRecord): readonly string[] => ignoredChanges?.[record.relPath] ?? NO_PATTERNS,
    [ignoredChanges]
  )
  const isArchived = useCallback(
    (record: RepoRecord): boolean => isRepoArchived(descriptor?.config, record.relPath),
    [descriptor]
  )

  // Normal status collapses untracked directories to one entry (`dir/`). Resolve their
  // files so Source Control shows the same directory → file hierarchy as staged changes.
  const untrackedChildren = useUntrackedChildren(records, statuses)

  const sections = useMemo(
    () =>
      buildScmModel({
        records,
        statusFor,
        isSelected: tree.isScmSelected,
        onlySelected: tree.scmOnlySelected,
        groups: tree.scmGroups,
        untrackedLimitFor: (key) => untrackedLimits.get(key) ?? UNTRACKED_PAGE,
        ignoredFor: ignoredPatternsFor,
        isArchived,
        untrackedChildrenFor: (record, dirPath) =>
          untrackedChildren.get(`${record.gitDir}\0${dirPath}`),
        quickFilter,
        query
      }),
    [
      records,
      statusFor,
      tree.isScmSelected,
      tree.scmOnlySelected,
      tree.scmGroups,
      untrackedLimits,
      untrackedChildren,
      ignoredPatternsFor,
      isArchived,
      quickFilter,
      query
    ]
  )

  // Counts for every quick filter under the same scope/search/ignored-change rules.
  const filterCounts = useMemo(
    () =>
      countScmQuickFilters({
        records,
        statusFor,
        isSelected: tree.isScmSelected,
        onlySelected: tree.scmOnlySelected,
        groups: tree.scmGroups,
        ignoredFor: ignoredPatternsFor,
        isArchived,
        untrackedChildrenFor: (record, dirPath) =>
          untrackedChildren.get(`${record.gitDir}\0${dirPath}`),
        query
      }),
    [
      records,
      statusFor,
      tree.isScmSelected,
      tree.scmOnlySelected,
      tree.scmGroups,
      ignoredPatternsFor,
      isArchived,
      untrackedChildren,
      query
    ]
  )

  // Source Control sections on screen warm their repositories before the background queue.
  useEffect(() => {
    focusRepos(sections.map((section) => section.record.gitDir))
  }, [sections, focusRepos])

  const outgoingTargets = useMemo(() => {
    const targets: Array<{ key: string; gitDir: string; signature: string }> = []
    for (const section of sections) {
      const signature = outgoingSignature(statusFor(section.record))
      if (signature !== null) {
        targets.push({ key: section.key, gitDir: section.record.gitDir, signature })
      }
    }
    return targets
  }, [sections, statusFor])

  // Load the unpushed commit list whenever a repository reports commits ahead of its
  // upstream. Cached per HEAD + upstream signature so status bumps do not refetch.
  useEffect(() => {
    for (const target of outgoingTargets) {
      if (outgoingRequested.current.has(target.signature)) continue
      outgoingRequested.current.add(target.signature)
      void api
        .invoke('git:outgoing', { gitDir: target.gitDir, limit: 20 })
        .then((result) => {
          setOutgoingByRepo((current) => {
            const next = new Map(current)
            next.set(target.key, {
              signature: target.signature,
              upstream: result.upstream ?? '',
              total: result.total,
              commits: result.commits
            })
            return next
          })
        })
        .catch(() => {
          outgoingRequested.current.delete(target.signature)
        })
    }
  }, [outgoingTargets])

  const hiddenGroups = useMemo(
    () => SCM_GROUPS.filter((group) => !tree.scmGroups[group]),
    [tree.scmGroups]
  )
  const checkedCount = useMemo(
    () => records.filter((record) => tree.isScmSelected(checkoutKey(record))).length,
    [records, tree.isScmSelected]
  )
  const scopeFiltered = tree.scmOnlySelected && checkedCount < records.length
  const needle = query.trim()
  const filtersActive =
    hiddenGroups.length > 0 || scopeFiltered || quickFilter !== 'changes' || needle !== ''

  // Working-tree edits only reach the status pipeline through tree watches, so the
  // repos this view covers stay watched while it is mounted; released on unmount.
  const watchedRef = useRef(new Set<string>())
  useEffect(() => {
    const watched = watchedRef.current
    const desired = new Set<string>()
    for (const record of records) {
      if (record.gitDir === '') continue
      if (tree.scmOnlySelected && !tree.isScmSelected(checkoutKey(record))) continue
      desired.add(record.path)
    }
    for (const dir of desired) {
      if (watched.has(dir)) continue
      watched.add(dir)
      void api.invoke('fs:watch', { path: dir }).catch(() => {
        watched.delete(dir)
      })
    }
    for (const dir of [...watched]) {
      if (desired.has(dir)) continue
      watched.delete(dir)
      void api.invoke('fs:unwatch', { path: dir }).catch(() => undefined)
    }
  }, [records, tree.isScmSelected, tree.scmOnlySelected])

  useEffect(() => {
    const watched = watchedRef.current
    return () => {
      for (const dir of watched) void api.invoke('fs:unwatch', { path: dir }).catch(() => undefined)
      watched.clear()
    }
  }, [])

  const display = useMemo(() => {
    const collapsedSet = new Set(tree.scmCollapsed)
    return sections.map((section) => ({
      section,
      groups: section.groups.map((block) => ({
        block,
        nodes:
          tree.scmLayout === 'tree'
            ? buildScmFileNodes(block.rows, {
                sectionKey: section.key,
                group: block.group,
                isCollapsed: (key) => collapsedSet.has(key)
              })
            : block.rows.map((row): ScmFileNode => ({ kind: 'row', row, depth: 0 }))
      }))
    }))
  }, [sections, tree.scmLayout, tree.scmCollapsed])

  const items = useMemo(() => {
    const list: FlatItem[] = []
    const collapsed = new Set(tree.scmCollapsed)
    for (const { section, groups } of display) {
      if (collapsed.has(repoCollapseKey(section.key))) continue
      for (const { block, nodes } of groups) {
        if (collapsed.has(groupCollapseKey(section.key, block.group))) continue
        for (const node of nodes) {
          if (node.kind === 'row') list.push({ id: itemId(section, node.row), section, row: node.row })
        }
      }
    }
    return list
  }, [display, tree.scmCollapsed])

  const itemIndex = useMemo(() => {
    const index = new Map<string, number>()
    items.forEach((item, position) => index.set(item.id, position))
    return index
  }, [items])

  // Selections die with the rows they point at: staging moves a row into another group.
  useEffect(() => {
    setSelected((current) => {
      if (current.size === 0) return current
      const alive = new Set(items.map((item) => item.id))
      const next = new Set([...current].filter((id) => alive.has(id)))
      return next.size === current.size ? current : next
    })
  }, [items])

  const selectedItems = useMemo(
    () => (selected.size === 0 ? NO_ROWS : items.filter((item) => selected.has(item.id))),
    [selected, items]
  )

  const toggleCollapsed = useCallback(
    (key: string): void => {
      const next = new Set(tree.scmCollapsed)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      tree.setScmCollapsed([...next])
    },
    [tree]
  )

  const runStage = useCallback((picked: readonly FlatItem[]): void => {
    void invokeBatches(
      collectBatches(picked, (row) => stagePathspecs([row])),
      'git:stage'
    )
  }, [])

  const runUnstage = useCallback((picked: readonly FlatItem[]): void => {
    void invokeBatches(
      collectBatches(picked, (row) => unstagePathspecs([row])),
      'git:unstage'
    )
  }, [])

  const runStageGroup = useCallback(
    (section: ScmRepoSection, block: ScmGroupBlock, untracked: readonly string[] | undefined): void => {
      const paths =
        block.group === 'untracked' && untracked !== undefined
          ? [...untracked]
          : stagePathspecs(block.rows)
      if (paths.length === 0) return
      void invokeBatches([{ record: section.record, paths: new Set(paths) }], 'git:stage')
    },
    []
  )

  const runUnstageGroup = useCallback((section: ScmRepoSection, block: ScmGroupBlock): void => {
    const paths = unstagePathspecs(block.rows)
    if (paths.length === 0) return
    void invokeBatches([{ record: section.record, paths: new Set(paths) }], 'git:unstage')
  }, [])

  const runStageTarget = useCallback((target: ScmActionTarget): void => {
    if (target.stagePaths.length === 0) return
    void invokeBatches(
      [{ record: target.section.record, paths: new Set(target.stagePaths) }],
      'git:stage'
    )
  }, [])

  const runUnstageTarget = useCallback((target: ScmActionTarget): void => {
    if (target.unstagePaths.length === 0) return
    void invokeBatches(
      [{ record: target.section.record, paths: new Set(target.unstagePaths) }],
      'git:unstage'
    )
  }, [])

  const runDiscardTargets = useCallback((targets: readonly ScmActionTarget[]): void => {
    void (async () => {
      const batches = new Map<string, RepoBatch>()
      for (const target of targets) {
        if (target.trackedPaths.length === 0) continue
        let batch = batches.get(target.section.key)
        if (batch === undefined) {
          batch = { record: target.section.record, paths: new Set() }
          batches.set(target.section.key, batch)
        }
        for (const path of target.trackedPaths) batch.paths.add(path)
      }
      await invokeBatches([...batches.values()], 'git:discard')
      for (const target of targets) {
        if (target.trashPath === '') continue
        try {
          await api.invoke('fs:trash', { path: target.trashPath })
        } catch (error) {
          notifyError(error instanceof Error ? error.message : String(error))
        }
      }
    })()
  }, [])

  const confirmDiscardTargets = useCallback(
    (targets: readonly ScmActionTarget[]): void => {
      if (targets.length === 0) return
      if (targets.every((target) => target.group === 'untracked')) {
        runDiscardTargets(targets)
      } else {
        setDiscardTargets([...targets])
      }
    },
    [runDiscardTargets]
  )

  const confirmDiscard = useCallback(
    (picked: readonly FlatItem[]): void => {
      confirmDiscardTargets(picked.map((item) => rowActionTarget(item.section, item.row)))
    },
    [confirmDiscardTargets]
  )

  const toggleStaged = useCallback(
    (picked: readonly FlatItem[]): void => {
      const staged = picked.filter((item) => item.row.group === 'staged')
      const rest = picked.filter((item) => item.row.group !== 'staged')
      void (async () => {
        await invokeBatches(
          collectBatches(staged, (row) => unstagePathspecs([row])),
          'git:unstage'
        )
        await invokeBatches(
          collectBatches(rest, (row) => stagePathspecs([row])),
          'git:stage'
        )
      })()
    },
    []
  )

  /** Adds patterns to the checkout's ignored list, skipping normalized duplicates. */
  const writeIgnoredPatterns = useCallback(
    async (record: RepoRecord, patterns: readonly string[]): Promise<void> => {
      const current = descriptor?.config.ignoredChanges[record.relPath] ?? []
      const seen = new Set(current.map((entry) => normalizeIgnoredPattern(entry)))
      const merged = [...current]
      let changed = false
      for (const pattern of patterns) {
        const normalized = normalizeIgnoredPattern(pattern)
        if (normalized === null || seen.has(normalized)) continue
        seen.add(normalized)
        merged.push(pattern)
        changed = true
      }
      if (changed) await setIgnoredChanges(record.relPath, merged)
    },
    [descriptor, setIgnoredChanges]
  )

  const ignoreForNow = useCallback(
    (picked: readonly FlatItem[]): void => {
      const candidates = picked.filter((entry) => entry.row.group !== 'conflicts')
      if (candidates.length === 0) return
      void (async () => {
        // Staged changes would still ride along with a commit, so take them out of the index first.
        const staged = candidates.filter((entry) => entry.row.group === 'staged')
        await invokeBatches(
          collectBatches(staged, (row) => unstagePathspecs([row])),
          'git:unstage'
        )
        const byRepo = new Map<string, { record: RepoRecord; patterns: string[] }>()
        for (const entry of candidates) {
          const record = entry.section.record
          const bucket = byRepo.get(record.gitDir) ?? { record, patterns: [] }
          bucket.patterns.push(entry.row.path)
          byRepo.set(record.gitDir, bucket)
        }
        for (const bucket of byRepo.values()) {
          await writeIgnoredPatterns(bucket.record, bucket.patterns)
        }
        notify({ message: t('scm.ignoredNotice', { count: candidates.length }) })
      })().catch((error: unknown) => notifyError(error instanceof Error ? error.message : String(error)))
    },
    [t, writeIgnoredPatterns]
  )

  const ignoreDirForNow = useCallback(
    (section: ScmRepoSection, dirPath: string): void => {
      const record = section.record
      const prefix = `${dirPath}/`
      const behindDir = (path: string): boolean => path === dirPath || path.startsWith(prefix)
      void (async () => {
        const status = statusFor(record)
        const stagedPaths = new Set<string>()
        const counted = new Set<string>()
        if (status !== null) {
          for (const change of status.staged) {
            if (behindDir(change.path)) stagedPaths.add(change.path)
            if (change.origPath !== undefined && behindDir(change.origPath)) {
              stagedPaths.add(change.origPath)
            }
          }
          for (const change of [...status.staged, ...status.unstaged]) {
            if (behindDir(change.path)) counted.add(change.path)
          }
          for (const path of status.untracked) {
            if (!behindDir(path.replace(/\/+$/, ''))) continue
            const children = untrackedChildren.get(`${record.gitDir}\0${path}`)
            if (children !== undefined && children.length > 0) {
              for (const child of children) counted.add(child)
            } else {
              counted.add(path)
            }
          }
        }
        // Staged changes under the folder would still ride along with a commit,
        // so take them out of the index before hiding the folder.
        if (stagedPaths.size > 0) {
          await invokeBatches([{ record, paths: stagedPaths }], 'git:unstage')
        }
        await writeIgnoredPatterns(record, [`${dirPath}/`])
        notify({ message: t('scm.ignoredNotice', { count: counted.size }) })
      })().catch((error: unknown) => notifyError(error instanceof Error ? error.message : String(error)))
    },
    [statusFor, t, untrackedChildren, writeIgnoredPatterns]
  )

  const ignoreTarget = useCallback(
    (target: ScmActionTarget): void => {
      if (target.group !== 'untracked') return
      void api
        .invoke('git:ignore', {
          gitDir: target.section.record.gitDir,
          path: target.ignorePath
        })
        .then(({ pattern }) => {
          notify({ message: t('scm.ignored', { pattern }) })
        })
        .catch((error: unknown) => {
          notifyError(error instanceof Error ? error.message : String(error))
        })
    },
    [t]
  )

  const resolveConflict = useCallback(
    (item: FlatItem, resolution: ConflictSide): void => {
      void api
        .invoke('git:conflictResolve', {
          gitDir: item.section.record.gitDir,
          path: item.row.path,
          resolution
        })
        .then(() => {
          notify({ message: t('conflict.resolved', { name: item.row.name }) })
        })
        .catch((error: unknown) => {
          notifyServiceError(error, t)
        })
    },
    [t]
  )

  const openConflictInEditor = useCallback(
    (item: FlatItem): void => {
      editor.openFile(absPath(item.section.record, item.row.path))
    },
    [editor]
  )

  const openMergeTool = useCallback(
    (item: FlatItem): void => {
      void api
        .invoke('git:openMergeTool', {
          gitDir: item.section.record.gitDir,
          path: absPath(item.section.record, item.row.path)
        })
        .catch((error: unknown) => {
          notifyServiceError(error, t)
        })
    },
    [t]
  )

  const actions = useMemo((): ScmActions => {
    const canStage = selectedItems.some((item) => item.row.group !== 'staged')
    const canUnstage = selectedItems.some((item) => item.row.group === 'staged')
    const canDiscard = selectedItems.some(
      (item) => item.row.group === 'unstaged' || item.row.group === 'untracked'
    )
    return {
      hasSelection: () => selected.size > 0,
      canStage: () => canStage,
      canUnstage: () => canUnstage,
      canDiscard: () => canDiscard,
      stageSelected: () => {
        runStage(selectedItems.filter((item) => item.row.group !== 'staged'))
      },
      unstageSelected: () => {
        runUnstage(selectedItems.filter((item) => item.row.group === 'staged'))
      },
      discardSelected: () => {
        confirmDiscard(
          selectedItems.filter(
            (item) => item.row.group === 'unstaged' || item.row.group === 'untracked'
          )
        )
      }
    }
  }, [selected.size, selectedItems, runStage, runUnstage, confirmDiscard])

  useEffect(() => {
    tree.scmActions.current = actions
    return () => {
      if (tree.scmActions.current === actions) tree.scmActions.current = null
    }
  }, [tree.scmActions, actions])

  // The activity bar's Focus Source Control gesture lands here.
  useEffect(() => {
    if (tree.scmFocusTicket === 0) return
    listRef.current?.focus()
  }, [tree.scmFocusTicket])

  const scrollToId = (id: string): void => {
    rowRefs.current.get(id)?.scrollIntoView({ block: 'nearest' })
  }

  const syncExplorer = useCallback(
    (item: FlatItem): void => {
      tree.requestExplorerSelection(absPath(item.section.record, item.row.path))
    },
    [tree]
  )

  const selectSingle = (id: string, sync = true): void => {
    setCursorId(id)
    anchorRef.current = id
    setSelected(new Set([id]))
    if (!sync) return
    const item = items.find((entry) => entry.id === id)
    if (item !== undefined) syncExplorer(item)
  }

  // Selection requests from the left views: reveal and select a matching changed row, or
  // scroll to the owning repository section when the selected path itself has no change
  // (for example clicking a repository in the Repos view or a clean file in the Explorer).
  const pendingScmReveal = tree.pendingScmReveal
  useEffect(() => {
    if (pendingScmReveal === null) return
    const targetPath = pendingScmReveal.path
    const matches: FlatItem[] = []
    for (const section of sections) {
      for (const block of section.groups) {
        for (const row of block.rows) {
          if (absPath(section.record, row.path) === targetPath) {
            matches.push({ id: itemId(section, row), section, row })
          }
        }
      }
    }
    // A locate request can target a clean repository hidden by the current quick filter
    // or search text. Widen to "All" (and clear the search) before giving up, keeping the
    // request pending so the next sections pass can scroll to it.
    if (matches.length === 0 && (quickFilter !== 'all' || query.trim() !== '')) {
      let recordOwner: RepoRecord | null = null
      for (const record of records) {
        if (record.gitDir.length === 0 || isArchived(record)) continue
        if (targetPath !== record.path && !targetPath.startsWith(`${record.path}/`)) continue
        if (recordOwner === null || record.path.length > recordOwner.path.length) recordOwner = record
      }
      if (recordOwner !== null && !sections.some((section) => section.record.path === recordOwner.path)) {
        if (quickFilter !== 'all') setQuickFilter('all')
        if (query !== '') setQuery('')
        return
      }
    }
    tree.consumeScmReveal()
    if (matches.length === 0) {
      let owner: ScmRepoSection | null = null
      for (const section of sections) {
        const base = section.record.path
        if (targetPath !== base && !targetPath.startsWith(`${base}/`)) continue
        if (owner === null || base.length > owner.record.path.length) owner = section
      }
      if (owner === null) {
        setSelected(new Set())
        setCursorId(null)
        anchorRef.current = null
        return
      }
      const collapsedKeys = new Set(tree.scmCollapsed)
      if (collapsedKeys.delete(repoCollapseKey(owner.key))) tree.setScmCollapsed([...collapsedKeys])
      setSelected(new Set())
      setCursorId(null)
      anchorRef.current = null
      setRepoScrollTarget(owner.key)
      return
    }
    const collapsedKeys = new Set(tree.scmCollapsed)
    let expanded = false
    for (const match of matches) {
      if (collapsedKeys.delete(repoCollapseKey(match.section.key))) expanded = true
      if (collapsedKeys.delete(groupCollapseKey(match.section.key, match.row.group))) expanded = true
      for (const key of ancestorDirCollapseKeys(match.section.key, match.row.group, match.row.dir)) {
        if (collapsedKeys.delete(key)) expanded = true
      }
    }
    if (expanded) tree.setScmCollapsed([...collapsedKeys])
    const ids = matches.map((match) => match.id)
    setSelected(new Set(ids))
    setCursorId(ids[0] ?? null)
    anchorRef.current = ids[0] ?? null
    setScrollTarget(ids[0] ?? null)
  }, [pendingScmReveal, sections, tree, quickFilter, query, records, isArchived])

  useEffect(() => {
    if (scrollTarget === null) return
    const element = rowRefs.current.get(scrollTarget)
    if (element === undefined) return
    setScrollTarget(null)
    element.scrollIntoView({ block: 'nearest' })
  }, [scrollTarget, items])

  useEffect(() => {
    if (repoScrollTarget === null) return
    const element = repoRefs.current.get(repoScrollTarget)
    if (element === undefined) return
    setRepoScrollTarget(null)
    element.scrollIntoView({ block: 'start' })
  }, [repoScrollTarget, display])

  const openDiff = useCallback(
    (item: FlatItem, preview: boolean): void => {
      const spec = scmDiffSpec(item.row)
      if (spec === null) return
      editor.openDiff(repoInfoOf(item.section.record), spec, { preview })
    },
    [editor]
  )

  const onRowMouseDown = (event: MouseEvent<HTMLDivElement>, item: FlatItem): void => {
    if (event.button !== 0) return
    if (event.ctrlKey || event.metaKey) {
      setSelected((current) => {
        const next = new Set(current)
        if (next.has(item.id)) next.delete(item.id)
        else next.add(item.id)
        return next
      })
      setCursorId(item.id)
      anchorRef.current = item.id
      syncExplorer(item)
      return
    }
    if (event.shiftKey && anchorRef.current !== null) {
      const from = itemIndex.get(anchorRef.current)
      const to = itemIndex.get(item.id)
      if (from !== undefined && to !== undefined) {
        const [start, end] = from <= to ? [from, to] : [to, from]
        setSelected(new Set(items.slice(start, end + 1).map((entry) => entry.id)))
        setCursorId(item.id)
        syncExplorer(item)
        return
      }
    }
    selectSingle(item.id)
    openDiff(item, true)
  }

  const moveCursor = (direction: 1 | -1): void => {
    if (items.length === 0) return
    const current = cursorId === null ? -1 : (itemIndex.get(cursorId) ?? -1)
    const next = current === -1 ? (direction === 1 ? 0 : items.length - 1) : current + direction
    const item = items[next]
    if (item === undefined) return
    selectSingle(item.id)
    scrollToId(item.id)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (isEditableTarget(event.target as { tagName?: string; isContentEditable?: boolean })) return
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault()
        moveCursor(1)
        break
      case 'ArrowUp':
        event.preventDefault()
        moveCursor(-1)
        break
      case 'ArrowLeft': {
        const item = cursorId === null ? undefined : items[itemIndex.get(cursorId) ?? -1]
        if (item !== undefined) {
          event.preventDefault()
          const groupKey = groupCollapseKey(item.section.key, item.row.group)
          if (!tree.scmCollapsed.includes(groupKey)) toggleCollapsed(groupKey)
          else toggleCollapsed(repoCollapseKey(item.section.key))
        }
        break
      }
      case 'ArrowRight': {
        const item = cursorId === null ? undefined : items[itemIndex.get(cursorId) ?? -1]
        if (item !== undefined) {
          event.preventDefault()
          const groupKey = groupCollapseKey(item.section.key, item.row.group)
          if (tree.scmCollapsed.includes(groupKey)) toggleCollapsed(groupKey)
        }
        break
      }
      case ' ': {
        const picked = selectedItems.length > 0 ? selectedItems : cursorRow()
        if (picked.length === 0) return
        event.preventDefault()
        toggleStaged(picked)
        break
      }
      case 'Enter': {
        const item = cursorId === null ? undefined : items[itemIndex.get(cursorId) ?? -1]
        if (item === undefined) return
        event.preventDefault()
        openDiff(item, false)
        break
      }
      default:
        break
    }
  }

  const cursorRow = (): FlatItem[] => {
    if (cursorId === null) return NO_ROWS
    const item = items[itemIndex.get(cursorId) ?? -1]
    return item === undefined ? NO_ROWS : [item]
  }

  const copyPathOf = (target: FlatItem): void => {
    void api
      .invoke('app:copyText', { text: absPath(target.section.record, target.row.path) })
      .catch((error: unknown) => {
        notifyError(error instanceof Error ? error.message : String(error))
      })
  }

  const locateItems = (absolutePath: string, record: RepoRecord): ContextMenuItem[] => {
    // A path inside a nested repository or worktree belongs to that checkout, not
    // to the outer repository whose Source Control section lists it.
    const owner = recordForPath(records, absolutePath) ?? record
    return [
      {
        label: t('menu.revealInExplorer'),
        onSelect: () => tree.requestExplorerReveal(absolutePath)
      },
      {
        label: t('menu.revealInRepos'),
        onSelect: () => tree.requestRepoFocus(owner.path)
      }
    ]
  }

  const dirMenuItems = (
    section: ScmRepoSection,
    path: string,
    group: ScmGroup
  ): ContextMenuItem[] => {
    const locate = locateItems(absPath(section.record, path), section.record)
    if (group === 'conflicts') return locate
    return [
      {
        label: t('scm.ignoreDirForNow'),
        onSelect: () => ignoreDirForNow(section, path)
      },
      ...locate.map((entry, index) => (index === 0 ? { ...entry, divider: true } : entry))
    ]
  }

  const terminalItem = (path: string, record: RepoRecord): ContextMenuItem => ({
    label: t('menu.openTerminal'),
    disabled: record.worktreePrunable !== undefined && record.worktreePrunable !== null,
    onSelect: () => terminal.open(path)
  })

  const revealPath = (path: string): void => {
    void api.invoke('fs:reveal', { path }).catch((error: unknown) => {
      notifyError(error instanceof Error ? error.message : String(error))
    })
  }

  const repoMenuItems = (section: ScmRepoSection): ContextMenuItem[] => [
    ...locateItems(section.record.path, section.record),
    {
      label: t('menu.reveal'),
      divider: true,
      onSelect: () => revealPath(section.record.path)
    },
    terminalItem(section.record.path, section.record)
  ]

  const menuItems = (item: FlatItem): ContextMenuItem[] => {
    const itemPath = absPath(item.section.record, item.row.path)
    const itemKind = item.row.path.endsWith('/') ? ('dir' as const) : ('file' as const)
    if (item.row.group === 'conflicts') {
      return [
        // Resolution.
        { label: t('conflict.ours'), onSelect: () => resolveConflict(item, 'ours') },
        { label: t('conflict.theirs'), onSelect: () => resolveConflict(item, 'theirs') },
        { label: t('conflict.both'), onSelect: () => resolveConflict(item, 'both') },
        { divider: true, label: t('conflict.openInEditor'), onSelect: () => openConflictInEditor(item) },
        { label: t('conflict.openTool'), onSelect: () => openMergeTool(item) },
        // Finish and file actions.
        { divider: true, label: t('scm.resolve'), onSelect: () => runStage([item]) },
        ...locateItems(itemPath, item.section.record).map((entry, index) =>
          index === 0 ? { ...entry, divider: true } : entry
        ),
        terminalItem(dirOf(item), item.section.record),
        {
          label: t('menu.openWith'),
          onSelect: () => externalTools.openWith({ path: itemPath, kind: itemKind })
        },
        { label: t('menu.copyPath'), onSelect: () => copyPathOf(item) }
      ]
    }
    const picked = selected.has(item.id) ? selectedItems : [item]
    const canStage = picked.some((entry) => entry.row.group !== 'staged')
    const canUnstage = picked.some((entry) => entry.row.group === 'staged')
    const canDiscard = picked.some(
      (entry) => entry.row.group === 'unstaged' || entry.row.group === 'untracked'
    )
    const untracked = item.row.group === 'untracked'
    const menu: ContextMenuItem[] = []
    const inSelection = selected.has(item.id)
    if (canStage) {
      menu.push({
        label: t('scm.stage'),
        ...(inSelection ? { command: 'scm.stageSelected' } : {}),
        onSelect: () => runStage(picked.filter((entry) => entry.row.group !== 'staged'))
      })
    }
    if (canUnstage) {
      menu.push({
        label: t('scm.unstage'),
        ...(inSelection ? { command: 'scm.unstageSelected' } : {}),
        onSelect: () => runUnstage(picked.filter((entry) => entry.row.group === 'staged'))
      })
    }
    if (canDiscard) {
      menu.push({
        label: t('scm.discard'),
        ...(inSelection ? { command: 'scm.discardSelected' } : {}),
        onSelect: () =>
          confirmDiscard(
            picked.filter(
              (entry) => entry.row.group === 'unstaged' || entry.row.group === 'untracked'
            )
          )
      })
    }
    if (untracked) {
      menu.push({
        label: t('scm.ignore'),
        onSelect: () => ignoreTarget(rowActionTarget(item.section, item.row))
      })
    }
    menu.push({
      label: t('scm.ignoreForNow'),
      onSelect: () => ignoreForNow(picked)
    })
    const stashPaths = [
      ...new Set(
        picked
          .filter((entry) => entry.section.key === item.section.key && entry.row.group !== 'conflicts')
          .map((entry) => entry.row.path)
      )
    ]
    menu.push({
      label: t('stash.selectedMenu'),
      divider: true,
      onSelect: () => operations.openStashCreate(item.section.record, { paths: stashPaths })
    })
    menu.push({ ...terminalItem(dirOf(item), item.section.record), divider: true })
    menu.push(...locateItems(itemPath, item.section.record))
    menu.push({
      label: t('menu.openWith'),
      onSelect: () => externalTools.openWith({ path: itemPath, kind: itemKind })
    })
    menu.push({ label: t('menu.copyPath'), onSelect: () => copyPathOf(item) })
    return menu
  }

  const collapsed = useMemo(() => new Set(tree.scmCollapsed), [tree.scmCollapsed])

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-line px-2 py-1">
        <div
          role="group"
          aria-label={t('scm.quickFilter.label')}
          className="flex shrink-0 items-center rounded-md bg-ink/5 p-0.5"
        >
          {SCM_QUICK_FILTERS.map((filter) => (
            <button
              key={filter}
              type="button"
              aria-pressed={quickFilter === filter}
              title={t(`scm.quickFilterHints.${filter}`)}
              className={`rounded px-1.5 py-0.5 text-xs whitespace-nowrap ${
                quickFilter === filter
                  ? 'bg-panel text-ink shadow-sm'
                  : 'text-muted hover:text-ink'
              }`}
              onClick={() => setQuickFilter(filter)}
            >
              {t(`scm.quickFilter.${filter}`)}
              <span className="ml-1 inline-block min-w-[1.25em] rounded bg-ink/5 px-1 text-center text-[10px] tabular-nums opacity-70">
                {filterCounts[filter]}
              </span>
            </button>
          ))}
        </div>
        <div className="flex h-6 min-w-[110px] flex-1 items-center gap-1 rounded border border-line bg-canvas px-1.5 focus-within:border-accent">
          <SearchIcon className="size-3.5 shrink-0 text-muted" />
          <input
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return
              event.stopPropagation()
              setQuery('')
            }}
            placeholder={t('scm.filterPlaceholder')}
            aria-label={t('scm.filterPlaceholder')}
            spellCheck={false}
            autoComplete="off"
            className="min-w-0 flex-1 bg-transparent text-xs text-ink outline-none placeholder:text-muted"
          />
          {query !== '' && (
            <button
              type="button"
              title={t('scm.filterClear')}
              aria-label={t('scm.filterClear')}
              className="shrink-0 rounded p-0.5 text-muted hover:bg-ink/5 hover:text-ink"
              onClick={() => setQuery('')}
            >
              <XIcon className="size-3" />
            </button>
          )}
        </div>
      </div>
      {filtersActive && (
        <div className="flex shrink-0 items-center gap-2 border-b border-line px-2 py-1">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
            {quickFilter !== 'changes' && (
              <button
                type="button"
                title={t('scm.showAllRepos')}
                className="inline-flex max-w-full items-center gap-1 rounded border border-line px-1.5 py-0.5 text-xs text-ink hover:bg-ink/5"
                onClick={() => setQuickFilter('changes')}
              >
                <span className="truncate">{t(`scm.quickFilter.${quickFilter}`)}</span>
                <XIcon className="size-3 shrink-0 text-muted" />
              </button>
            )}
            {needle !== '' && (
              <button
                type="button"
                title={t('scm.filterClear')}
                className="inline-flex max-w-full items-center gap-1 rounded border border-line px-1.5 py-0.5 text-xs text-ink hover:bg-ink/5"
                onClick={() => setQuery('')}
              >
                <span className="truncate">{t('scm.filteringBy', { query: needle })}</span>
                <XIcon className="size-3 shrink-0 text-muted" />
              </button>
            )}
            {hiddenGroups.map((group) => (
              <button
                key={group}
                type="button"
                title={t('scm.showGroup', { group: t(`scm.groups.${group}`) })}
                className="inline-flex max-w-full items-center gap-1 rounded border border-line px-1.5 py-0.5 text-xs text-ink hover:bg-ink/5"
                onClick={() => tree.setScmGroups({ ...tree.scmGroups, [group]: true })}
              >
                <span className="truncate">
                  {t('scm.hiddenGroup', { group: t(`scm.groups.${group}`) })}
                </span>
                <XIcon className="size-3 shrink-0 text-muted" />
              </button>
            ))}
            {scopeFiltered && (
              <button
                type="button"
                title={t('scm.showAllRepos')}
                className="inline-flex max-w-full items-center gap-1 rounded border border-line px-1.5 py-0.5 text-xs text-ink hover:bg-ink/5"
                onClick={() => tree.setScmOnlySelected(false)}
              >
                <span className="truncate">
                  {t('scm.scopedRepos', { selected: checkedCount, total: records.length })}
                </span>
                <XIcon className="size-3 shrink-0 text-muted" />
              </button>
            )}
          </div>
          <button
            type="button"
            title={t('scm.clearAllFilters')}
            className="shrink-0 rounded px-1 py-0.5 text-xs text-muted hover:bg-ink/5 hover:text-ink"
            onClick={() => {
              tree.setScmGroups(DEFAULT_SCM_GROUPS)
              tree.setScmOnlySelected(false)
              setQuickFilter('changes')
              setQuery('')
            }}
          >
            {t('scm.showAll')}
          </button>
        </div>
      )}
      <div
        ref={listRef}
        tabIndex={0}
        role="tree"
        aria-label={t('view.scm')}
        className="min-h-0 flex-1 overflow-auto outline-none"
        onKeyDown={onKeyDown}
        onMouseDown={(event) => {
          if (event.target === listRef.current) setSelected(new Set())
        }}
      >
        {sections.length === 0 && (
          <p className="px-3 py-4 text-sm text-muted">
            {filtersActive ? t('scm.emptyFiltered') : t('scm.empty')}
          </p>
        )}
        {display.map(({ section, groups }) => {
          const repoCollapsed = collapsed.has(repoCollapseKey(section.key))
          const status = statusFor(section.record)
          const branch = branchLabel(section.record, status)
          const currentBranch = status?.head.ref ?? ''
          const outgoingState = outgoingByRepo.get(section.key)
          const outgoing =
            outgoingState !== undefined && outgoingState.signature === outgoingSignature(status)
              ? outgoingState
              : undefined
          const awaitingOutgoing =
            status !== null && status.upstream !== null && status.upstream.ahead > 0 && outgoing === undefined
          const outgoingCollapseKey = `outgoing:${section.key}`
          const outgoingCollapsed = collapsed.has(outgoingCollapseKey)
          const stageableRows =
            section.counts.unstaged + section.counts.untracked + section.counts.conflicts
          const totalChanges =
            section.counts.conflicts +
            section.counts.staged +
            section.counts.unstaged +
            section.counts.untracked
          return (
            <div
                key={section.key}
                ref={(element) => {
                  if (element === null) repoRefs.current.delete(section.key)
                  else repoRefs.current.set(section.key, element)
                }}
              className="border-b border-line">
              <div
                className="group/repo sticky top-0 z-10 flex h-8 items-center gap-1 border-b border-line bg-canvas pr-1 pl-1"
                onContextMenu={(event) => {
                  event.preventDefault()
                  setMenu({
                    kind: 'repo',
                    x: event.clientX,
                    y: event.clientY,
                    section
                  })
                }}
              >
                <button
                  type="button"
                  tabIndex={-1}
                  title={t('scm.toggleRepo')}
                  aria-label={t('scm.toggleRepo')}
                  aria-expanded={!repoCollapsed}
                  className="shrink-0 rounded p-0.5 text-muted hover:bg-ink/10 hover:text-ink"
                  onClick={() => toggleCollapsed(repoCollapseKey(section.key))}
                >
                  <ChevronRightIcon className={`size-3.5 ${repoCollapsed ? '' : 'rotate-90'}`} />
                </button>
                <span className="min-w-0 truncate text-[13px] font-semibold text-ink">
                  {needle !== '' ? (
                    <HighlightText text={section.record.name} query={needle} />
                  ) : (
                    section.record.name
                  )}
                </span>
                {branch !== '' && (
                  <button
                    type="button"
                    tabIndex={-1}
                    title={t('scm.branchPicker')}
                    className={`max-w-[45%] min-w-0 shrink-0 truncate rounded bg-ink/5 px-1 font-mono text-[11px] hover:bg-ink/10 hover:text-ink ${
                      status?.head.detached === true ? 'text-warn' : 'text-muted'
                    }`}
                    onClick={() => operations.openBranches(section.record)}
                  >
                    {branch}
                  </button>
                )}
                <span className="min-w-0 flex-1" />
                {totalChanges > 0 && (
                  <span
                    title={t('scm.changedFiles', { count: totalChanges })}
                    className="shrink-0 rounded-full bg-ink/10 px-1.5 text-[11px] leading-4 font-medium text-muted tabular-nums"
                  >
                    {totalChanges}
                  </span>
                )}
                {stageableRows > 0 && (
                  <button
                    type="button"
                    tabIndex={-1}
                    title={t('scm.stageAll')}
                    aria-label={t('scm.stageAll')}
                    className="hidden shrink-0 rounded p-0.5 text-muted hover:bg-ink/10 hover:text-ink group-hover/repo:block"
                    onClick={() => {
                      void api
                        .invoke('git:stageAll', { gitDir: section.record.gitDir })
                        .catch((error: unknown) => {
                          notifyError(error instanceof Error ? error.message : String(error))
                        })
                    }}
                  >
                    <PlusIcon className="size-3.5" />
                  </button>
                )}
                {section.counts.staged > 0 && (
                  <button
                    type="button"
                    tabIndex={-1}
                    title={t('scm.unstageAll')}
                    aria-label={t('scm.unstageAll')}
                    className="hidden shrink-0 rounded p-0.5 text-muted hover:bg-ink/10 hover:text-ink group-hover/repo:block"
                    onClick={() => {
                      void api
                        .invoke('git:unstageAll', { gitDir: section.record.gitDir })
                        .catch((error: unknown) => {
                          notifyError(error instanceof Error ? error.message : String(error))
                        })
                    }}
                  >
                    <MinusIcon className="size-3.5" />
                  </button>
                )}
                {section.record.kind !== 'bare' && (
                  <button
                    type="button"
                    tabIndex={-1}
                    title={t('stash.listMenu')}
                    aria-label={t('stash.listMenu')}
                    className="hidden shrink-0 rounded p-0.5 text-muted hover:bg-ink/10 hover:text-ink group-hover/repo:block"
                    onClick={() => operations.openStashes(section.record)}
                  >
                    <ArchiveIcon className="size-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  tabIndex={-1}
                  title={t('menu.openGraph')}
                  aria-label={t('menu.openGraph')}
                  className="shrink-0 rounded p-0.5 text-muted hover:bg-ink/10 hover:text-ink"
                  onClick={() => graph.openGraph(section.record)}
                >
                  <GraphIcon className="size-3.5" />
                </button>
              </div>

              {!repoCollapsed && status !== null && status.head.detached && (
                <div className="flex items-center gap-2 border-b border-line/60 bg-warn/10 px-3 py-1 text-xs text-warn">
                  <span className="min-w-0 flex-1 truncate">
                    {t('branches.detachedBanner', { sha: (status.head.sha ?? '').slice(0, 7) })}
                  </span>
                  <button
                    type="button"
                    title={t('scm.createBranchHere')}
                    className="shrink-0 rounded border border-warn/40 px-1.5 py-0.5 hover:bg-warn/15"
                    onClick={() =>
                      operations.openCreateBranch(section.record, {
                        startPoint: status.head.sha ?? 'HEAD'
                      })
                    }
                  >
                    {t('branches.createHere')}
                  </button>
                </div>
              )}

              {section.operation !== 'none' && (
                <OperationBanner
                  record={section.record}
                  operation={section.operation}
                  conflicts={section.counts.conflicts}
                />
              )}

              {!repoCollapsed && (
                <CommitBox record={section.record} status={status} trusted={trusted} />
              )}

              {!repoCollapsed && (outgoing !== undefined || awaitingOutgoing) && currentBranch !== '' && (
                <div className="ml-1.5 border-l-2 border-accent/30">
                  <div className="flex h-6 items-center gap-1 pr-1 pl-2 text-[11px] font-semibold text-muted hover:text-ink">
                    <button
                      type="button"
                      tabIndex={-1}
                      title={t('scm.toggleGroup')}
                      aria-expanded={!outgoingCollapsed}
                      className="flex min-w-0 flex-1 items-center gap-1 text-left"
                      onClick={() => toggleCollapsed(outgoingCollapseKey)}
                    >
                      <ChevronRightIcon
                        className={`size-3 shrink-0 ${outgoingCollapsed ? '' : 'rotate-90'}`}
                      />
                      <UploadIcon className="size-3 shrink-0" />
                      <span className="truncate">{t('sync.outgoingTitle')}</span>
                      {outgoing !== undefined && (
                        <span className="shrink-0 font-normal tabular-nums">{outgoing.total}</span>
                      )}
                    </button>
                    {outgoing !== undefined && (
                      <RemotePushMenu
                        gitDir={section.record.gitDir}
                        mainContent={t('sync.pushAction')}
                        mainTitle={t('sync.outgoingTitle')}
                        wrapperClassName="shrink-0"
                        mainClassName="rounded-l border border-line px-1.5 py-0.5 text-[11px] font-normal text-ink hover:bg-ink/5"
                        caretClassName="rounded-r border border-l-0 border-line px-0.5 py-0.5 text-muted hover:bg-ink/5 hover:text-ink"
                        onMain={() =>
                          operations.pushBranch(section.record, currentBranch, { hasUpstream: true })
                        }
                        onPush={(remotes) =>
                          operations.pushToRemotes(section.record, currentBranch, remotes, {
                            hasUpstream: true
                          })
                        }
                      />
                    )}
                  </div>
                  {!outgoingCollapsed && awaitingOutgoing && (
                    <p className="py-1 pl-5 text-xs text-muted">{t('sync.outgoingLoading')}</p>
                  )}
                  {!outgoingCollapsed && outgoing !== undefined && (
                    <>
                      {outgoing.commits.map((commit) => (
                        <div
                          key={commit.sha}
                          role="treeitem"
                          title={t('sync.outgoingPushHint', { sha: commit.sha.slice(0, 7) })}
                          className="flex cursor-pointer items-center gap-1.5 pr-1 text-sm select-none hover:bg-accent/10"
                          style={{ height: rowHeight, paddingLeft: 20 }}
                          onClick={() =>
                            operations.pushBranch(section.record, currentBranch, {
                              hasUpstream: true
                            })
                          }
                        >
                          <UploadIcon className="size-3 shrink-0 text-muted" />
                          <span className="shrink-0 font-mono text-xs text-muted">
                            {commit.sha.slice(0, 7)}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-ink">{commit.subject}</span>
                          <span className="hidden max-w-[35%] shrink-0 truncate text-xs text-muted sm:inline">
                            {commit.author.name}
                          </span>
                        </div>
                      ))}
                      {outgoing.total > outgoing.commits.length && (
                        <p className="py-1 pr-2 text-xs text-muted" style={{ paddingLeft: 20 }}>
                          {t('sync.outgoingMore', { count: outgoing.total - outgoing.commits.length })}
                        </p>
                      )}
                    </>
                  )}
                </div>
              )}

              {!repoCollapsed && (
                <div className="ml-1.5 border-l-2 border-ink/10">
                  {groups.map(({ block, nodes }) => {
                    const groupKey = groupCollapseKey(section.key, block.group)
                    const groupCollapsed = collapsed.has(groupKey)
                    return (
                      <div key={block.group}>
                        <div className="flex h-6 items-center pr-1 pl-2 text-[11px] font-semibold text-muted hover:text-ink">
                          <button
                            type="button"
                            tabIndex={-1}
                            title={t('scm.toggleGroup')}
                            aria-expanded={!groupCollapsed}
                            className="flex min-w-0 flex-1 items-center gap-1 text-left"
                            onClick={() => toggleCollapsed(groupKey)}
                          >
                            <ChevronRightIcon
                              className={`size-3 shrink-0 ${groupCollapsed ? '' : 'rotate-90'}`}
                            />
                            <span className="truncate">{t(`scm.groups.${block.group}`)}</span>
                            <span className="shrink-0 font-normal tabular-nums">
                              {block.rows.length + block.hidden}
                            </span>
                          </button>
                          {/* Batch action: move every staged file in this group out of the index. */}
                          {block.group === 'staged' && (
                            <RowButton
                              label={t('scm.unstageGroup')}
                              onClick={() => runUnstageGroup(section, block)}
                              icon={<MinusIcon className="size-3.5" />}
                            />
                          )}
                          {/* Batch action: move every unstaged or untracked file in this group into the index. */}
                          {(block.group === 'unstaged' || block.group === 'untracked') && (
                            <RowButton
                              label={t('scm.stageGroup')}
                              onClick={() => runStageGroup(section, block, status?.untracked)}
                              icon={<PlusIcon className="size-3.5" />}
                            />
                          )}
                        </div>
                        {!groupCollapsed &&
                          nodes.map((node) =>
                            node.kind === 'dir'
                              ? renderDir(section, node, block)
                              : renderRow(section, node.row, node.depth, tree.scmLayout !== 'tree')
                          )}
                        {!groupCollapsed && block.hidden > 0 && (
                          <button
                            type="button"
                            tabIndex={-1}
                            title={t('scm.showMoreHint')}
                            className="block w-full py-1 pr-2 pl-4 text-left text-xs text-accent hover:underline"
                            onClick={() =>
                              setUntrackedLimits((current) => {
                                const next = new Map(current)
                                next.set(
                                  section.key,
                                  (next.get(section.key) ?? UNTRACKED_PAGE) + UNTRACKED_PAGE
                                )
                                return next
                              })
                            }
                          >
                            {t('scm.showMore', { count: block.hidden })}
                          </button>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {menu !== null && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={
            menu.kind === 'row'
              ? menuItems(menu.item)
              : menu.kind === 'dir'
                ? dirMenuItems(menu.section, menu.path, menu.group)
                : repoMenuItems(menu.section)
          }
          onClose={() => setMenu(null)}
        />
      )}

      {discardTargets !== null && (
        <ConfirmDialog
          title={t('scm.discardTitle')}
          body={
            discardTargets.length === 1
              ? t('scm.discardBodyOne', { name: discardTargets[0]?.name ?? '' })
              : t('scm.discardBodyMany', { count: discardTargets.length })
          }
          confirmLabel={t('scm.discard')}
          danger
          onConfirm={() => {
            const targets = discardTargets
            setDiscardTargets(null)
            runDiscardTargets(targets)
          }}
          onClose={() => setDiscardTargets(null)}
        />
      )}
    </div>
  )

  function renderDir(
    section: ScmRepoSection,
    node: Extract<ScmFileNode, { kind: 'dir' }>,
    block: ScmGroupBlock
  ): JSX.Element {
    const prefix = `${node.path}/`
    const dirRows = block.rows.filter((row) => row.path.startsWith(prefix))
    const paths = new Set(dirRows.map((row) => row.path))
    if (block.group === 'untracked') {
      const repoPrefix = `${section.record.gitDir}\0`
      for (const [key, children] of untrackedChildren) {
        if (!key.startsWith(repoPrefix)) continue
        for (const child of children) if (child.startsWith(prefix)) paths.add(child)
      }
    }
    const canStage = block.group === 'unstaged' || block.group === 'untracked'
    const target: ScmActionTarget = {
      section,
      group: block.group,
      name: node.name,
      stagePaths: canStage ? [...paths] : [],
      unstagePaths:
        block.group === 'staged'
          ? unstagePathspecs(dirRows)
          : [],
      trackedPaths: block.group === 'unstaged' ? [...paths] : [],
      trashPath:
        block.group === 'untracked' ? absPath(section.record, node.path) : '',
      ignorePath: `${node.path}/`
    }
    return (
      <div
        key={node.key}
        role="treeitem"
        aria-expanded={!node.collapsed}
        title={t('scm.toggleDir')}
        className="group/row flex cursor-default items-center gap-1.5 pr-1 text-sm text-muted select-none hover:bg-ink/5"
        style={{ height: rowHeight, paddingLeft: 12 + node.depth * 14 }}
        onMouseDown={(event) => {
          if (event.button !== 0) return
          toggleCollapsed(node.key)
        }}
        onContextMenu={(event) => {
          event.preventDefault()
          setMenu({ kind: 'dir', x: event.clientX, y: event.clientY, section, path: node.path, group: block.group })
        }}
      >
        <ChevronRightIcon className={`size-3 shrink-0 ${node.collapsed ? '' : 'rotate-90'}`} />
        <FileTypeIcon name={node.name} isDir expanded={!node.collapsed} className="size-3.5" />
        <span className="min-w-0 truncate text-ink">
          {needle !== '' ? <HighlightText text={node.name} query={needle} /> : node.name}
        </span>
        <span className="shrink-0 rounded-full bg-ink/10 px-1.5 text-[11px] leading-4 text-muted tabular-nums">
          {node.count}
        </span>
        <span className="min-w-0 flex-1" />
        <ScmRowActions
          group={block.group}
          subject="dir"
          onStage={target.stagePaths.length > 0 ? () => runStageTarget(target) : undefined}
          onUnstage={
            target.unstagePaths.length > 0 ? () => runUnstageTarget(target) : undefined
          }
          onDiscard={
            target.trackedPaths.length > 0 || target.trashPath !== ''
              ? () => confirmDiscardTargets([target])
              : undefined
          }
          onIgnore={block.group === 'untracked' ? () => ignoreTarget(target) : undefined}
        />
      </div>
    )
  }

  function renderRow(
    section: ScmRepoSection,
    row: ScmRow,
    depth = 0,
    showDir = true
  ): JSX.Element {
    const id = itemId(section, row)
    const isCursor = id === cursorId
    const isSelected = selected.has(id)
    const tone = LETTER_TONE[row.letter] ?? 'text-muted'
    const item: FlatItem = { id, section, row }
    const target = rowActionTarget(section, row)
    const hasDir = showDir && row.dir !== ''
    return (
      <div
        key={id}
        ref={(element) => {
          if (element === null) rowRefs.current.delete(id)
          else rowRefs.current.set(id, element)
        }}
        role="treeitem"
        aria-selected={isSelected}
        title={`${row.dir}${row.dir === '' ? '' : '/'}${row.name}`}
        className={`group/row flex cursor-default items-center gap-1.5 pr-1 text-sm select-none ${
          isCursor ? 'bg-accent/10' : isSelected ? 'bg-ink/5' : 'hover:bg-ink/5'
        }`}
        style={{ height: rowHeight, paddingLeft: 12 + depth * 14 }}
        onMouseDown={(event) => onRowMouseDown(event, item)}
        onDoubleClick={() => openDiff(item, false)}
        onContextMenu={(event) => {
          event.preventDefault()
          // Right-click selects the row for the menu without steering the Explorer view.
          if (!selected.has(id)) selectSingle(id, false)
          setMenu({ kind: 'row', x: event.clientX, y: event.clientY, item })
        }}
      >
        <span className={`w-3 shrink-0 text-center font-mono text-xs ${tone}`}>{row.letter}</span>
        <span
          className={`min-w-0 truncate text-ink ${hasDir ? 'max-w-[45%] shrink-0' : ''}`}
        >
          {needle !== '' ? <HighlightText text={row.name} query={needle} /> : row.name}
        </span>
        {hasDir && (
          <span className="min-w-0 truncate font-mono text-xs text-muted">{row.dir}</span>
        )}
        <span className="min-w-0 flex-1" />
        <ScmRowActions
          group={row.group}
          onStage={
            target.stagePaths.length > 0 && row.group !== 'conflicts'
              ? () => runStageTarget(target)
              : undefined
          }
          onUnstage={target.unstagePaths.length > 0 ? () => runUnstageTarget(target) : undefined}
          onDiscard={
            target.trackedPaths.length > 0 || target.trashPath !== ''
              ? () => confirmDiscardTargets([target])
              : undefined
          }
          onIgnore={row.group === 'untracked' ? () => ignoreTarget(target) : undefined}
          onResolveConflict={
            row.group === 'conflicts' ? () => runStage([item]) : undefined
          }
          onConflictSide={
            row.group === 'conflicts' ? (side) => resolveConflict(item, side) : undefined
          }
        />
      </div>
    )
  }
}
