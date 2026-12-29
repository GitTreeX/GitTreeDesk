import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent
} from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useTranslation } from 'react-i18next'
import {
  GRAPH_CURVE_VALUES,
  GRAPH_DENSITY_VALUES,
  type CommitDetails,
  type CommitFileStat,
  type FileChange,
  type GitRef,
  type GraphCurveValue,
  type GraphDensityValue,
  type GraphStashEntry,
  type RepoRecord
} from '@gitreedesk/shared'
import { api } from '../api'
import { baseName, repoInfoOf, useEditor, type GraphTab } from '../contexts/editor'
import { EMPTY_GRAPH_FILTERS, useGraph, type GraphFilters } from '../contexts/graph'
import { useOperations, type CommitTarget } from '../contexts/operations-context'
import { useSettings } from '../contexts/settings'
import { useWorkspace } from '../contexts/workspace'
import { notify } from '../notify'
import { CHANGE_LETTER } from '../lib/change-letter'
import { errorText, notifyServiceError, notifyUndoable, stashNotice } from '../lib/reporting'
import { relativeTime } from '../lib/relative-time'
import { normalizeGraphCurve, normalizeGraphDensity, rowHeightForGraph } from '../theme'
import { useSettingValue } from '../use-setting-value'
import { useRepoMenu } from '../use-repo-menu'
import { useUiState } from '../use-ui-state'
import {
  GUTTER_MIN_WIDTH,
  gutterLayout,
  layoutCommits,
  mergeStashCommits,
  prioritizedRefName,
  refsBySha,
  type GraphRow
} from '../tree/graph-model'
import { ConfirmDialog } from './ConfirmDialog'
import { ContextMenu, type ContextMenuItem } from './ContextMenu'
import { CompareFilesDialog } from './CompareFilesDialog'
import { OperationBanner } from './OperationBanner'
import { GraphModeSwitch, WorkspaceActivityView } from './WorkspaceActivityView'
import { ChevronDownIcon, SearchIcon, XIcon } from './icons'

const PICKER_LIMIT = 60
const REPO_PICKER_WIDTH_DEFAULT = 288
const REPO_PICKER_WIDTH_MIN = 220
const REPO_PICKER_WIDTH_MAX = 720

function clampRepoPickerWidth(width: number): number {
  return Math.min(Math.max(Math.round(width), REPO_PICKER_WIDTH_MIN), REPO_PICKER_WIDTH_MAX)
}

function sanitizeRepoPickerWidth(stored: unknown): number | null {
  return typeof stored === 'number' && Number.isFinite(stored)
    ? clampRepoPickerWidth(stored)
    : null
}

/** Lane colors from a fixed palette; a lane keeps its color across rows. */
const LANE_COLORS = [
  '#4f8feb',
  '#e0953d',
  '#43a56c',
  '#b06fd6',
  '#d9628b',
  '#3fb0c9',
  '#c2543f',
  '#8a8f98'
]

function laneColor(lane: number): string {
  return LANE_COLORS[lane % LANE_COLORS.length] as string
}

/** Commit body collapsed to a single line: line breaks become spaces. */
function bodyLine(body: string): string {
  return body
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join(' ')
}

function isEditableTarget(target: EventTarget | null): boolean {  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

/** True while a drag across graph text has left a non-empty selection behind. */
function hasTextSelection(): boolean {
  const selection = window.getSelection()
  return selection !== null && !selection.isCollapsed && selection.toString().length > 0
}

function sameRevs(a: string[] | null, b: string[] | null): boolean {
  if (a === null || b === null) return a === b
  return a.length === b.length && a.every((entry, index) => entry === b[index])
}

function filtersEqual(a: GraphFilters, b: GraphFilters): boolean {
  return (
    a.author === b.author &&
    a.path === b.path &&
    a.since === b.since &&
    a.until === b.until &&
    a.grep === b.grep &&
    a.currentBranch === b.currentBranch &&
    sameRevs(a.revs, b.revs)
  )
}

function chipClass(ref: GitRef): string {
  const base = 'inline-block max-w-36 shrink-0 truncate rounded border px-1 text-[10px] leading-4'
  if (ref.isHead) return `${base} border-accent bg-accent font-semibold text-white`
  if (ref.kind === 'branch') return `${base} border-accent/40 bg-accent/10 text-accent`
  if (ref.kind === 'tag') return `${base} border-warn/40 bg-warn/10 text-warn`
  return `${base} border-line bg-ink/5 text-muted`
}

const STASH_CHIP_CLASS =
  'inline-block max-w-36 shrink-0 truncate rounded border border-success/40 bg-success/10 px-1 text-[10px] leading-4 text-success'

interface CompareState {
  from: string
  to: string
  files: readonly FileChange[]
}

/**
 * The Graph pane shows either one repository's lanes or, in workspace mode, the
 * activity timeline of every checked repository. The mode is a pane-wide
 * preference, so a graph tab standing in for it swaps its body wholesale.
 */
export function GraphView({ tab }: { tab: GraphTab }): JSX.Element | null {
  const graph = useGraph()
  if (graph.mode === 'workspace') return <WorkspaceActivityView />
  return <RepoGraphView tab={tab} />
}

function RepoGraphView({ tab }: { tab: GraphTab }): JSX.Element | null {
  const { t } = useTranslation()
  const { locale } = useSettings()
  const graph = useGraph()
  const editor = useEditor()
  const operations = useOperations()
  const workspace = useWorkspace()
    const gitDir = tab.repo.gitDir
  const record = useMemo(
    () => workspace.descriptor?.records.find((candidate) => candidate.gitDir === gitDir) ?? null,
    [workspace.descriptor, gitDir]
  )
  const slice = graph.slices.get(gitDir)
  const baseCommits = useMemo(() => slice?.commits ?? [], [slice?.commits])
  const stashEntries = useMemo(() => slice?.stashes ?? [], [slice?.stashes])
  const commits = useMemo(
    () => mergeStashCommits(baseCommits, stashEntries),
    [baseCommits, stashEntries]
  )
  const stashBySha = useMemo(
    () => new Map(stashEntries.map((entry) => [entry.commit.sha, entry])),
    [stashEntries]
  )
  const filters = slice?.filters ?? EMPTY_GRAPH_FILTERS

  const [rowDensity, setRowDensity] = useSettingValue<GraphDensityValue>(
    ['appearance', 'graphDensity'],
    'normal',
    normalizeGraphDensity
  )
  const rowHeight = rowHeightForGraph(rowDensity)
  const [laneCurve, setLaneCurve] = useSettingValue<GraphCurveValue>(
    ['appearance', 'graphCurve'],
    'smooth',
    normalizeGraphCurve
  )

  const rootRef = useRef<HTMLDivElement | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const searchRef = useRef<HTMLInputElement | null>(null)
  const refsBoxRef = useRef<HTMLDivElement | null>(null)
  const repoBoxRef = useRef<HTMLDivElement | null>(null)

  // The lane gutter measures its pane, keeps a user-set width, and compresses
  // lane spacing when a repository has more lanes than the pane can hold.
  const [paneWidth, setPaneWidth] = useState(0)
  const [storedGutter, setStoredGutter] = useUiState<number | null>(
    'graph-gutter-width',
    null,
    (stored) => (typeof stored === 'number' && Number.isFinite(stored) ? stored : null)
  )
  const [dragGutter, setDragGutter] = useState<number | null>(null)
  const dragWidthRef = useRef<number | null>(null)
  const gutterWidthRef = useRef(0)

  useEffect(() => {
    const element = scrollRef.current
    if (element === null) return
    const measure = (): void => setPaneWidth(element.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const startGutterDrag = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>): void => {
      event.preventDefault()
      const startX = event.clientX
      const startWidth = gutterWidthRef.current
      const maxWidth = Math.max(GUTTER_MIN_WIDTH, (scrollRef.current?.clientWidth ?? 0) * 0.6)
      dragWidthRef.current = startWidth
      setDragGutter(startWidth)
      const onMove = (moveEvent: MouseEvent): void => {
        const next = Math.min(
          Math.max(startWidth + (moveEvent.clientX - startX), GUTTER_MIN_WIDTH),
          maxWidth
        )
        dragWidthRef.current = next
        setDragGutter(next)
      }
      const onUp = (): void => {
        window.removeEventListener('mousemove', onMove)
        window.removeEventListener('mouseup', onUp)
        const final = dragWidthRef.current
        dragWidthRef.current = null
        setDragGutter(null)
        if (final !== null) setStoredGutter(Math.round(final))
      }
      window.addEventListener('mousemove', onMove)
      window.addEventListener('mouseup', onUp)
    },
    [setStoredGutter]
  )

  const [repoPickerOpen, setRepoPickerOpen] = useState(false)
  const [repoQuery, setRepoQuery] = useState('')
  const [repoPickerWidth, setRepoPickerWidth] = useUiState<number>(
    'graph-repo-picker-width',
    REPO_PICKER_WIDTH_DEFAULT,
    sanitizeRepoPickerWidth
  )
  const [dragRepoPicker, setDragRepoPicker] = useState<number | null>(null)
  const repoPickerWidthRef = useRef(REPO_PICKER_WIDTH_DEFAULT)
  repoPickerWidthRef.current = dragRepoPicker ?? repoPickerWidth

  const startRepoPickerDrag = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>): void => {
      event.preventDefault()
      event.stopPropagation()
      const startX = event.clientX
      const startWidth = repoPickerWidthRef.current
      const left = repoBoxRef.current?.getBoundingClientRect().left ?? 0
      const maxWidth = Math.max(
        REPO_PICKER_WIDTH_MIN,
        Math.min(REPO_PICKER_WIDTH_MAX, window.innerWidth - left - 8)
      )
      let final = startWidth
      setDragRepoPicker(startWidth)
      const onMove = (moveEvent: MouseEvent): void => {
        final = Math.min(
          Math.max(startWidth + (moveEvent.clientX - startX), REPO_PICKER_WIDTH_MIN),
          maxWidth
        )
        setDragRepoPicker(final)
      }
      const onUp = (): void => {
        window.removeEventListener('mousemove', onMove)
        window.removeEventListener('mouseup', onUp)
        setDragRepoPicker(null)
        setRepoPickerWidth(clampRepoPickerWidth(final))
      }
      window.addEventListener('mousemove', onMove)
      window.addEventListener('mouseup', onUp)
    },
    [setRepoPickerWidth]
  )
  const repoMenu = useRepoMenu()
  const [repoMenuAt, setRepoMenuAt] = useState<{ x: number; y: number } | null>(null)
  useEffect(() => {
    if (!repoPickerOpen) return
    const onDown = (event: MouseEvent): void => {
      if (repoBoxRef.current !== null && !repoBoxRef.current.contains(event.target as Node)) {
        setRepoPickerOpen(false)
      }
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [repoPickerOpen])

  const repoMatches = useMemo(() => {
    const needle = repoQuery.trim().toLowerCase()
    const records = (workspace.descriptor?.records ?? []).filter(
      (candidate) => candidate.gitDir.length > 0
    )
    const matches =
      needle === ''
        ? records
        : records.filter(
            (candidate) =>
              candidate.name.toLowerCase().includes(needle) ||
              candidate.relPath.toLowerCase().includes(needle)
          )
    return matches.slice(0, PICKER_LIMIT)
  }, [workspace.descriptor, repoQuery])

  const chooseRepo = useCallback(
    (target: RepoRecord): void => {
      setRepoPickerOpen(false)
      setRepoQuery('')
      if (target.gitDir === gitDir) return
      graph.openGraph(target)
    },
    [graph, gitDir]
  )

  // The draft mirrors the stored filters while the user types; text fields
  // commit on a short debounce, everything else commits immediately.
  const [draft, setDraft] = useState<GraphFilters>(filters)
  const draftRef = useRef(draft)
  draftRef.current = draft
  const committedRef = useRef<GraphFilters>(filters)

  useEffect(() => {
    if (filtersEqual(filters, committedRef.current)) return
    if (!filtersEqual(draftRef.current, committedRef.current)) return
    committedRef.current = filters
    setDraft(filters)
  }, [filters])

  useEffect(() => {
    if (filtersEqual(draft, committedRef.current)) return
    const timer = setTimeout(() => {
      committedRef.current = draft
      graph.setFilters(gitDir, {
        author: draft.author,
        path: draft.path,
        since: draft.since,
        until: draft.until,
        grep: draft.grep
      })
    }, 300)
    return () => clearTimeout(timer)
  }, [draft, gitDir, graph])

  const applyNow = useCallback(
    (update: Partial<GraphFilters>): void => {
      const next = { ...draftRef.current, ...update }
      committedRef.current = next
      setDraft(next)
      graph.setFilters(gitDir, update)
    },
    [graph, gitDir]
  )

  const [refsOpen, setRefsOpen] = useState(false)
  useEffect(() => {
    if (!refsOpen) return
    const onDown = (event: MouseEvent): void => {
      if (refsBoxRef.current !== null && !refsBoxRef.current.contains(event.target as Node)) {
        setRefsOpen(false)
      }
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [refsOpen])

  const [cursor, setCursor] = useState<string | null>(null)
  const [selection, setSelection] = useState<ReadonlySet<string>>(new Set())
  const [detailSha, setDetailSha] = useState<string | null>(null)
  const [detailAttempt, setDetailAttempt] = useState(0)
  const [compareBase, setCompareBase] = useState<string | null>(null)
  const [compare, setCompare] = useState<CompareState | null>(null)
  const [stashDropAsk, setStashDropAsk] = useState<GraphStashEntry | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; branch: string | null } | null>(null)
  const [shaMenu, setShaMenu] = useState<{ x: number; y: number; sha: string } | null>(null)
  const [messageMenu, setMessageMenu] = useState<{ x: number; y: number; message: string } | null>(null)
  const [fileMenu, setFileMenu] = useState<{ x: number; y: number; file: CommitFileStat } | null>(null)

  const layout = useMemo(() => layoutCommits(commits), [commits])
  const laneCount = Math.max(layout.laneCount, 1)
  const gutter = gutterLayout(laneCount, paneWidth, dragGutter ?? storedGutter)
  gutterWidthRef.current = gutter.width
  const refs = useMemo(() => refsBySha(slice?.refs ?? []), [slice?.refs])

  const status = workspace.statuses.get(gitDir)?.status ?? null
  const headStatus = status?.head
  const detached = headStatus?.detached === true
  const operation = status?.operation ?? 'none'
  const conflicts = status?.conflicted.length ?? 0

  const virtualizer = useVirtualizer({
    count: commits.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
    overscan: 12
  })

  useEffect(() => {
    virtualizer.measure()
  }, [rowHeight, virtualizer])

  // A timeline row asks this repository graph to select and reveal one commit.
  const revealedTicket = useRef(0)
  useEffect(() => {
    const reveal = graph.reveal
    if (reveal === null || reveal.gitDir !== gitDir || revealedTicket.current === reveal.token) return
    const index = commits.findIndex((commit) => commit.sha === reveal.sha)
    if (index < 0) {
      // Keep waiting while a page is still landing, then give up on this ticket.
      if (slice === undefined || !slice.loading) revealedTicket.current = reveal.token
      return
    }
    revealedTicket.current = reveal.token
    setSelection(new Set([reveal.sha]))
    setCursor(reveal.sha)
    setDetailSha(reveal.sha)
    virtualizer.scrollToIndex(index, { align: 'center' })
  }, [commits, gitDir, graph.reveal, slice, virtualizer])

  const onScroll = useCallback((): void => {
    const element = scrollRef.current
    if (element === null) return
    if (element.scrollHeight - element.scrollTop - element.clientHeight < rowHeight * 20) {
      graph.loadMore(gitDir)
    }
  }, [graph, gitDir, rowHeight])

  // Commit details load on demand for the open row.
  const [details, setDetails] = useState<CommitDetails | null>(null)
  const [detailsError, setDetailsError] = useState<string | null>(null)
  const [detailsLoading, setDetailsLoading] = useState(false)
  useEffect(() => {
    if (detailSha === null) {
      setDetails(null)
      setDetailsError(null)
      setDetailsLoading(false)
      return
    }
    let live = true
    setDetails(null)
    setDetailsError(null)
    setDetailsLoading(true)
    void (async () => {
      try {
        const { commit } = await api.invoke('git:commitDetails', { gitDir, sha: detailSha })
        if (!live) return
        setDetails(commit)
        setDetailsLoading(false)
      } catch (failure) {
        if (!live) return
        setDetailsError(errorText(failure, t))
        setDetailsLoading(false)
      }
    })()
    return () => {
      live = false
    }
  }, [gitDir, detailSha, detailAttempt, t])

  const dateFormatter = useMemo(
    () => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }),
    [locale]
  )

  const copyText = useCallback(
    (text: string): void => {
      void api.invoke('app:copyText', { text }).catch((failure: unknown) => {
        notifyServiceError(failure, t)
      })
    },
    [t]
  )

  const checkoutCommit = useCallback(
    (sha: string): void => {
      void (async () => {
        try {
          const { stash } = await api.invoke('git:checkoutDetach', { gitDir, rev: sha })
          notify({ message: t('graph.checkout.done', { sha: sha.slice(0, 7) }) })
          const notice = stashNotice(stash, t)
          if (notice !== null) notify({ message: notice, tone: stash.stashConflict ? 'error' : 'info' })
        } catch (failure) {
          notifyServiceError(failure, t)
        }
      })()
    },
    [gitDir, t]
  )

  const checkoutBranch = useCallback(
    (name: string): void => {
      void (async () => {
        try {
          const { stash } = await api.invoke('git:branchCheckout', { gitDir, name })
          notify({ message: t('branches.switched', { name }) })
          // Attaching HEAD to a branch at the current commit does not move its sha.
          graph.reload(gitDir)
          const notice = stashNotice(stash, t)
          if (notice !== null) notify({ message: notice, tone: stash.stashConflict ? 'error' : 'info' })
        } catch (failure) {
          notifyServiceError(failure, t)
        }
      })()
    },
    [gitDir, graph, t]
  )

  const openCompareFile = useCallback(
    (from: string, to: string, file: FileChange): void => {
      if (record === null) return
      editor.openDiff(repoInfoOf(record), {
        path: file.path,
        origPath: file.origPath,
        from: { kind: 'rev', rev: from },
        to: { kind: 'rev', rev: to }
      })
    },
    [editor, record]
  )

  const runCompare = useCallback(
    (from: string, to: string): void => {
      void (async () => {
        try {
          const { files } = await api.invoke('git:diffFiles', {
            gitDir,
            from: { kind: 'rev', rev: from },
            to: { kind: 'rev', rev: to }
          })
          const first = files[0]
          if (files.length === 0) {
            notify({ message: t('graph.compare.noDiff') })
          } else if (files.length === 1 && first !== undefined) {
            openCompareFile(from, to, first)
          } else {
            setCompare({ from, to, files })
          }
        } catch (failure) {
          notifyServiceError(failure, t)
        }
      })()
    },
    [gitDir, openCompareFile, t]
  )

  const openFileDiff = useCallback(
    (file: CommitFileStat): void => {
      if (record === null || details === null) return
      editor.openCommitDiff({
        repo: repoInfoOf(record),
        sha: details.sha,
        parent: details.parents[0] ?? null,
        path: file.path,
        ...(file.origPath !== undefined ? { origPath: file.origPath } : {}),
        subject: details.message.split('\n')[0] ?? ''
      })
    },
    [details, editor, record]
  )

  const applyStash = useCallback(
    (entry: GraphStashEntry): void => {
      void (async () => {
        try {
          const result = await api.invoke('git:stashApply', {
            gitDir,
            stash: entry.selector
          })
          if (result.stopped) {
            notify({ message: t('stash.applyStopped'), tone: 'error' })
          } else {
            notifyUndoable(t, gitDir, t('stash.applied'), result.undo)
          }
          graph.reload(gitDir)
        } catch (failure) {
          notifyServiceError(failure, t)
        }
      })()
    },
    [gitDir, graph, t]
  )

  const popStash = useCallback(
    (entry: GraphStashEntry): void => {
      void (async () => {
        try {
          const result = await api.invoke('git:stashPop', {
            gitDir,
            stash: entry.selector
          })
          if (result.stopped) {
            notify({ message: t('stash.popStopped'), tone: 'error' })
          } else {
            notifyUndoable(t, gitDir, t('stash.popped'), result.undo)
          }
          graph.reload(gitDir)
        } catch (failure) {
          notifyServiceError(failure, t)
        }
      })()
    },
    [gitDir, graph, t]
  )

  const dropStash = useCallback(
    (entry: GraphStashEntry): void => {
      setStashDropAsk(null)
      void (async () => {
        try {
          const result = await api.invoke('git:stashDrop', {
            gitDir,
            stash: entry.selector
          })
          notifyUndoable(t, gitDir, t('stash.dropped'), result.undo)
          graph.reload(gitDir)
        } catch (failure) {
          notifyServiceError(failure, t)
        }
      })()
    },
    [gitDir, graph, t]
  )

  const moveCursor = useCallback(
    (delta: number): void => {
      if (commits.length === 0) return
      const index = cursor === null ? -1 : commits.findIndex((commit) => commit.sha === cursor)
      const base = index === -1 ? (delta > 0 ? -1 : commits.length) : index
      const nextIndex = Math.max(0, Math.min(commits.length - 1, base + delta))
      const next = commits[nextIndex]
      if (next === undefined) return
      setCursor(next.sha)
      virtualizer.scrollToIndex(nextIndex, { align: 'auto' })
    },
    [commits, cursor, virtualizer]
  )

  const onKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>): void => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        searchRef.current?.focus()
        return
      }
      if (isEditableTarget(event.target)) return
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        moveCursor(1)
      } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        moveCursor(-1)
      } else if (event.key === 'Enter') {
        if (cursor !== null) setDetailSha(cursor)
      } else if (event.key === 'Escape') {
        if (menu !== null) setMenu(null)
        else if (shaMenu !== null) setShaMenu(null)
        else if (messageMenu !== null) setMessageMenu(null)
        else if (fileMenu !== null) setFileMenu(null)
        else if (detailSha !== null) setDetailSha(null)
      }
    },
    [cursor, detailSha, fileMenu, menu, messageMenu, moveCursor, shaMenu]
  )

  const clickRow = useCallback(
    (event: ReactMouseEvent, sha: string, isStash: boolean): void => {
      // Finishing a drag over row text keeps the selection instead of opening details.
      if (hasTextSelection()) return
      rootRef.current?.focus()
      if (!isStash && (event.ctrlKey || event.metaKey)) {
        setCursor(sha)
        setSelection((current) => {
          const next = new Set(current)
          // A multi-selection only groups real commits; a stash selected earlier drops out.
          for (const selected of next) {
            if (stashBySha.has(selected)) next.delete(selected)
          }
          if (next.has(sha)) next.delete(sha)
          else next.add(sha)
          return next
        })
        return
      }
      setCursor(sha)
      setSelection(new Set([sha]))
      setDetailSha(sha)
    },
    [stashBySha]
  )

  const openRowMenu = useCallback(
    (
      event: ReactMouseEvent,
      sha: string,
      branch: string | null = null,
      isStash = false
    ): void => {
      event.preventDefault()
      rootRef.current?.focus()
      setCursor(sha)
      setSelection((current) =>
        isStash || !current.has(sha) ? new Set([sha]) : current
      )
      setMenu({ x: event.clientX, y: event.clientY, branch })
    },
    []
  )

  const openDetailsMenu = useCallback(
    (event: ReactMouseEvent): void => {
      if (detailSha === null) return
      if (!selection.has(detailSha)) {
        setCursor(detailSha)
        setSelection(new Set([detailSha]))
      }
      setMenu({ x: event.clientX, y: event.clientY, branch: null })
    },
    [detailSha, selection]
  )

  const toggleRev = useCallback(
    (name: string): void => {
      const current = draftRef.current.revs ?? []
      const next = current.includes(name)
        ? current.filter((entry) => entry !== name)
        : [...current, name]
      applyNow({ revs: next.length > 0 ? next : null })
    },
    [applyNow]
  )

  const selectedTargets = useMemo<CommitTarget[]>(() => {
    const ordered: CommitTarget[] = []
    for (const commit of baseCommits) {
      if (selection.has(commit.sha)) {
        ordered.push({ sha: commit.sha, subject: commit.subject, parents: commit.parents })
      }
    }
    return ordered
  }, [baseCommits, selection])

  const selectedStash = useMemo<GraphStashEntry | null>(() => {
    if (selection.size !== 1) return null
    const [sha] = selection
    return sha === undefined ? null : (stashBySha.get(sha) ?? null)
  }, [selection, stashBySha])

  const isPushed = useCallback(
    (sha: string): boolean => slice !== undefined && slice.upstream !== null && !slice.outgoing.includes(sha),
    [slice]
  )

  const menuItems = useMemo<ContextMenuItem[]>(() => {
    if (menu === null || record === null) return []
    const items: ContextMenuItem[] = []
    if (selectedStash !== null && selectedTargets.length === 0) {
      items.push({
        label: t('graph.menu.applyStash'),
        onSelect: () => applyStash(selectedStash)
      })
      items.push({
        label: t('graph.menu.popStash'),
        onSelect: () => popStash(selectedStash)
      })
      items.push({
        label: t('graph.menu.dropStash'),
        onSelect: () => setStashDropAsk(selectedStash)
      })
      items.push({
        divider: true,
        label: t('graph.menu.copySha'),
        onSelect: () => copyText(selectedStash.commit.sha.slice(0, 7)),
        submenu: [
          {
            label: t('graph.menu.copyFullSha'),
            onSelect: () => copyText(selectedStash.commit.sha)
          }
        ]
      })
      items.push({
        label: t('graph.menu.copyStash'),
        onSelect: () => copyText(selectedStash.selector)
      })
      return items
    }
    const single = selectedTargets.length === 1 ? selectedTargets[0] : undefined
    if (single !== undefined) {
      const refName = prioritizedRefName(refs.get(single.sha) ?? [])
      const commitRefs = refs.get(single.sha) ?? []
      // Right-clicking a branch chip acts on that branch instead of the first one at the commit.
      const selectedBranch =
        menu.branch !== null
          ? (commitRefs.find((ref) => ref.kind === 'branch' && ref.name === menu.branch) ?? null)
          : null
      if (selectedBranch !== null) {
        items.push({
          label: t('graph.menu.checkoutBranch', { branch: selectedBranch.name }),
          disabled: selectedBranch.isHead || record.kind === 'bare',
          onSelect: () => {
            if (!selectedBranch.isHead) checkoutBranch(selectedBranch.name)
          }
        })
      } else {
        items.push({
          label: t('graph.menu.checkout'),
          onSelect: () => checkoutCommit(single.sha)
        })
      }
      items.push({
        label: t('graph.menu.createBranch'),
        onSelect: () => operations.openCreateBranch(record, { startPoint: single.sha })
      })
      const localBranch =
        selectedBranch ??
        commitRefs.find((ref) => ref.kind === 'branch' && ref.isHead) ??
        commitRefs.find((ref) => ref.kind === 'branch')
      const pushTarget = localBranch?.name ?? (detached ? null : (headStatus?.ref ?? null))
      const pushHasUpstream =
        localBranch !== undefined ? localBranch.upstream !== null : status?.upstream != null
      items.push({
        label: t('graph.menu.createTag'),
        onSelect: () => operations.openCreateTag(record, { target: single.sha })
      })
      items.push({
        label: t('graph.menu.push'),
        disabled: pushTarget === null,
        onSelect: () => {
          if (pushTarget === null) return
          operations.pushBranch(record, pushTarget, {
            hasUpstream: pushHasUpstream,
            selectAllRemotes: true
          })
        }
      })
      const deleteTarget =
        selectedBranch ??
        commitRefs.find((ref) => ref.kind === 'branch' && !ref.isHead) ??
        null
      items.push({
        label:
          deleteTarget !== null
            ? t('graph.menu.deleteBranch', { branch: deleteTarget.name })
            : t('graph.menu.deleteBranchNone'),
        disabled: deleteTarget === null || record.kind === 'bare',
        onSelect: () => {
          if (deleteTarget !== null) operations.deleteBranch(record, deleteTarget.name)
        }
      })
      items.push({
        divider: true,
        label: t('graph.menu.cherryPick'),
        onSelect: () => operations.openCherryPick(record, [single])
      })
      items.push({
        label: t('graph.menu.revert'),
        onSelect: () => operations.openRevert(record, [single])
      })
      if (!detached) {
        items.push({
          label: t('graph.menu.reset'),
          onSelect: () => operations.openReset(record, single)
        })
        items.push({
          label: t('graph.menu.rebaseOnto'),
          onSelect: () => operations.rebaseOnto(record, single.sha)
        })
        items.push({
          label: t('graph.menu.rebaseInteractive'),
          onSelect: () => operations.beginInteractiveRebase(record, single.sha)
        })
      }
      items.push({
        label: t('graph.menu.edit'),
        onSelect: () =>
          operations.openEditCommits(record, [single], { pushed: isPushed(single.sha) })
      })
      items.push({
        divider: true,
        label: t('graph.menu.copySha'),
        onSelect: () => copyText(single.sha.slice(0, 7)),
        submenu: [
          {
            label: t('graph.menu.copyFullSha'),
            onSelect: () => copyText(single.sha)
          }
        ]
      })
      items.push({
        label: t('graph.menu.copyMessage'),
        onSelect: () => {
          const info = baseCommits.find((commit) => commit.sha === single.sha)
          if (info === undefined) return
          copyText(info.body === '' ? info.subject : `${info.subject}\n\n${info.body}`)
        }
      })
      items.push({
        label: t('graph.menu.copyRef'),
        disabled: refName === null,
        onSelect: () => {
          if (refName !== null) copyText(refName)
        }
      })
      items.push({
        divider: true,
        label: t('graph.menu.selectCompare'),
        disabled: compareBase === single.sha,
        onSelect: () => setCompareBase(single.sha)
      })
      if (compareBase !== null && compareBase !== single.sha) {
        const base = compareBase
        items.push({
          label: t('graph.menu.compareWith', { sha: base.slice(0, 7) }),
          onSelect: () => {
            setCompareBase(null)
            runCompare(base, single.sha)
          }
        })
      }
    } else if (selectedTargets.length > 1) {
      items.push({
        label: t('graph.menu.cherryPickMany', { count: selectedTargets.length }),
        onSelect: () => operations.openCherryPick(record, selectedTargets)
      })
      items.push({
        label: t('graph.menu.revertMany', { count: selectedTargets.length }),
        onSelect: () => operations.openRevert(record, selectedTargets)
      })
      items.push({
        divider: true,
        label: t('graph.menu.editMany', { count: selectedTargets.length }),
        onSelect: () =>
          operations.openEditCommits(record, selectedTargets, {
            pushed: selectedTargets.some((target) => isPushed(target.sha))
          })
      })
    }
    return items
  }, [
    applyStash,
    baseCommits,
    checkoutBranch,
    checkoutCommit,
    compareBase,
    copyText,
    detached,
    headStatus,
    isPushed,
    menu,
    operations,
    popStash,
    record,
    refs,
    runCompare,
    selectedStash,
    selectedTargets,
    status,
    t
  ])

  const shaMenuItems = useMemo<ContextMenuItem[]>(() => {
    if (shaMenu === null) return []
    return [
      {
        label: t('graph.details.copyShortId'),
        onSelect: () => copyText(shaMenu.sha.slice(0, 7)),
        submenu: [
          {
            label: t('graph.details.copyLongId'),
            onSelect: () => copyText(shaMenu.sha)
          }
        ]
      }
    ]
  }, [copyText, shaMenu, t])

  const messageMenuItems = useMemo<ContextMenuItem[]>(() => {
    if (messageMenu === null) return []
    return [
      {
        label: t('graph.details.copyMessage'),
        onSelect: () => copyText(messageMenu.message)
      }
    ]
  }, [copyText, messageMenu, t])

  const fileMenuItems = useMemo<ContextMenuItem[]>(() => {
    if (fileMenu === null || record === null) return []
    const { file } = fileMenu
    const repoPath = file.path
    const workspacePath =
      record.relPath === '' || record.relPath === '.'
        ? file.path
        : `${record.relPath}/${file.path}`
    const absolutePath = `${record.path}/${file.path}`
    return [
      {
        label: t('graph.details.fileMenu.fileName'),
        onSelect: () => copyText(baseName(file.path))
      },
      {
        label: t('graph.details.fileMenu.repoPath'),
        onSelect: () => copyText(repoPath)
      },
      {
        label: t('graph.details.fileMenu.workspacePath'),
        onSelect: () => copyText(workspacePath)
      },
      {
        label: t('graph.details.fileMenu.absolutePath'),
        onSelect: () => copyText(absolutePath)
      }
    ]
  }, [copyText, fileMenu, record, t])

  if (slice === undefined) return null
  const detailStash = detailSha === null ? undefined : stashBySha.get(detailSha)

  const shownFilters =
    !filtersEqual(draft, EMPTY_GRAPH_FILTERS) || !filtersEqual(filters, EMPTY_GRAPH_FILTERS)
  const selectedRevs = new Set(draft.revs ?? [])
  const inputClass =
    'h-6 min-w-0 rounded border border-line bg-canvas px-2 text-xs text-ink outline-none focus:border-accent'

  return (
    <div
      ref={rootRef}
      tabIndex={0}
      onKeyDown={onKeyDown}
      className="flex min-h-0 flex-1 outline-none"
    >
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line bg-panel px-2 py-1.5 text-xs">
          <GraphModeSwitch />
          <div ref={repoBoxRef} className="relative">
            <button
              type="button"
              aria-label={t('graph.repoPicker.label')}
              title={t('graph.repoPicker.label')}
              aria-expanded={repoPickerOpen}
              className="flex h-6 max-w-48 items-center gap-1 rounded border border-line bg-canvas px-2 text-xs text-ink hover:bg-ink/5"
              onClick={() => setRepoPickerOpen((current) => !current)}
            >
              <span className="min-w-0 truncate">{record?.name ?? tab.repo.name}</span>
              <ChevronDownIcon className="size-3.5 shrink-0 text-muted" />
            </button>
            {repoPickerOpen && (
              <div
                className="absolute top-7 left-0 z-30"
                style={{ width: dragRepoPicker ?? repoPickerWidth }}
              >
                <div className="overflow-hidden rounded-md border border-line bg-panel shadow-lg">
                  <div className="flex items-center gap-2 border-b border-line px-2 py-1.5">
                    <SearchIcon className="size-3.5 shrink-0 text-muted" />
                    <input
                      autoFocus
                      value={repoQuery}
                      onChange={(event) => setRepoQuery(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Escape') setRepoPickerOpen(false)
                        if (event.key === 'Enter' && repoMatches[0] !== undefined) {
                          chooseRepo(repoMatches[0])
                        }
                      }}
                      placeholder={t('graph.repoPicker.search')}
                      aria-label={t('graph.repoPicker.search')}
                      className="w-full bg-transparent text-xs text-ink outline-none"
                    />
                  </div>
                  <div className="max-h-72 overflow-x-hidden overflow-y-auto py-1">
                    {repoMatches.length === 0 && (
                      <p className="px-3 py-1 text-xs text-muted">{t('graph.repoPicker.empty')}</p>
                    )}
                    {repoMatches.map((candidate) => (
                      <button
                        key={candidate.gitDir}
                        type="button"
                        onClick={() => chooseRepo(candidate)}
                        className={`flex w-full min-w-0 flex-col gap-0.5 px-3 py-1 text-left hover:bg-ink/5 ${
                          candidate.gitDir === gitDir ? 'text-accent' : 'text-ink'
                        }`}
                      >
                        <span className="w-full truncate text-xs">{candidate.name}</span>
                        <span
                          className="w-full truncate font-mono text-[10px] leading-3 text-muted/70"
                          title={candidate.relPath}
                        >
                          {candidate.relPath}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
                <div
                  role="separator"
                  aria-orientation="vertical"
                  aria-label={t('graph.repoPicker.resize')}
                  title={t('graph.repoPicker.resize')}
                  onMouseDown={startRepoPickerDrag}
                  className="absolute inset-y-1 -right-1 w-2 cursor-col-resize rounded hover:bg-accent/40"
                />
              </div>
            )}
          </div>
          {record !== null && (
            <button
              type="button"
              aria-label={t('menu.moreActions')}
              title={t('menu.moreActions')}
              aria-expanded={repoMenuAt !== null}
              className="flex size-6 shrink-0 items-center justify-center rounded border border-line bg-canvas text-xs leading-none text-muted hover:bg-ink/5 hover:text-ink"
              onClick={(event) => {
                const rect = event.currentTarget.getBoundingClientRect()
                setRepoMenuAt(repoMenuAt === null ? { x: rect.left, y: rect.bottom } : null)
              }}
            >
              …
            </button>
          )}
          <input
            ref={searchRef}
            value={draft.grep}
            placeholder={t('graph.toolbar.search')}
            onChange={(event) => setDraft((current) => ({ ...current, grep: event.target.value }))}
            className={`${inputClass} w-44`}
          />
          <div ref={refsBoxRef} className="relative">
            <button
              type="button"
              className={`h-6 rounded border px-2 text-xs ${
                selectedRevs.size > 0
                  ? 'border-accent/50 bg-accent/10 text-accent'
                  : 'border-line bg-canvas text-muted hover:text-ink'
              }`}
              onClick={() => setRefsOpen((current) => !current)}
            >
              {selectedRevs.size === 0
                ? t('graph.toolbar.refsAll')
                : t('graph.toolbar.refsCount', { count: selectedRevs.size })}
            </button>
            {refsOpen && (
              <div className="absolute top-7 left-0 z-30 max-h-72 w-64 overflow-y-auto rounded-md border border-line bg-panel py-1 shadow-lg">
                {slice.refs.length === 0 && (
                  <p className="px-3 py-1 text-xs text-muted">{t('graph.toolbar.refsEmpty')}</p>
                )}
                {(['branch', 'remote', 'tag'] as const).map((kind) => {
                  const group = slice.refs.filter((ref) => ref.kind === kind)
                  if (group.length === 0) return null
                  return (
                    <div key={kind}>
                      <p className="px-3 pt-1 text-[10px] font-semibold tracking-wide text-muted uppercase">
                        {t(`graph.toolbar.kinds.${kind}`)}
                      </p>
                      {group.map((ref) => (
                        <label
                          key={ref.fullName}
                          className="flex cursor-pointer items-center gap-2 px-3 py-0.5 hover:bg-ink/5"
                        >
                          <input
                            type="checkbox"
                            checked={selectedRevs.has(ref.name)}
                            className="accent-accent"
                            onChange={() => toggleRev(ref.name)}
                          />
                          <span className="truncate text-xs text-ink" title={ref.fullName}>
                            {ref.name}
                          </span>
                        </label>
                      ))}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
          <input
            value={draft.author}
            placeholder={t('graph.toolbar.author')}
            onChange={(event) => setDraft((current) => ({ ...current, author: event.target.value }))}
            className={`${inputClass} w-28`}
          />
          <input
            value={draft.path}
            placeholder={t('graph.toolbar.path')}
            onChange={(event) => setDraft((current) => ({ ...current, path: event.target.value }))}
            className={`${inputClass} w-32`}
          />
          <label className="flex items-center gap-1 text-muted">
            <span>{t('graph.toolbar.since')}</span>
            <input
              type="date"
              value={draft.since}
              onChange={(event) => setDraft((current) => ({ ...current, since: event.target.value }))}
              className={inputClass}
            />
          </label>
          <label className="flex items-center gap-1 text-muted">
            <span>{t('graph.toolbar.until')}</span>
            <input
              type="date"
              value={draft.until}
              onChange={(event) => setDraft((current) => ({ ...current, until: event.target.value }))}
              className={inputClass}
            />
          </label>
          <label className="flex cursor-pointer items-center gap-1 text-ink">
            <input
              type="checkbox"
              checked={draft.currentBranch}
              className="accent-accent"
              onChange={() => applyNow({ currentBranch: !draft.currentBranch })}
            />
            {t('graph.toolbar.currentBranch')}
          </label>
          {shownFilters && (
            <button
              type="button"
              className="h-6 rounded px-2 text-muted hover:bg-ink/5 hover:text-ink"
              onClick={() => applyNow(EMPTY_GRAPH_FILTERS)}
            >
              {t('graph.toolbar.clear')}
            </button>
          )}
          {slice.capped && (
            <span className="ml-auto text-warn">
              {t('graph.capped', { count: slice.total ?? commits.length })}
            </span>
          )}
          <label className="flex items-center gap-1 text-muted">
            <span>{t('graph.curve.label')}</span>
            <select
              value={laneCurve}
              aria-label={t('graph.curve.label')}
              onChange={(event) => setLaneCurve(event.target.value as GraphCurveValue)}
              className={inputClass}
            >
              {GRAPH_CURVE_VALUES.map((value) => (
                <option key={value} value={value}>
                  {t(`settings.options.graphCurve.${value}`)}
                </option>
              ))}
            </select>
          </label>
          <label className={`${slice.capped ? '' : 'ml-auto'} flex items-center gap-1 text-muted`}>
            <span>{t('graph.density.label')}</span>
            <select
              value={rowDensity}
              aria-label={t('graph.density.label')}
              onChange={(event) => setRowDensity(event.target.value as GraphDensityValue)}
              className={inputClass}
            >
              {GRAPH_DENSITY_VALUES.map((value) => (
                <option key={value} value={value}>
                  {t(`settings.options.graphDensity.${value}`)}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            title={t('graph.refresh')}
            aria-label={t('graph.refresh')}
            disabled={slice.loading}
            className="shrink-0 rounded border border-line bg-canvas px-2 py-0.5 text-muted hover:bg-ink/5 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
            onClick={() => graph.reload(gitDir)}
          >
            {t('graph.refresh')}
          </button>
        </div>

        {detached && record !== null && (
          <div className="flex shrink-0 items-center gap-2 border-b border-line/60 bg-warn/10 px-3 py-1 text-xs text-warn">
            <span className="min-w-0 flex-1 truncate">
              {t('branches.detachedBanner', { sha: (headStatus?.sha ?? '').slice(0, 7) })}
            </span>
            <button
              type="button"
              className="shrink-0 rounded border border-warn/40 px-1.5 py-0.5 hover:bg-warn/15"
              onClick={() =>
                operations.openCreateBranch(record, { startPoint: headStatus?.sha ?? 'HEAD' })
              }
            >
              {t('branches.createHere')}
            </button>
          </div>
        )}

        {operation !== 'none' && record !== null && (
          <OperationBanner record={record} operation={operation} conflicts={conflicts} />
        )}

        {slice.error !== null && commits.length > 0 && (
          <div className="flex shrink-0 items-center gap-2 border-b border-line bg-panel px-3 py-1.5 text-xs">
            <span className="min-w-0 flex-1 truncate text-danger" title={slice.error}>
              {slice.error}
            </span>
            <button
              type="button"
              className="shrink-0 rounded px-2 py-0.5 text-muted hover:bg-ink/5 hover:text-ink"
              onClick={() => graph.reload(gitDir)}
            >
              {t('graph.retry')}
            </button>
          </div>
        )}

        <div
          ref={scrollRef}
          onScroll={onScroll}
          onMouseDown={() => rootRef.current?.focus()}
          className="min-h-0 flex-1 overflow-auto select-text"
        >
          {commits.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-6">
              <p className="max-w-md text-center text-sm break-words text-muted">
                {slice.loading ? t('graph.loading') : (slice.error ?? t('graph.empty'))}
              </p>
              {!slice.loading && slice.error !== null && (
                <button
                  type="button"
                  className="rounded border border-line px-3 py-1 text-xs text-ink hover:bg-ink/5"
                  onClick={() => graph.reload(gitDir)}
                >
                  {t('graph.retry')}
                </button>
              )}
            </div>
          ) : (
            <div style={{ height: virtualizer.getTotalSize() }} className="relative">
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label={t('graph.gutter.resize')}
                title={t('graph.gutter.resize')}
                onMouseDown={startGutterDrag}
                style={{ left: gutter.width - 3 }}
                className="absolute inset-y-0 z-20 w-1.5 cursor-col-resize hover:bg-accent/40"
              />
              {virtualizer.getVirtualItems().map((item) => {
                const commit = commits[item.index]
                const row = layout.rows[item.index]
                if (commit === undefined || row === undefined) return null
                const stash = stashBySha.get(commit.sha)
                const isStash = stash !== undefined
                const isTip = commit.sha === slice.headSha
                const isSelected = selection.has(commit.sha)
                const refsForCommit = refs.get(commit.sha) ?? []
                const outgoing = slice.outgoing.includes(commit.sha)
                const incoming = slice.incoming.includes(commit.sha)
                return (
                  <div
                    key={commit.sha}
                    ref={virtualizer.measureElement}
                    data-index={item.index}
                    style={{
                      minHeight: rowHeight,
                      transform: `translateY(${String(item.start)}px)`
                    }}
                    onClick={(event) => clickRow(event, commit.sha, isStash)}
                    onContextMenu={(event) => openRowMenu(event, commit.sha, null, isStash)}
                    className={`absolute inset-x-0 flex cursor-default items-center gap-1.5 border-l-2 pr-3 text-xs ${
                      compareBase === commit.sha ? 'border-accent' : 'border-transparent'
                    } ${
                      isSelected
                        ? 'bg-accent/10'
                        : isTip
                          ? 'bg-accent/5'
                          : cursor === commit.sha
                            ? 'bg-ink/5'
                            : 'hover:bg-ink/5'
                    }`}
                  >
                    <LaneSvg
                      row={row}
                      laneCount={laneCount}
                      tip={isTip}
                      width={gutter.width}
                      spacing={gutter.spacing}
                      height={item.size}
                      curve={laneCurve}
                    />
                    <span className="flex w-4 shrink-0 items-center justify-center">
                      {outgoing && (
                        <span className="text-accent" title={t('graph.marks.outgoing')}>
                          ↑
                        </span>
                      )}
                      {incoming && (
                        <span className="text-warn" title={t('graph.marks.incoming')}>
                          ↓
                        </span>
                      )}
                    </span>
                    <span className="w-14 shrink-0 font-mono text-muted">{commit.sha.slice(0, 7)}</span>
                    <span className="flex max-w-[38%] min-w-0 shrink-0 flex-wrap items-center gap-1">
                      {detached && isTip && (
                        <span
                          className="inline-block shrink-0 rounded border border-accent bg-accent px-1 text-[10px] leading-4 font-semibold text-white"
                          title={t('graph.chips.detached')}
                        >
                          HEAD
                        </span>
                      )}
                      {stash !== undefined && (
                        <span
                          className={STASH_CHIP_CLASS}
                          title={t('graph.chips.stash', { selector: stash.selector })}
                        >
                          ⚑ {stash.selector}
                        </span>
                      )}
                      {refsForCommit.map((ref) => (
                        <span
                          key={ref.fullName}
                          className={chipClass(ref)}
                          title={
                            ref.isHead
                              ? t('graph.chips.head', { branch: ref.name })
                              : ref.fullName
                          }
                          onContextMenu={(event) => {
                            if (ref.kind !== 'branch') return
                            event.stopPropagation()
                            openRowMenu(event, commit.sha, ref.name)
                          }}
                        >
                          {ref.isHead ? `HEAD → ${ref.name}` : ref.name}
                        </span>
                      ))}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col justify-center">
                      <span className="truncate text-ink" title={commit.subject}>
                        {commit.subject}
                      </span>
                      {rowDensity === 'comfortable' && bodyLine(commit.body) !== '' && (
                        <span
                          className="truncate text-[10px] leading-3 text-muted"
                          title={commit.body}
                        >
                          {bodyLine(commit.body)}
                        </span>
                      )}
                    </span>
                    <span className="w-28 shrink-0 truncate text-right text-muted">
                      {commit.author.name}
                    </span>
                    <span className="w-20 shrink-0 text-right text-muted">
                      {relativeTime(commit.author.date, locale)}
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <footer className="flex h-7 shrink-0 items-center justify-between border-t border-line bg-panel px-3 text-xs text-muted">
          <span>{slice.loadingMore ? t('graph.loadingMore') : ''}</span>
          <span>{t('graph.loaded', { count: commits.length })}</span>
        </footer>
      </div>

      {detailSha !== null && (
        <aside className="flex w-85 shrink-0 select-text flex-col border-l border-line bg-panel">
          <header className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-2">
            <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">
              {t('graph.details.title')}
            </span>
            <button
              type="button"
              aria-label={t('graph.details.more')}
              title={t('graph.details.more')}
              className="shrink-0 rounded px-1.5 py-0.5 text-muted hover:bg-ink/5 hover:text-ink"
              onClick={openDetailsMenu}
            >
              …
            </button>
            <button
              type="button"
              aria-label={t('dialogs.close')}
              className="shrink-0 rounded p-0.5 text-muted hover:bg-ink/5 hover:text-ink"
              onClick={() => setDetailSha(null)}
            >
              <XIcon className="size-3.5" />
            </button>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
            {detailsLoading && <p className="text-xs text-muted">{t('graph.details.loading')}</p>}
            {!detailsLoading && detailsError !== null && (
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 text-xs break-words text-danger">{detailsError}</span>
                <button
                  type="button"
                  className="shrink-0 rounded border border-line px-2 py-0.5 text-xs text-ink hover:bg-ink/5"
                  onClick={() => setDetailAttempt((current) => current + 1)}
                >
                  {t('graph.retry')}
                </button>
              </div>
            )}
            {details !== null && (
              <>
                <p
                  className="w-fit font-mono text-xs text-muted"
                  title={details.sha}
                  onContextMenu={(event) => {
                    event.preventDefault()
                    setShaMenu({ x: event.clientX, y: event.clientY, sha: details.sha })
                  }}
                >
                  {details.sha.slice(0, 7)}
                </p>
                {detailStash !== undefined && (
                  <span
                    className={`${STASH_CHIP_CLASS} mt-1`}
                    title={t('graph.chips.stash', { selector: detailStash.selector })}
                  >
                    ⚑ {detailStash.selector}
                  </span>
                )}
                <p
                  className="mt-1 text-sm break-words whitespace-pre-wrap text-ink"
                  onContextMenu={(event) => {
                    event.preventDefault()
                    setMessageMenu({ x: event.clientX, y: event.clientY, message: details.message })
                  }}
                >
                  {details.message}
                </p>
                <dl className="mt-3 space-y-0.5 text-xs">
                  <dt className="text-muted">{t('graph.details.author')}</dt>
                  <dd className="break-words text-ink">
                    {details.author.name} &lt;{details.author.email}&gt;
                  </dd>
                  <dd className="text-muted">{dateFormatter.format(new Date(details.author.date))}</dd>
                  <dt className="pt-1 text-muted">{t('graph.details.committer')}</dt>
                  <dd className="break-words text-ink">
                    {details.committer.name} &lt;{details.committer.email}&gt;
                  </dd>
                  <dd className="text-muted">
                    {dateFormatter.format(new Date(details.committer.date))}
                  </dd>
                </dl>
                <h3 className="mt-3 text-xs font-semibold text-ink">
                  {t('graph.details.files', { count: details.files.length })}
                </h3>
                {details.files.length === 0 ? (
                  <p className="mt-1 text-xs text-muted">{t('graph.details.noFiles')}</p>
                ) : (
                  <ul className="mt-1 space-y-px">
                    {details.files.map((file) => (
                      <li key={`${file.origPath ?? ''}\u0000${file.path}`}>
                        <button
                          type="button"
                          title={file.path}
                          className="flex w-full items-baseline gap-2 rounded px-1 py-0.5 text-left text-xs hover:bg-ink/5"
                          onClick={() => openFileDiff(file)}
                          onContextMenu={(event) => {
                            event.preventDefault()
                            setFileMenu({ x: event.clientX, y: event.clientY, file })
                          }}
                        >
                          <span className="w-3 shrink-0 text-center font-mono text-muted">
                            {CHANGE_LETTER[file.kind]}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-ink">{file.path}</span>
                          {file.additions !== null && (
                            <span className="shrink-0 font-mono text-muted">
                              +{file.additions} −{file.deletions ?? 0}
                            </span>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
        </aside>
      )}

      {menu !== null && menuItems.length > 0 && (
        <ContextMenu x={menu.x} y={menu.y} items={menuItems} onClose={() => setMenu(null)} />
      )}

      {shaMenu !== null && shaMenuItems.length > 0 && (
        <ContextMenu x={shaMenu.x} y={shaMenu.y} items={shaMenuItems} onClose={() => setShaMenu(null)} />
      )}

      {messageMenu !== null && messageMenuItems.length > 0 && (
        <ContextMenu
          x={messageMenu.x}
          y={messageMenu.y}
          items={messageMenuItems}
          onClose={() => setMessageMenu(null)}
        />
      )}

      {fileMenu !== null && fileMenuItems.length > 0 && (
        <ContextMenu x={fileMenu.x} y={fileMenu.y} items={fileMenuItems} onClose={() => setFileMenu(null)} />
      )}

      {repoMenuAt !== null && record !== null && (
        <ContextMenu
          x={repoMenuAt.x}
          y={repoMenuAt.y}
          items={repoMenu({ key: record.path, record }, { includeGraph: false })}
          onClose={() => setRepoMenuAt(null)}
        />
      )}

      {compare !== null && (
        <CompareFilesDialog
          title={t('graph.compare.title', { from: compare.from.slice(0, 7), to: compare.to.slice(0, 7) })}
          summary={t('graph.compare.files', { count: compare.files.length })}
          files={compare.files}
          onClose={() => setCompare(null)}
          onPick={(file) => {
            openCompareFile(compare.from, compare.to, file)
            setCompare(null)
          }}
        />
      )}

      {stashDropAsk !== null && (
        <ConfirmDialog
          title={t('stash.dropTitle')}
          body={t('stash.dropBody', { message: stashDropAsk.commit.subject })}
          confirmLabel={t('stash.dropAction')}
          danger
          onConfirm={() => dropStash(stashDropAsk)}
          onClose={() => setStashDropAsk(null)}
        />
      )}
    </div>
  )
}

function LaneSvg({
  row,
  laneCount,
  tip,
  width,
  spacing,
  height,
  curve
}: {
  row: GraphRow
  laneCount: number
  tip: boolean
  width: number
  spacing: number
  height: number
  curve: GraphCurveValue
}): JSX.Element {
  const half = height / 2
  const x = (lane: number): number => lane * spacing + spacing / 2
  return (
    <svg width={width} height={height} className="shrink-0" aria-hidden="true">
      {row.edges.map((edge, index) => {
        const x1 = edge.fromLane >= 0 ? x(edge.fromLane) : x(row.lane)
        const y1 = edge.fromLane >= 0 ? 0 : half
        const x2 = edge.toLane >= 0 ? x(edge.toLane) : x(row.lane)
        const y2 = edge.toLane >= 0 ? height : half
        const stroke = laneColor(edge.colorLane)
        // A lane change bends into an S-curve; same-lane segments stay straight.
        if (curve === 'smooth' && x1 !== x2) {
          const midY = (y1 + y2) / 2
          return (
            <path
              key={index}
              d={`M ${x1} ${y1} C ${x1} ${midY} ${x2} ${midY} ${x2} ${y2}`}
              fill="none"
              stroke={stroke}
              strokeWidth={1.5}
            />
          )
        }
        return (
          <line
            key={index}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke={stroke}
            strokeWidth={1.5}
          />
        )
      })}
      <circle
        cx={x(row.lane)}
        cy={half}
        r={tip ? 4.5 : 3.5}
        fill={laneColor(row.lane)}
        stroke={laneColor(row.lane)}
        strokeWidth={0.5}
      />
    </svg>
  )
}
