import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type ReactNode
} from 'react'
import type { WorkspaceSearchResponse } from '@gitreedesk/shared'
import { api } from '../api'
import { workspaceStateKey } from '../lib/workspace-state'
import { useShellLayout } from './layout'
import { useWorkspace } from './workspace'

export const SEARCH_DEBOUNCE_MS = 250

export interface SearchOptions {
  query: string
  caseSensitive: boolean
  regex: boolean
  /** Comma-separated folder/file paths or globs limiting the search. */
  include: string
  /** Comma-separated folder/file paths or globs skipped by the search. */
  exclude: string
}

export const DEFAULT_SEARCH_OPTIONS: SearchOptions = {
  query: '',
  caseSensitive: false,
  regex: false,
  include: '',
  exclude: ''
}

export type SearchStatus = 'idle' | 'searching' | 'done' | 'error'

function sanitizeSearchOptions(stored: unknown): SearchOptions | null {
  if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) return null
  const source = stored as Record<string, unknown>
  return {
    query: typeof source['query'] === 'string' ? source['query'].slice(0, 500) : '',
    caseSensitive: source['caseSensitive'] === true,
    regex: source['regex'] === true,
    include: typeof source['include'] === 'string' ? source['include'].slice(0, 500) : '',
    exclude: typeof source['exclude'] === 'string' ? source['exclude'].slice(0, 500) : ''
  }
}

export function splitSearchPatterns(raw: string): string[] {
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
}

interface SearchContextValue extends SearchOptions {
  setQuery: (value: string) => void
  setCaseSensitive: (value: boolean) => void
  setRegex: (value: boolean) => void
  setInclude: (value: string) => void
  setExclude: (value: string) => void
  results: WorkspaceSearchResponse | null
  status: SearchStatus
  error: string | null
  /** Candidate files examined by the running search (for live progress). */
  scannedFiles: number
  /** Reruns the current search without changing the query. */
  refresh: () => void
  collapsedFiles: ReadonlySet<string>
  toggleFileCollapsed: (path: string) => void
  collapseAll: () => void
  expandAll: () => void
  focusTicket: number
  /** Opens the panel and focuses the query box. */
  requestFocus: () => void
  /** Opens the panel with the include filter scoped to a workspace-relative folder. */
  searchInFolder: (relPath: string) => void
}

const SearchContext = createContext<SearchContextValue | null>(null)

export function SearchProvider({ children }: { children: ReactNode }): JSX.Element {
  const workspace = useWorkspace()
  const layout = useShellLayout()
  const root = workspace.descriptor?.root ?? ''
  const searchOpen = layout.layout.left.some(
    (column) => column.id === 'search' && !column.collapsed
  )
  const [options, setOptions] = useState<SearchOptions>(DEFAULT_SEARCH_OPTIONS)
  const [hydratedRoot, setHydratedRoot] = useState<string | null>(null)
  const [results, setResults] = useState<WorkspaceSearchResponse | null>(null)
  const [status, setStatus] = useState<SearchStatus>('idle')
  const [error, setError] = useState<string | null>(null)
  const [scannedFiles, setScannedFiles] = useState(0)
  const [refreshNonce, setRefreshNonce] = useState(0)
  const [collapsedFiles, setCollapsedFiles] = useState<ReadonlySet<string>>(() => new Set())
  const [focusTicket, setFocusTicket] = useState(0)
  const requestId = useRef(0)
  const activeSearchIdRef = useRef<string | null>(null)
  const optionsRef = useRef(options)
  optionsRef.current = options
  const rootRef = useRef(root)
  rootRef.current = root
  const hydratedRootRef = useRef<string | null>(hydratedRoot)
  hydratedRootRef.current = hydratedRoot
  const resultsRef = useRef(results)
  resultsRef.current = results

  // Incremental result batches arrive while the scan is still running.
  useEffect(() => {
    return api.on('workspace:searchProgress', (progress) => {
      if (progress.searchId !== activeSearchIdRef.current) return
      if (progress.root !== rootRef.current) return
      setScannedFiles(progress.scannedFiles)
      setResults((current) => {
        const base = current?.files ?? []
        const seen = new Set(base.map((file) => file.path))
        const merged = [...base]
        let added = false
        for (const file of progress.files) {
          if (seen.has(file.path)) continue
          seen.add(file.path)
          merged.push(file)
          added = true
        }
        if (added) merged.sort((a, b) => a.path.localeCompare(b.path))
        if (
          current !== null &&
          !added &&
          current.totalMatches === progress.totalMatches &&
          current.truncated === progress.truncated
        ) {
          return current
        }
        return {
          files: added ? merged : base,
          totalMatches: progress.totalMatches,
          truncated: progress.truncated
        }
      })
    })
  }, [])

  // Restore search options per workspace; switching starts from a clean panel.
  useEffect(() => {
    requestId.current += 1
    activeSearchIdRef.current = null
    setOptions(DEFAULT_SEARCH_OPTIONS)
    setResults(null)
    setStatus('idle')
    setError(null)
    setScannedFiles(0)
    setCollapsedFiles(new Set())
    setHydratedRoot(null)
    if (root === '') return
    let live = true
    void api
      .invoke('ui-state:get', { key: workspaceStateKey(root, 'search.options') })
      .then(
        ({ value }) => {
          if (!live) return
          const restored = sanitizeSearchOptions(value)
          if (restored !== null) setOptions(restored)
          setHydratedRoot(root)
        },
        (loadError: unknown) => {
          if (!live) return
          console.error('[search] loading saved options failed', loadError)
          setHydratedRoot(root)
        }
      )
    return () => {
      live = false
    }
  }, [root])

  const patchOptions = useCallback((change: Partial<SearchOptions>): void => {
    const next = { ...optionsRef.current, ...change }
    optionsRef.current = next
    setOptions(next)
    const currentRoot = rootRef.current
    if (currentRoot === '' || hydratedRootRef.current !== currentRoot) return
    void api
      .invoke('ui-state:set', {
        key: workspaceStateKey(currentRoot, 'search.options'),
        value: next
      })
      .catch((saveError: unknown) => console.error('[search] persisting options failed', saveError))
  }, [])

  const setQuery = useCallback((value: string) => patchOptions({ query: value }), [patchOptions])
  const setCaseSensitive = useCallback(
    (value: boolean) => patchOptions({ caseSensitive: value }),
    [patchOptions]
  )
  const setRegex = useCallback((value: boolean) => patchOptions({ regex: value }), [patchOptions])
  const setInclude = useCallback((value: string) => patchOptions({ include: value }), [patchOptions])
  const setExclude = useCallback((value: string) => patchOptions({ exclude: value }), [patchOptions])

  // Debounced streaming search: each change invalidates the previous run immediately
  // (and cancels the main-process scan), then starts a fresh debounced search.
  useEffect(() => {
    requestId.current += 1
    activeSearchIdRef.current = null
    setScannedFiles(0)
    const cancelInFlight = (): void => {
      // An empty query only bumps the service token, aborting any scan in progress.
      void api.invoke('workspace:search', { query: '' }).catch(() => undefined)
    }
    if (root === '' || hydratedRoot !== root) {
      setResults(null)
      setStatus('idle')
      setError(null)
      return
    }
    if (!searchOpen) {
      setStatus('idle')
      cancelInFlight()
      return
    }
    const query = options.query
    if (query.trim().length === 0) {
      setResults(null)
      setStatus('idle')
      setError(null)
      setCollapsedFiles(new Set())
      cancelInFlight()
      return
    }
    const id = requestId.current
    const searchId = `search-${id}-${Date.now()}`
    activeSearchIdRef.current = searchId
    setResults(null)
    setStatus('searching')
    setError(null)
    setCollapsedFiles(new Set())
    cancelInFlight()
    const timer = window.setTimeout(() => {
      if (requestId.current !== id) return
      void api
        .invoke('workspace:search', {
          searchId,
          query,
          caseSensitive: options.caseSensitive,
          regex: options.regex,
          include: splitSearchPatterns(options.include),
          exclude: splitSearchPatterns(options.exclude)
        })
        .then(
          (response) => {
            if (requestId.current !== id) return
            if (activeSearchIdRef.current === searchId) activeSearchIdRef.current = null
            setResults(response)
            setScannedFiles(0)
            setStatus('done')
            setCollapsedFiles(new Set())
          },
          (searchError: unknown) => {
            if (requestId.current !== id) return
            if (activeSearchIdRef.current === searchId) activeSearchIdRef.current = null
            console.error('[search] workspace search failed', searchError)
            setError(searchError instanceof Error ? searchError.message : String(searchError))
            setStatus('error')
          }
        )
    }, SEARCH_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [
    root,
    hydratedRoot,
    searchOpen,
    options.query,
    options.caseSensitive,
    options.regex,
    options.include,
    options.exclude,
    refreshNonce
  ])

  const refresh = useCallback(() => setRefreshNonce((current) => current + 1), [])

  const toggleFileCollapsed = useCallback((path: string) => {
    setCollapsedFiles((current) => {
      const next = new Set(current)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }, [])

  const collapseAll = useCallback(() => {
    const current = resultsRef.current
    if (current === null) return
    setCollapsedFiles(new Set(current.files.map((file) => file.path)))
  }, [])

  const expandAll = useCallback(() => setCollapsedFiles(new Set()), [])

  const requestFocus = useCallback(() => setFocusTicket((current) => current + 1), [])

  const searchInFolder = useCallback(
    (relPath: string) => {
      layout.setPanelCollapsed('search', false)
      patchOptions({ include: relPath })
      setFocusTicket((current) => current + 1)
    },
    [layout, patchOptions]
  )

  const value = useMemo<SearchContextValue>(
    () => ({
      ...options,
      setQuery,
      setCaseSensitive,
      setRegex,
      setInclude,
      setExclude,
      results,
      status,
      error,
      scannedFiles,
      refresh,
      collapsedFiles,
      toggleFileCollapsed,
      collapseAll,
      expandAll,
      focusTicket,
      requestFocus,
      searchInFolder
    }),
    [
      options,
      setQuery,
      setCaseSensitive,
      setRegex,
      setInclude,
      setExclude,
      results,
      status,
      error,
      scannedFiles,
      refresh,
      collapsedFiles,
      toggleFileCollapsed,
      collapseAll,
      expandAll,
      focusTicket,
      requestFocus,
      searchInFolder
    ]
  )

  return <SearchContext.Provider value={value}>{children}</SearchContext.Provider>
}

export function useSearch(): SearchContextValue {
  const value = useContext(SearchContext)
  if (value === null) throw new Error('useSearch requires a SearchProvider')
  return value
}