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
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  filterStatusByIgnored,
  isRepoArchived,
  type DiffSource,
  type FileChange,
  type FsEntry,
  type GitRef,
  type RepoRecord,
  type RepoStatus
} from '@gitreedesk/shared'
import { api } from '../api'
import { isEditableTarget } from '../commands/keybinding'
import { repoInfoOf, useEditor, baseName } from '../contexts/editor'
import { useExternalTools } from '../contexts/external-tools'
import { useGraph } from '../contexts/graph'
import { useSearch } from '../contexts/search'
import { useSettings } from '../contexts/settings'
import { useTerminal } from '../contexts/terminal'
import { useTreeUi } from '../contexts/tree'
import { useWorkspace } from '../contexts/workspace'
import { useRepoStates } from '../use-repo-states'
import { isPathInsideRoot, workspaceStateKey } from '../lib/workspace-state'
import { notify, notifyError } from '../notify'
import { WORKTREE_SOURCE, compareSourceItems, sourceLabel } from '../lib/compare-sources'
import { rowHeightFor } from '../theme'
import {
  ancestorsWithin,
  repoAncestorDirs,
  searchCollapsibleDirs,
  searchRows,
  visibleRows,
  type ExplorerRow
} from '../tree/explorer-model'
import { recordForPath } from '../tree/repos-model'
import { CompareFilesDialog } from './CompareFilesDialog'
import { ContextMenu, type ContextMenuItem } from './ContextMenu'
import { ConfirmDialog } from './ConfirmDialog'
import { HighlightText } from './HighlightText'
import { PromptDialog } from './PromptDialog'
import { branchLabel, RepoBadges } from './RepoBadges'
import {
  ChevronRightIcon,
  CollapseAllIcon,
  ExpandAllIcon,
  FilePlusIcon,
  FolderPlusIcon,
  LinkIcon
} from './icons'
import { FileTypeIcon } from './FileTypeIcon'

const EMPTY_CHILDREN: ReadonlyMap<string, readonly FsEntry[]> = new Map()
const EMPTY_ENTRIES: readonly FsEntry[] = []
const SEARCH_DEBOUNCE_MS = 200
const SEARCH_LIMIT = 200

interface FoundEntries {
  query: string
  entries: FsEntry[]
  truncated: boolean
}

function parentOf(path: string): string | null {
  const index = path.lastIndexOf('/')
  return index <= 0 ? null : path.slice(0, index)
}

function errorText(error: unknown): { message: string; details: string } {
  const details = error instanceof Error ? error.message : String(error)
  return { message: details, details }
}

interface NewEntryState {
  dir: string
  kind: 'file' | 'dir'
}

/** The base picker of a folder row, opened once its refs are known. */
interface FolderBaseMenu {
  x: number
  y: number
  repo: RepoRecord
  /** Tree path of the row the compare was asked for. */
  path: string
  refs: readonly GitRef[]
}

/** Files changed under one folder path since the base picked from the menu. */
interface FolderCompare {
  repo: RepoRecord
  /** What the title shows: the checkout folder plus the compared path. */
  path: string
  base: DiffSource
  label: string
  files: readonly FileChange[]
}

function isWithinRoot(path: string, root: string): boolean {
  return isPathInsideRoot(path, root)
}

export function ExplorerView({
  filter,
  onClearFilter
}: {
  filter: string
  onClearFilter: () => void
}): JSX.Element {
  const { t } = useTranslation()
  const { descriptor, statuses, focusRepos, open: openWorkspace } = useWorkspace()
  const repoStates = useRepoStates()
  const archivedConfig = descriptor?.config
  const ignoredChanges = descriptor?.config.ignoredChanges
  const statusForDisplay = useCallback(
    (record: RepoRecord): RepoStatus | null => {
      // Archived repositories are not refreshed; hide any stale cached status.
      if (isRepoArchived(archivedConfig, record.relPath)) return null
      const raw = statuses.get(record.gitDir)?.status ?? null
      if (raw === null) return null
      const patterns = ignoredChanges?.[record.relPath]
      return patterns !== undefined && patterns.length > 0
        ? filterStatusByIgnored(raw, patterns)
        : raw
    },
    [statuses, ignoredChanges, archivedConfig]
  )
  const tree = useTreeUi()
  const editor = useEditor()
  const externalTools = useExternalTools()
  const terminal = useTerminal()
  const settings = useSettings()
  const graph = useGraph()
  const search = useSearch()
  const rowHeight = rowHeightFor(settings.density)
  const root = descriptor?.root ?? ''
  /** Finder-style rename key on macOS; F2 elsewhere. */
  const renameKey = api.platform === 'darwin' ? 'Enter' : 'F2'

  const [children, setChildren] = useState<ReadonlyMap<string, readonly FsEntry[]>>(EMPTY_CHILDREN)
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [cursorPath, setCursorPath] = useState<string | null>(null)
  const [compareBase, setCompareBase] = useState<string | null>(null)
  const [rootError, setRootError] = useState<string | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; row: ExplorerRow } | null>(null)
  const [folderMenu, setFolderMenu] = useState<FolderBaseMenu | null>(null)
  const [folderCompare, setFolderCompare] = useState<FolderCompare | null>(null)
  const [newEntry, setNewEntry] = useState<NewEntryState | null>(null)
  const [renaming, setRenaming] = useState<ExplorerRow | null>(null)
  const [trashing, setTrashing] = useState<ExplorerRow | null>(null)
  const [found, setFound] = useState<FoundEntries | null>(null)
  const [searchPending, setSearchPending] = useState(false)
  const [searchCollapsed, setSearchCollapsed] = useState<ReadonlySet<string>>(new Set())
  const [ignoredCheckouts, setIgnoredCheckouts] = useState<ReadonlySet<string>>(new Set())
  const ignoredProbeRef = useRef<Set<string>>(new Set())
  const explorerHydratedRef = useRef(false)

  const query = filter.trim()
  const searchActive = query.length > 0

  const childrenRef = useRef(children)
  childrenRef.current = children
  const rowsRef = useRef<readonly ExplorerRow[]>([])
  const cursorRef = useRef<string | null>(null)
  cursorRef.current = cursorPath
  const pendingScrollRef = useRef<{ path: string; focus: boolean } | null>(null)

  const collator = useMemo(() => new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }), [])

  const normalRows = useMemo(
    () => (root === '' ? [] : visibleRows(root, children, expanded, collator)),
    [root, children, expanded, collator]
  )
  const extraEntries = found !== null && found.query === query ? found.entries : EMPTY_ENTRIES
  const filteredRows = useMemo(
    () =>
      searchActive
        ? searchRows(root, children, extraEntries, searchCollapsed, query, collator)
        : [],
    [searchActive, root, children, extraEntries, searchCollapsed, query, collator]
  )
  const rows = searchActive ? filteredRows : normalRows
  rowsRef.current = rows
  const searchTruncated = searchActive && found !== null && found.query === query && found.truncated

  // Ignored checkouts leave discovery, so their record is gone. Probe the `.git`
  // marker on disk to tell an ignored repository from an ignored plain folder.
  useEffect(() => {
    ignoredProbeRef.current = new Set()
    setIgnoredCheckouts(new Set())
  }, [root, repoStates.ignoredPatterns])

  useEffect(() => {
    if (root === '') return
    for (const row of rows) {
      if (row.kind !== 'dir' || ignoredProbeRef.current.has(row.path)) continue
      const relPath = row.path.startsWith(`${root}/`) ? row.path.slice(root.length + 1) : row.path
      if (!repoStates.isIgnoredPath(relPath)) continue
      const checkoutPath = row.path
      ignoredProbeRef.current.add(checkoutPath)
      void api
        .invoke('fs:stat', { path: `${checkoutPath}/.git` })
        .then(({ exists }) => {
          if (!exists) return
          setIgnoredCheckouts((current) => {
            if (current.has(checkoutPath)) return current
            const next = new Set(current)
            next.add(checkoutPath)
            return next
          })
        })
        .catch(() => undefined)
    }
  }, [rows, root, repoStates])

  // Deep matches under folders that were never expanded are looked up on disk
  // after a short pause in typing; results carry their query so late replies for
  // an older query are never merged into the current list.
  useEffect(() => {
    setSearchCollapsed(new Set())
    if (root === '' || query === '') {
      setFound(null)
      setSearchPending(false)
      return
    }
    let cancelled = false
    setSearchPending(true)
    const timer = window.setTimeout(() => {
      void api
        .invoke('fs:searchEntries', { path: root, query, limit: SEARCH_LIMIT })
        .then((result) => {
          if (cancelled) return
          setFound({ query, entries: result.entries, truncated: result.truncated })
          setSearchPending(false)
        })
        .catch(() => {
          if (cancelled) return
          setFound({ query, entries: [], truncated: false })
          setSearchPending(false)
        })
    }, SEARCH_DEBOUNCE_MS)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [root, query])

  const recordByPath = useMemo(() => {
    const map = new Map<string, RepoRecord>()
    for (const record of descriptor?.records ?? []) map.set(record.path, record)
    return map
  }, [descriptor])

  // The repository a tree path belongs to: the deepest checkout containing it.
  const repoForPath = useCallback(
    (path: string): RepoRecord | null => recordForPath(descriptor?.records ?? [], path),
    [descriptor]
  )

  
  const absolutePathFor = useCallback(
    (path: string): string => {
      if (path.startsWith('/') || /^[A-Za-z]:\//.test(path)) return path
      return root === '' ? path : `${root}/${path}`
    },
    [root]
  )

  // Repositories owning a currently visible row warm first. A repo nested under a
  // collapsed folder stays out of this list until its folder is expanded.
  useEffect(() => {
    const gitDirs: string[] = []
    const seen = new Set<string>()
    for (const row of rows) {
      const repo = repoForPath(row.path)
      if (repo === null || repo.gitDir.length === 0 || seen.has(repo.gitDir)) continue
      seen.add(repo.gitDir)
      gitDirs.push(repo.gitDir)
    }
    focusRepos(gitDirs)
  }, [rows, repoForPath, focusRepos])

  const cursorIndex = cursorPath === null ? -1 : rows.findIndex((row) => row.path === cursorPath)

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

  const load = useCallback(
    async (dir: string, silent: boolean): Promise<void> => {
      try {
        const { entries } = await api.invoke('fs:readDir', { path: dir })
        setChildren((current) => new Map(current).set(dir, entries))
        if (dir === root) setRootError(null)
      } catch (error) {
        if (!silent) {
          const { message, details } = errorText(error)
          notifyError(message, details)
          if (dir === root) setRootError(message)
        }
      }
    },
    [root]
  )

  useEffect(() => {
    explorerHydratedRef.current = false
    setChildren(EMPTY_CHILDREN)
    setExpanded(new Set())
    setCursorPath(null)
    setCompareBase(null)
    setRootError(null)
    if (root === '') return
    let live = true
    void (async () => {
      await load(root, false)
      if (!live) return
      const saved = await api
        .invoke('ui-state:get', { key: workspaceStateKey(root, 'explorer.state') })
        .then(({ value }) => value)
        .catch((error: unknown) => {
          console.error('[explorer] loading saved expansion failed', error)
          return null
        })
      if (!live) return
      let restoredExpanded: string[] = []
      let restoredCursor: string | null = null
      if (typeof saved === 'object' && saved !== null) {
        const record = saved as { expanded?: unknown; cursorPath?: unknown }
        if (Array.isArray(record.expanded)) {
          restoredExpanded = [...new Set(record.expanded)]
            .filter(
              (dir): dir is string =>
                typeof dir === 'string' && dir !== root && isWithinRoot(dir, root)
            )
            .slice(0, 500)
          await Promise.all(restoredExpanded.map((dir) => load(dir, true)))
          if (!live) return
        }
        if (typeof record.cursorPath === 'string' && isWithinRoot(record.cursorPath, root)) {
          restoredCursor = record.cursorPath
        }
      }
      setExpanded(new Set(restoredExpanded))
      if (restoredCursor !== null) setCursorPath(restoredCursor)
      explorerHydratedRef.current = true
    })()
    return () => {
      live = false
    }
  }, [root, load])

  // Persist expanded folders and the cursor so the same tree comes back after reload.
  useEffect(() => {
    if (root === '' || !explorerHydratedRef.current) return
    void api
      .invoke('ui-state:set', {
        key: workspaceStateKey(root, 'explorer.state'),
        value: { expanded: [...expanded], cursorPath }
      })
      .catch((error: unknown) => console.error('[explorer] persisting state failed', error))
  }, [root, expanded, cursorPath])

  // Watch every expanded folder; the workspace root watch lives in TreeUiProvider.
  const watchedRef = useRef(new Set<string>())
  useEffect(() => {
    if (root === '') return
    const watched = watchedRef.current
    const desired = new Set(expanded)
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
  }, [root, expanded])

  useEffect(() => {
    const watched = watchedRef.current
    return () => {
      for (const dir of watched) void api.invoke('fs:unwatch', { path: dir }).catch(() => undefined)
      watched.clear()
    }
  }, [])

  const refresh = useCallback(
    (dirs: Iterable<string>): void => {
      const seen = new Set<string>()
      for (const dir of dirs) {
        if (seen.has(dir)) continue
        seen.add(dir)
        if (dir === root || childrenRef.current.has(dir)) void load(dir, true)
      }
    },
    [root, load]
  )

  useEffect(() => {
    if (root === '') return
    return api.on('fs:changed', (event) => {
      if (event.root !== root) return
      const dirs = new Set<string>()
      for (const path of event.paths) {
        const parent = parentOf(path)
        if (parent !== null && parent.startsWith(root)) dirs.add(parent)
      }
      refresh(dirs)
    })
  }, [root, refresh])

  useEffect(() => {
    if (root === '') return
    return api.on('workspace:reposChanged', (event) => {
      if (event.root !== root) return
      const dirs = new Set<string>()
      for (const record of [...event.added, ...event.removed, ...event.updated]) {
        for (const dir of ancestorsWithin(root, record.path)) dirs.add(dir)
        const parent = parentOf(record.path)
        if (parent !== null && parent.startsWith(root)) dirs.add(parent)
      }
      refresh(dirs)
    })
  }, [root, refresh])

  const toggleExpand = useCallback(
    (row: ExplorerRow): void => {
      if (row.kind !== 'dir') return
      // While filtering, expansion only affects the temporary search view.
      if (searchActive) {
        setSearchCollapsed((current) => {
          const next = new Set(current)
          if (next.has(row.path)) next.delete(row.path)
          else next.add(row.path)
          return next
        })
        return
      }
      if (!row.expandable) return
      if (expanded.has(row.path)) {
        setExpanded((current) => {
          const next = new Set(current)
          next.delete(row.path)
          return next
        })
        return
      }
      setExpanded((current) => new Set(current).add(row.path))
      if (!childrenRef.current.has(row.path)) void load(row.path, false)
    },
    [searchActive, expanded, load]
  )

  const collapse = useCallback(
    (path: string) => {
      if (searchActive) {
        setSearchCollapsed((current) => (current.has(path) ? current : new Set(current).add(path)))
        return
      }
      setExpanded((current) => {
        const next = new Set(current)
        next.delete(path)
        return next
      })
    },
    [searchActive]
  )

  // Folders the filter view could fold; everything here counts as expanded until folded.
  const searchCollapsible = useMemo(
    () => (searchActive ? searchCollapsibleDirs(root, children, extraEntries, query) : []),
    [searchActive, root, children, extraEntries, query]
  )
  const canCollapseAll = rows.some((row) => row.expandable && row.expanded)

  // Folders that reveal the repositories listed in the Repositories view; archived
  // and ignored checkouts are skipped.
  const repoExpansionDirs = useMemo(
    () =>
      repoAncestorDirs(
        root,
        (descriptor?.records ?? [])
          .filter((record) => !repoStates.isArchived(record) && !repoStates.isIgnored(record))
          .map((record) => record.path)
      ),
    [root, descriptor, repoStates.isArchived, repoStates.isIgnored]
  )

  /** Expands the tree down to every listed repository, stopping at the checkout folders. */
  const expandToRepos = useCallback((): void => {
    if (searchActive) onClearFilter()
    const dirs = repoExpansionDirs
    void (async () => {
      await Promise.all(
        dirs.filter((dir) => !childrenRef.current.has(dir)).map((dir) => load(dir, true))
      )
      setExpanded(new Set(dirs))
    })()
  }, [searchActive, onClearFilter, repoExpansionDirs, load])

  /** Folds every open folder at once: the real tree or the temporary filter view. */
  const collapseAll = useCallback((): void => {
    if (searchActive) {
      setSearchCollapsed(new Set(searchCollapsible))
      return
    }
    setExpanded(new Set())
  }, [searchActive, searchCollapsible])

  const openFile = useCallback(
    (path: string, preview: boolean): void => {
      editor.openFile(path, { preview })
    },
    [editor]
  )

  // Reveal requests from editor tabs or Source Control: load and expand the ancestors,
  // then scroll to the row; only explicit reveals move keyboard focus into the tree.
  const pendingReveal = tree.pendingExplorerReveal
  useEffect(() => {
    if (pendingReveal === null) return
    tree.consumeExplorerReveal()
    // A reveal targets the real tree; drop any filter that would hide the row.
    if (searchActive) onClearFilter()
    const target = pendingReveal.path
    if (root === '' || !target.startsWith(`${root}/`)) return
    void (async () => {
      const dirs = ancestorsWithin(root, target)
      for (const dir of dirs) {
        if (!childrenRef.current.has(dir)) await load(dir, true)
      }
      setExpanded((current) => new Set([...current, ...dirs]))
      setCursorPath(target)
      pendingScrollRef.current = pendingReveal
    })()
  }, [pendingReveal, root, load, tree, searchActive, onClearFilter])

  useEffect(() => {
    const request = pendingScrollRef.current
    if (request === null) return
    const index = rows.findIndex((row) => row.path === request.path)
    if (index < 0) return
    pendingScrollRef.current = null
    if (request.focus) {
      scrollRef.current?.focus()
      virtualizer.scrollToIndex(index, { align: 'center' })
    } else {
      virtualizer.scrollToIndex(index, { align: 'auto' })
    }
  }, [rows, virtualizer])

  const openInEditor = useCallback((path: string): void => {
    void api.invoke('editor:openInCode', { path }).catch((error: unknown) => {
      const { message, details } = errorText(error)
      notifyError(message, details)
    })
  }, [])

  const pickAndOpen = useCallback(async (): Promise<void> => {
    try {
      const { path } = await api.invoke('workspace:pick')
      if (path !== null) await openWorkspace(path)
    } catch (error) {
      console.error('[explorer] open folder failed', error)
    }
  }, [openWorkspace])

  const copyPath = useCallback((text: string): void => {
    void api.invoke('app:copyText', { text }).catch((error: unknown) => {
      const { message, details } = errorText(error)
      notifyError(message, details)
    })
  }, [])

  const reveal = useCallback((path: string): void => {
    void api.invoke('fs:reveal', { path }).catch((error: unknown) => {
      const { message, details } = errorText(error)
      notifyError(message, details)
    })
  }, [])

  const createEntry = useCallback(
    async (dir: string, kind: 'file' | 'dir', name: string): Promise<void> => {
      try {
        const { path } = await api.invoke('fs:create', { parent: dir, name, kind })
        if (dir !== root) setExpanded((current) => new Set(current).add(dir))
        await load(dir, false)
        setCursorPath(path)
        setNewEntry(null)
      } catch (error) {
        const { message, details } = errorText(error)
        notifyError(message, details)
      }
    },
    [root, load]
  )

  const renameEntry = useCallback(
    async (row: ExplorerRow, newName: string): Promise<void> => {
      try {
        const { path } = await api.invoke('fs:rename', { path: row.path, newName })
        const parent = parentOf(row.path)
        if (parent !== null) await load(parent, false)
        setCursorPath(path)
        setRenaming(null)
      } catch (error) {
        const { message, details } = errorText(error)
        notifyError(message, details)
      }
    },
    [load]
  )

  const duplicateEntry = useCallback(
    async (row: ExplorerRow): Promise<void> => {
      try {
        const { path } = await api.invoke('fs:duplicate', {
          path: row.path,
          suffix: t('menu.duplicateSuffix')
        })
        const parent = parentOf(row.path)
        if (parent !== null) await load(parent, false)
        setCursorPath(path)
      } catch (error) {
        const { message, details } = errorText(error)
        notifyError(message, details)
      }
    },
    [load, t]
  )

  const trashEntry = useCallback(
    async (row: ExplorerRow): Promise<void> => {
      try {
        await api.invoke('fs:trash', { path: row.path })
        const parent = parentOf(row.path)
        if (parent !== null) await load(parent, false)
        setCursorPath((current) =>
          current === row.path || (current !== null && current.startsWith(`${row.path}/`)) ? null : current
        )
        notify({ message: t('notify.movedToTrash', { name: row.name }) })
      } catch (error) {
        const { message, details } = errorText(error)
        notifyError(message, details)
      } finally {
        setTrashing(null)
      }
    },
    [load, t]
  )

  /** A second file can be compared against the row marked for comparison. */
  const canCompareWithSelection = useCallback((): boolean => {
    const row = cursorRow(rowsRef.current, cursorRef.current)
    return row !== null && row.kind !== 'dir' && compareBase !== null && compareBase !== row.path
  }, [compareBase])

  /** A folder row compares the tree against a base picked from its own refs. */
  const openFolderBaseMenu = useCallback(
    async (anchor: { x: number; y: number }, repo: RepoRecord, path: string): Promise<void> => {
      try {
        const { refs } = await api.invoke('git:refs', { gitDir: repo.gitDir })
        setFolderMenu({ ...anchor, repo, path, refs })
      } catch (error) {
        const { message, details } = errorText(error)
        notifyError(message, details)
      }
    },
    []
  )

  const openFolderFile = useCallback(
    (repo: RepoRecord, base: DiffSource, file: FileChange): void => {
      editor.openDiff(repoInfoOf(repo), {
        path: file.path,
        origPath: file.origPath,
        from: base,
        to: WORKTREE_SOURCE
      })
    },
    [editor]
  )

  const runFolderCompare = useCallback(
    async (target: FolderBaseMenu, base: DiffSource): Promise<void> => {
      const scope = target.path === target.repo.path ? '' : target.path.slice(target.repo.path.length + 1)
      const shown = scope.length > 0 ? `${baseName(target.repo.path)}/${scope}` : baseName(target.repo.path)
      const label = sourceLabel(base)
      try {
        const { files } = await api.invoke('git:diffFiles', {
          gitDir: target.repo.gitDir,
          from: base,
          to: WORKTREE_SOURCE,
          ...(scope.length > 0 ? { path: scope } : {})
        })
        setFolderMenu(null)
        const first = files[0]
        if (files.length === 0) {
          notify({ message: t('explorer.folderCompare.empty', { path: shown, base: label }) })
          return
        }
        if (files.length === 1 && first !== undefined) {
          openFolderFile(target.repo, base, first)
          return
        }
        setFolderCompare({ repo: target.repo, path: shown, base, label, files })
      } catch (error) {
        const { message, details } = errorText(error)
        notifyError(message, details)
      }
    },
    [openFolderFile, t]
  )

  // Imperative surface used by toolbar buttons, context menus, and commands.
  const actions = useMemo(
    () => ({
      hasCursor: () => cursorRef.current !== null,
      newFile: () => setNewEntry({ dir: targetDir(rowsRef.current, cursorRef.current, root), kind: 'file' }),
      newFolder: () => setNewEntry({ dir: targetDir(rowsRef.current, cursorRef.current, root), kind: 'dir' }),
      rename: () => {
        const row = cursorRow(rowsRef.current, cursorRef.current)
        if (row !== null) setRenaming(row)
      },
      remove: () => {
        const row = cursorRow(rowsRef.current, cursorRef.current)
        if (row !== null) setTrashing(row)
      },
      reveal: () => {
        const row = cursorRow(rowsRef.current, cursorRef.current)
        if (row !== null) reveal(row.path)
      },
      copyPath: () => {
        const row = cursorRow(rowsRef.current, cursorRef.current)
        if (row !== null) copyPath(absolutePathFor(row.path))
      },
      openInEditor: () => {
        const row = cursorRow(rowsRef.current, cursorRef.current)
        if (row !== null) openInEditor(row.path)
      },
      selectForCompare: () => {
        const row = cursorRow(rowsRef.current, cursorRef.current)
        if (row !== null && row.kind !== 'dir') setCompareBase(row.path)
      },
      canCompareWithSelection: () => canCompareWithSelection(),
      compareWithSelection: () => {
        const row = cursorRow(rowsRef.current, cursorRef.current)
        if (row === null || row.kind === 'dir' || compareBase === null || compareBase === row.path) return
        editor.openCompare(compareBase, row.path)
        setCompareBase(null)
      }
    }),
    [root, reveal, copyPath, openInEditor, compareBase, canCompareWithSelection, editor]
  )

  useEffect(() => {
    tree.explorerActions.current = actions
    return () => {
      if (tree.explorerActions.current === actions) tree.explorerActions.current = null
    }
  }, [tree.explorerActions, actions])

  const selectPath = useCallback(
    (path: string): void => {
      setCursorPath(path)
      tree.requestScmReveal(absolutePathFor(path))
    },
    [tree, absolutePathFor]
  )

  const focusRow = (path: string, index: number): void => {
    selectPath(path)
    scrollRef.current?.focus()
    virtualizer.scrollToIndex(index, { align: 'auto' })
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (isEditableTarget(event.target as { tagName?: string; isContentEditable?: boolean })) return
    if (rows.length === 0) return
    const current = cursorIndex
    const row = current >= 0 ? rows[current] : undefined

    switch (event.key) {
      case 'ArrowDown': {
        event.preventDefault()
        const next = current < 0 ? 0 : Math.min(current + 1, rows.length - 1)
        const target = rows[next]
        if (target !== undefined) focusRow(target.path, next)
        break
      }
      case 'ArrowUp': {
        event.preventDefault()
        const next = current < 0 ? 0 : Math.max(current - 1, 0)
        const target = rows[next]
        if (target !== undefined) focusRow(target.path, next)
        break
      }
      case 'ArrowRight': {
        event.preventDefault()
        if (row === undefined) return
        if (row.expandable && !row.expanded) {
          toggleExpand(row)
        } else {
          const child = rows[current + 1]
          if (child !== undefined && child.depth > row.depth) focusRow(child.path, current + 1)
        }
        break
      }
      case 'ArrowLeft': {
        event.preventDefault()
        if (row === undefined) return
        if (row.expandable && row.expanded) {
          collapse(row.path)
        } else {
          for (let index = current - 1; index >= 0; index -= 1) {
            const candidate = rows[index]
            if (candidate !== undefined && candidate.depth < row.depth) {
              focusRow(candidate.path, index)
              break
            }
          }
        }
        break
      }
      case 'Enter': {
        event.preventDefault()
        if (row === undefined) return
        // macOS file managers rename on Return; Windows/Linux keep Return for opening.
        if (renameKey === 'Enter') {
          setRenaming(row)
          break
        }
        if (row.kind === 'dir') {
          if (row.expandable) toggleExpand(row)
        } else openFile(row.path, false)
        break
      }
      default:
        break
    }
  }

  const menuItems = (row: ExplorerRow, anchor: { x: number; y: number }): ContextMenuItem[] => {
    const target = row.kind === 'dir' ? row.path : (parentOf(row.path) ?? root)
    const repo = repoForPath(row.path)
    const relPath = row.path.startsWith(`${root}/`) ? row.path.slice(root.length + 1) : row.path
    const ignoredPath = row.kind === 'dir' && repoStates.isIgnoredPath(relPath)
    const ignoredCheckout = ignoredPath && ignoredCheckouts.has(row.path)
    const isRepoRoot = repo !== null && repo.path === row.path
    const items: ContextMenuItem[] = []
    if (ignoredPath) {
      // The ignored folder or checkout is filtered out of discovery, so `repoForPath`
      // can only resolve an outer repository here; keep this folder's menu scoped to its state.
      items.push(
        {
          label: t(ignoredCheckout ? 'menu.ignoreRepoIgnored' : 'menu.ignoreDirIgnored'),
          disabled: true
        },
        {
          label: t(ignoredCheckout ? 'menu.unignoreRepo' : 'menu.unignoreDir'),
          onSelect: () => void repoStates.unignorePath(relPath, row.name)
        }
      )
    } else {
      if (repo !== null) {
        const archived = isRepoArchived(archivedConfig, repo.relPath)
        const repoIgnored = repoStates.isIgnored(repo)
        items.push(
          {
            label: t('menu.revealInScm'),
            onSelect: () => tree.requestScmReveal(row.path)
          },
          {
            label: t('menu.revealInRepos'),
            onSelect: () => tree.requestRepoFocus(repo.path)
          },
          {
            label: t('menu.openGraph'),
            command: 'git.openGraph',
            divider: true,
            onSelect: () => graph.openGraph(repo)
          },
          ...(archived
            ? [
                {
                  label: t('menu.unarchiveRepo'),
                  divider: true,
                  onSelect: () => void repoStates.unarchive(repo)
                }
              ]
            : [
                {
                  label: t('menu.archiveRepo'),
                  divider: true,
                  onSelect: () => void repoStates.archive(repo)
                }
              ])
        )
        // Repository state applies only when the clicked folder is the checkout root itself.
        if (isRepoRoot) {
          if (repoIgnored) {
            items.push(
              {
                label: t('menu.ignoreRepoIgnored'),
                disabled: true
              },
              {
                label: t('menu.unignoreRepo'),
                onSelect: () => void repoStates.unignore(repo)
              }
            )
          } else {
            items.push({
              label: t('menu.ignoreRepo'),
              onSelect: () => void repoStates.ignore(repo)
            })
          }
        }
      }
      // Every other folder can be ignored as a directory, whether or not it is a checkout.
      if (row.kind === 'dir' && !isRepoRoot) {
        items.push({
          label: t('menu.ignoreDir'),
          onSelect: () => void repoStates.ignorePath(relPath, row.name)
        })
      }
    }
    items.push(
      {
        label: t('menu.newFile'),
        command: 'explorer.newFile',
        divider: items.length > 0,
        disabled: row.kind !== 'dir',
        onSelect: () => setNewEntry({ dir: target, kind: 'file' })
      },
      {
        label: t('menu.newFolder'),
        command: 'explorer.newFolder',
        disabled: row.kind !== 'dir',
        onSelect: () => setNewEntry({ dir: target, kind: 'dir' })
      },
      ...(row.kind === 'dir'
        ? [
            {
              label: t('menu.searchInFolder'),
              onSelect: () => search.searchInFolder(row.path === root ? '' : relPath)
            }
          ]
        : []),
      { label: t('menu.reveal'), command: 'explorer.reveal', divider: true, onSelect: () => reveal(row.path) },
      { label: t('menu.openInEditor'), command: 'explorer.openInEditor', onSelect: () => openInEditor(row.path) },
      {
        label: t('menu.openWith'),
        onSelect: () =>
          externalTools.openWith({
            path: row.path,
            kind: row.kind === 'dir' ? 'dir' : 'file'
          })
      },
      { label: t('menu.openTerminal'), onSelect: () => terminal.open(target) },
      ...(row.kind === 'dir'
        ? repo === null
          ? []
          : [
              {
                label: t('menu.compareFolder'),
                divider: true,
                onSelect: () => void openFolderBaseMenu(anchor, repo, row.path)
              }
            ]
        : [
            {
              label: t('menu.selectForCompare'),
              command: 'explorer.selectForCompare',
              divider: true,
              disabled: compareBase === row.path,
              onSelect: () => setCompareBase(row.path)
            },
            ...(compareBase === null || compareBase === row.path
              ? []
              : [
                  {
                    label: t('menu.compareWithSelected'),
                    command: 'explorer.compareWithSelected',
                    onSelect: () => {
                      editor.openCompare(compareBase, row.path)
                      setCompareBase(null)
                    }
                  }
                ])
          ]),
      {
        label: t('menu.copyPath'),
        command: 'explorer.copyPath',
        divider: true,
        onSelect: () => copyPath(absolutePathFor(row.path))
      },
      { label: t('menu.copyRelativePath'), onSelect: () => copyPath(row.path) },
      {
        label: row.kind === 'dir' ? t('menu.copyFolderName') : t('menu.copyFileName'),
        onSelect: () => copyPath(row.name)
      },
      { label: t('menu.rename'), divider: true, shortcut: renameKey, onSelect: () => setRenaming(row) },
      { label: t('menu.duplicate'), onSelect: () => void duplicateEntry(row) },
      { label: t('menu.delete'), command: 'explorer.delete', onSelect: () => setTrashing(row) }
    )
    return items
  }

  const empty = rows.length === 0
  const cursorVisible = cursorIndex >= 0

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ExplorerToolbar
        onNewFile={() => actions.newFile()}
        onNewFolder={() => actions.newFolder()}
        canExpandToRepos={repoExpansionDirs.length > 0}
        onExpandToRepos={expandToRepos}
        canCollapseAll={canCollapseAll}
        onCollapseAll={collapseAll}
      />
      {searchActive && (searchPending || searchTruncated) && (
        <div className="flex h-6 shrink-0 items-center gap-2 border-b border-line px-3 text-xs text-muted">
          <span className="truncate">
            {searchPending
              ? t('explorer.searching')
              : t('explorer.searchTruncated', { count: SEARCH_LIMIT })}
          </span>
        </div>
      )}
      <div
        ref={scrollRef}
        tabIndex={0}
        role="tree"
        aria-label={t('view.explorer')}
        className="min-h-0 flex-1 overflow-auto outline-none"
        onKeyDown={onKeyDown}
        onContextMenu={(event) => {
          if (event.target === scrollRef.current) {
            event.preventDefault()
            setMenu(null)
          }
        }}
      >
        {empty && searchActive && !searchPending && (
          <div className="px-3 py-4">
            <p className="text-sm text-muted">{t('explorer.noMatches', { query })}</p>
          </div>
        )}
        {empty && !searchActive && rootError !== null && (
          <div className="px-3 py-4">
            <p className="text-sm text-ink">{t('explorer.loadFailed')}</p>
            <button
              type="button"
              className="mt-2 rounded border border-line px-2 py-1 text-xs text-ink hover:bg-ink/5"
              onClick={() => void load(root, false)}
            >
              {t('explorer.retry')}
            </button>
          </div>
        )}
        {empty && !searchActive && rootError === null && (
          <div className="px-3 py-4">
            <p className="text-sm text-muted">{t('explorer.empty')}</p>
            <button
              type="button"
              className="mt-2 rounded border border-line px-2 py-1 text-xs text-ink hover:bg-ink/5"
              onClick={() => void pickAndOpen()}
            >
              {t('explorer.openFolder')}
            </button>
          </div>
        )}
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
          {virtualizer.getVirtualItems().map((item) => {
            const row = rows[item.index]
            if (row === undefined) return null
            const record = recordByPath.get(row.path)
            const status = record === undefined ? null : statusForDisplay(record)
            const relPath = row.path.startsWith(`${root}/`) ? row.path.slice(root.length + 1) : row.path
            const ignoredPath = row.kind === 'dir' && repoStates.isIgnoredPath(relPath)
            const ignoredCheckout = ignoredPath && ignoredCheckouts.has(row.path)
            const isCursor = item.index === cursorIndex
            const isCompareBase = compareBase === row.path
            return (
              <div
                key={row.path}
                role="treeitem"
                aria-level={row.depth + 1}
                aria-expanded={row.expandable ? row.expanded : undefined}
                className={`flex cursor-default items-center gap-1.5 pr-2 text-sm ${
                  isCompareBase ? 'bg-accent/20' : isCursor && cursorVisible ? 'bg-accent/10' : 'hover:bg-ink/5'
                }`}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  height: rowHeight,
                  transform: `translateY(${item.start}px)`,
                  paddingLeft: 6 + row.depth * 14
                }}
                onClick={() => {
                  selectPath(row.path)
                  if (row.kind !== 'dir') openFile(row.path, true)
                }}
                onDoubleClick={() => (row.kind === 'dir' ? toggleExpand(row) : openFile(row.path, false))}
                onContextMenu={(event: MouseEvent<HTMLDivElement>) => {
                  event.preventDefault()
                  selectPath(row.path)
                  setMenu({ x: event.clientX, y: event.clientY, row })
                }}
              >
                <button
                  type="button"
                  tabIndex={-1}
                  title={t('scm.toggleDir')}
                  aria-label={t('scm.toggleDir')}
                  aria-hidden={!row.expandable}
                  className={`shrink-0 rounded p-0.5 text-muted ${
                    row.expandable ? 'hover:bg-ink/10 hover:text-ink' : 'invisible'
                  }`}
                  onClick={(event) => {
                    event.stopPropagation()
                    toggleExpand(row)
                  }}
                >
                  <ChevronRightIcon className={`size-3.5 ${row.expanded ? 'rotate-90' : ''}`} />
                </button>
                <RowIcon row={row} isRepo={record !== undefined || ignoredCheckout} dimmed={ignoredCheckout} />
                <span
                  className={`max-w-[50%] min-w-0 shrink-0 truncate ${
                    record !== undefined || ignoredCheckout ? 'font-medium' : ''
                  } ${ignoredPath ? 'text-muted' : 'text-ink'}`}
                >
                  {searchActive ? <HighlightText text={row.name} query={query} /> : row.name}
                </span>
                {record !== undefined && (
                  <>
                    <span className="min-w-0 truncate font-mono text-xs text-muted">
                      {branchLabel(record, status)}
                    </span>
                    <span className="min-w-0 flex-1" />
                    <RepoBadges record={record} status={status} options={tree.viewOptions} />
                  </>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {menu !== null && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={menuItems(menu.row, { x: menu.x, y: menu.y })}
          onClose={() => setMenu(null)}
        />
      )}

      {folderMenu !== null && (
        <ContextMenu
          x={folderMenu.x}
          y={folderMenu.y}
          items={compareSourceItems({
            refs: folderMenu.refs,
            isCurrent: () => false,
            onPick: (source) => void runFolderCompare(folderMenu, source)
          })}
          onClose={() => setFolderMenu(null)}
        />
      )}

      {folderCompare !== null && (
        <CompareFilesDialog
          title={t('explorer.folderCompare.title', { path: folderCompare.path, base: folderCompare.label })}
          summary={t('explorer.folderCompare.files', { count: folderCompare.files.length })}
          files={folderCompare.files}
          onClose={() => setFolderCompare(null)}
          onPick={(file) => {
            openFolderFile(folderCompare.repo, folderCompare.base, file)
            setFolderCompare(null)
          }}
        />
      )}

      {newEntry !== null && (
        <PromptDialog
          title={newEntry.kind === 'file' ? t('menu.newFile') : t('menu.newFolder')}
          label={t('dialogs.nameLabel')}
          submitLabel={t('dialogs.create')}
          validate={(value) => validateName(value, t)}
          onSubmit={(name) => void createEntry(newEntry.dir, newEntry.kind, name.trim())}
          onClose={() => setNewEntry(null)}
        />
      )}

      {renaming !== null && (
        <PromptDialog
          title={t('menu.rename')}
          label={t('dialogs.nameLabel')}
          initialValue={renaming.name}
          submitLabel={t('dialogs.rename')}
          validate={(value) => validateName(value, t)}
          onSubmit={(name) => void renameEntry(renaming, name.trim())}
          onClose={() => setRenaming(null)}
        />
      )}

      {trashing !== null && (
        <ConfirmDialog
          title={t('dialogs.trashTitle')}
          body={t('dialogs.trashBody', { name: trashing.name })}
          confirmLabel={t('menu.delete')}
          danger
          onConfirm={() => void trashEntry(trashing)}
          onClose={() => setTrashing(null)}
        />
      )}
    </div>
  )
}

function ExplorerToolbar({
  onNewFile,
  onNewFolder,
  canExpandToRepos,
  onExpandToRepos,
  canCollapseAll,
  onCollapseAll
}: {
  onNewFile: () => void
  onNewFolder: () => void
  canExpandToRepos: boolean
  onExpandToRepos: () => void
  canCollapseAll: boolean
  onCollapseAll: () => void
}): JSX.Element {
  const { t } = useTranslation()
  return (
    <div className="flex h-8 shrink-0 items-center gap-1 border-b border-line px-2">
      <button
        type="button"
        title={t('menu.newFile')}
        aria-label={t('menu.newFile')}
        className="rounded p-1 text-muted hover:bg-ink/5 hover:text-ink"
        onClick={onNewFile}
      >
        <FilePlusIcon className="size-4" />
      </button>
      <button
        type="button"
        title={t('menu.newFolder')}
        aria-label={t('menu.newFolder')}
        className="rounded p-1 text-muted hover:bg-ink/5 hover:text-ink"
        onClick={onNewFolder}
      >
        <FolderPlusIcon className="size-4" />
      </button>
      {canExpandToRepos && (
        <button
          type="button"
          title={t('explorer.expandToRepos')}
          aria-label={t('explorer.expandToRepos')}
          className="ml-auto rounded p-1 text-muted hover:bg-ink/5 hover:text-ink"
          onClick={onExpandToRepos}
        >
          <ExpandAllIcon className="size-4" />
        </button>
      )}
      {canCollapseAll && (
        <button
          type="button"
          title={t('explorer.collapseAll')}
          aria-label={t('explorer.collapseAll')}
          className={`${canExpandToRepos ? '' : 'ml-auto '}rounded p-1 text-muted hover:bg-ink/5 hover:text-ink`}
          onClick={onCollapseAll}
        >
          <CollapseAllIcon className="size-4" />
        </button>
      )}
    </div>
  )
}

function RowIcon({
  row,
  isRepo,
  dimmed
}: {
  row: ExplorerRow
  isRepo: boolean
  dimmed: boolean
}): JSX.Element {
  if (row.kind === 'symlink') return <LinkIcon className="size-4 shrink-0 text-muted" />
  return (
    <FileTypeIcon
      name={row.name}
      isDir={row.kind === 'dir'}
      isRepo={isRepo}
      dimmed={dimmed}
      expanded={row.expanded}
      className="size-4"
    />
  )
}

function cursorRow(rows: readonly ExplorerRow[], cursor: string | null): ExplorerRow | null {
  if (cursor === null) return null
  return rows.find((row) => row.path === cursor) ?? null
}

/** Directory that new entries go into: the cursor's folder, or its parent for files. */
function targetDir(rows: readonly ExplorerRow[], cursor: string | null, root: string): string {
  const row = cursorRow(rows, cursor)
  if (row === null) return root
  return row.kind === 'dir' ? row.path : (parentOf(row.path) ?? root)
}

function validateName(value: string, t: (key: string) => string): string | null {
  const name = value.trim()
  if (name.length === 0) return t('explorer.errors.invalidName')
  if (name === '.' || name === '..' || /[/\\\u0000-\u001f]/.test(name)) return t('explorer.errors.invalidName')
  return null
}
