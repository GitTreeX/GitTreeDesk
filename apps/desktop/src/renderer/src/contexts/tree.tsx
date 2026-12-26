import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type MutableRefObject,
  type ReactNode
} from 'react'
import type { RepoRecord } from '@gitreedesk/shared'
import { api } from '../api'
import type { RepoFilters } from '../tree/repos-model'
import { DEFAULT_SCM_GROUPS, type ScmGroupVisibility } from '../tree/scm-model'
import { DEFAULT_SCM_LAYOUT, type ScmLayout } from '../tree/scm-tree'
import { useUiState } from '../use-ui-state'
import { useShellLayout } from './layout'
import { useWorkspace } from './workspace'

export type TreeViewKind = 'explorer' | 'repos'

export interface ExplorerRevealRequest {
  path: string
  /** Move keyboard focus into the Explorer tree once revealed. */
  focus: boolean
}

export interface ViewOptions {
  kindBadges: boolean
  dirty: boolean
  sync: boolean
  operation: boolean
  stash: boolean
  detached: boolean
  showExternalWorktrees: boolean
}

export const DEFAULT_VIEW_OPTIONS: ViewOptions = {
  kindBadges: true,
  dirty: true,
  sync: true,
  operation: true,
  stash: true,
  detached: true,
  showExternalWorktrees: false
}

export const DEFAULT_TREE_FILTERS: RepoFilters = {
  dirty: false,
  aheadBehind: false,
  worktrees: false,
  scope: 'all'
}

/** Imperative surface the Explorer advertises while it is the visible view. */
export interface ExplorerActions {
  hasCursor: () => boolean
  newFile: () => void
  newFolder: () => void
  rename: () => void
  remove: () => void
  reveal: () => void
  copyPath: () => void
  openInEditor: () => void
  /** Marks the cursor's file as the left side of a two-file comparison. */
  selectForCompare: () => void
  canCompareWithSelection: () => boolean
  compareWithSelection: () => void
}

/** Imperative surface the Source Control view advertises for commands. */
export interface ScmActions {
  hasSelection: () => boolean
  canStage: () => boolean
  canUnstage: () => boolean
  canDiscard: () => boolean
  stageSelected: () => void
  unstageSelected: () => void
  discardSelected: () => void
}

/** Imperative surface a focused commit box advertises for commands. */
export interface CommitActions {
  canCommit: () => boolean
  commit: () => void
}

/** Imperative surface the Repos view advertises while it is the visible view. */
export interface ReposActions {
  /** Selected repositories; empty when nothing is selected. */
  selectedRecords: () => readonly RepoRecord[]
}

/** Active tab of the Source Control panel. */
export type ScmTab = 'changes' | 'ignored'

interface TreeUiContextValue {
  view: TreeViewKind
  setView: (next: TreeViewKind) => void
  scmTab: ScmTab
  setScmTab: (next: ScmTab) => void
  viewOptions: ViewOptions
  setViewOptions: (next: ViewOptions) => void
  filters: RepoFilters
  setFilters: (next: RepoFilters) => void
  /** Checkout keys excluded from the Source Control view; empty means all included. */
  scmDeselected: readonly string[]
  setScmDeselected: (keys: readonly string[]) => void
  isScmSelected: (key: string) => boolean
  setScmSelected: (key: string, selected: boolean) => void
  /** Visible change groups of the Source Control view. */
  scmGroups: ScmGroupVisibility
  setScmGroups: (next: ScmGroupVisibility) => void
  /** Restrict the Source Control view to repositories checked in the Repos view. */
  scmOnlySelected: boolean
  setScmOnlySelected: (next: boolean) => void
  /** File layout inside each change group of the Source Control view. */
  scmLayout: ScmLayout
  setScmLayout: (next: ScmLayout) => void
  /** Collapsed repository sections selectable rows and group headers of the Source Control view. */
  scmCollapsed: readonly string[]
  setScmCollapsed: (keys: readonly string[]) => void
  quickPickOpen: boolean
  openQuickPick: () => void
  closeQuickPick: () => void
  /** Repo key the Repos view should reveal; set by quick-open navigation. */
  pendingRepoFocus: string | null
  requestRepoFocus: (key: string) => void
  consumeRepoFocus: () => void
  /** Absolute path the Explorer should reveal; set from editor tabs or Source Control. */
  pendingExplorerReveal: ExplorerRevealRequest | null
  requestExplorerReveal: (path: string) => void
  requestExplorerSelection: (path: string) => void
  consumeExplorerReveal: () => void
  /** Absolute path the Source Control view should reveal or select; set from the left views. */
  pendingScmReveal: ScmRevealRequest | null
  requestScmReveal: (path: string) => void
  consumeScmReveal: () => void
  /** Bumped to move keyboard focus into the Source Control list. */
  scmFocusTicket: number
  requestScmFocus: () => void
  explorerActions: MutableRefObject<ExplorerActions | null>
  scmActions: MutableRefObject<ScmActions | null>
  reposActions: MutableRefObject<ReposActions | null>
  /** Set while a commit box has focus, so the commit command reaches it. */
  commitActions: MutableRefObject<CommitActions | null>
}

/** A left-view selection requesting the Source Control view to reveal its target. */
export interface ScmRevealRequest {
  path: string
  /** Bumped per request so revealing the same path again still scrolls. */
  ticket: number
}

const TreeUiContext = createContext<TreeUiContextValue | null>(null)

const VIEW_KEY = 'tree.view'
const VIEW_OPTIONS_KEY = 'tree.viewOptions'
const FILTERS_KEY = 'tree.filters'
const SCM_KEY = 'tree.scmDeselected'
const SCM_GROUPS_KEY = 'scm.groups'
const SCM_ONLY_SELECTED_KEY = 'scm.onlySelected'
const SCM_COLLAPSED_KEY = 'scm.collapsed'
const SCM_LAYOUT_KEY = 'scm.layout'

function sanitizeView(stored: unknown): TreeViewKind | null {
  return stored === 'explorer' || stored === 'repos' ? stored : null
}

function sanitizeViewOptions(stored: unknown): ViewOptions | null {
  return mergeBooleans(stored, DEFAULT_VIEW_OPTIONS)
}

function sanitizeFilters(stored: unknown): RepoFilters | null {
  const booleans = mergeBooleans(stored, {
    dirty: DEFAULT_TREE_FILTERS.dirty,
    aheadBehind: DEFAULT_TREE_FILTERS.aheadBehind,
    worktrees: DEFAULT_TREE_FILTERS.worktrees
  })
  if (booleans === null) return null
  const scope = (stored as { scope?: unknown }).scope
  return {
    ...booleans,
    scope: scope === 'active' || scope === 'disabled' ? scope : 'all'
  }
}

function sanitizeScmGroups(stored: unknown): ScmGroupVisibility | null {
  return mergeBooleans(stored, DEFAULT_SCM_GROUPS)
}

function mergeBooleans<T extends { [K in keyof T]: boolean }>(stored: unknown, defaults: T): T | null {
  if (typeof stored !== 'object' || stored === null) return null
  const source = stored as Record<string, unknown>
  const next: T = { ...defaults }
  const writable = next as Record<string, boolean>
  for (const key of Object.keys(defaults)) {
    const value = source[key]
    if (typeof value === 'boolean') writable[key] = value
  }
  return next
}

function sanitizeKeys(stored: unknown): string[] | null {
  if (!Array.isArray(stored)) return null
  return stored.filter((item): item is string => typeof item === 'string')
}

function sanitizeBoolean(stored: unknown): boolean | null {
  return typeof stored === 'boolean' ? stored : null
}

function sanitizeScmLayout(stored: unknown): ScmLayout | null {
  return stored === 'list' || stored === 'tree' ? stored : null
}

export function TreeUiProvider({ children }: { children: ReactNode }): JSX.Element {
  const layout = useShellLayout()
  const workspace = useWorkspace()
  const root = workspace.descriptor?.root ?? null
  const [view, setView] = useUiState<TreeViewKind>(VIEW_KEY, 'explorer', sanitizeView)
  const [scmTab, setScmTab] = useState<ScmTab>('changes')
  const [viewOptions, setViewOptions] = useUiState<ViewOptions>(
    VIEW_OPTIONS_KEY,
    DEFAULT_VIEW_OPTIONS,
    sanitizeViewOptions
  )
  const [filters, setFilters] = useUiState<RepoFilters>(FILTERS_KEY, DEFAULT_TREE_FILTERS, sanitizeFilters)
  const [scmDeselected, setScmDeselectedState] = useUiState<string[]>(SCM_KEY, [], sanitizeKeys)
  const [scmGroups, setScmGroups] = useUiState<ScmGroupVisibility>(
    SCM_GROUPS_KEY,
    DEFAULT_SCM_GROUPS,
    sanitizeScmGroups
  )
  const [scmOnlySelected, setScmOnlySelected] = useUiState<boolean>(
    SCM_ONLY_SELECTED_KEY,
    true,
    sanitizeBoolean
  )
  const [scmLayout, setScmLayout] = useUiState<ScmLayout>(
    SCM_LAYOUT_KEY,
    DEFAULT_SCM_LAYOUT,
    sanitizeScmLayout
  )
  const [scmCollapsed, setScmCollapsedState] = useUiState<string[]>(SCM_COLLAPSED_KEY, [], sanitizeKeys)
  const [quickPickOpen, setQuickPickOpen] = useState(false)
  const [pendingRepoFocus, setPendingRepoFocus] = useState<string | null>(null)
  const [pendingExplorerReveal, setPendingExplorerReveal] = useState<ExplorerRevealRequest | null>(null)
  const [pendingScmReveal, setPendingScmReveal] = useState<ScmRevealRequest | null>(null)
  const [scmFocusTicket, setScmFocusTicket] = useState(0)
  const explorerActions = useRef<ExplorerActions | null>(null)
  const scmActions = useRef<ScmActions | null>(null)
  const reposActions = useRef<ReposActions | null>(null)
  const commitActions = useRef<CommitActions | null>(null)

  // The workspace root stays watched for as long as it is open: both dock columns
  // cover working-tree changes from it, even when one of them is collapsed.
  useEffect(() => {
    if (root === null) return
    void api.invoke('fs:watch', { path: root }).catch(() => undefined)
    return () => {
      void api.invoke('fs:unwatch', { path: root }).catch(() => undefined)
    }
  }, [root])

  const isScmSelected = useCallback(
    (key: string) => !scmDeselected.includes(key),
    [scmDeselected]
  )

  const setScmDeselected = useCallback(
    (keys: readonly string[]) => setScmDeselectedState([...keys]),
    [setScmDeselectedState]
  )

  const setScmSelected = useCallback(
    (key: string, selected: boolean) => {
      const present = !scmDeselected.includes(key)
      if (present === selected) return
      setScmDeselectedState(
        selected ? scmDeselected.filter((item) => item !== key) : [...scmDeselected, key]
      )
    },
    [scmDeselected, setScmDeselectedState]
  )

  const openQuickPick = useCallback(() => setQuickPickOpen(true), [])
  const closeQuickPick = useCallback(() => setQuickPickOpen(false), [])

  const setScmCollapsed = useCallback(
    (keys: readonly string[]) => setScmCollapsedState([...keys]),
    [setScmCollapsedState]
  )

  const requestScmFocus = useCallback(() => setScmFocusTicket((current) => current + 1), [])

  const requestRepoFocus = useCallback(
    (key: string) => {
      setPendingRepoFocus(key)
      setView('repos')
      layout.setPanelCollapsed('explorer', false)
      setQuickPickOpen(false)
    },
    [setView, layout]
  )

  const consumeRepoFocus = useCallback(() => setPendingRepoFocus(null), [])

  const requestExplorerReveal = useCallback(
    (path: string) => {
      setView('explorer')
      layout.setPanelCollapsed('explorer', false)
      setPendingExplorerReveal({ path, focus: true })
    },
    [setView, layout]
  )

  const requestExplorerSelection = useCallback(
    (path: string) => {
      setView('explorer')
      setPendingExplorerReveal({ path, focus: false })
    },
    [setView]
  )

  const consumeExplorerReveal = useCallback(() => setPendingExplorerReveal(null), [])

  const requestScmReveal = useCallback(
    (path: string) => {
      setScmTab('changes')
      layout.setPanelCollapsed('scm', false)
      setPendingScmReveal((current) => ({ path, ticket: (current?.ticket ?? 0) + 1 }))
    },
    [layout]
  )

  const consumeScmReveal = useCallback(() => setPendingScmReveal(null), [])

  const value = useMemo(
    () => ({
      view,
      setView,
      scmTab,
      setScmTab,
      viewOptions,
      setViewOptions,
      filters,
      setFilters,
      scmDeselected,
      setScmDeselected,
      isScmSelected,
      setScmSelected,
      scmGroups,
      setScmGroups,
      scmOnlySelected,
      setScmOnlySelected,
      scmLayout,
      setScmLayout,
      scmCollapsed,
      setScmCollapsed,
      quickPickOpen,
      openQuickPick,
      closeQuickPick,
      pendingRepoFocus,
      requestRepoFocus,
      consumeRepoFocus,
      pendingExplorerReveal,
      requestExplorerReveal,
      requestExplorerSelection,
      consumeExplorerReveal,
      pendingScmReveal,
      requestScmReveal,
      consumeScmReveal,
      scmFocusTicket,
      requestScmFocus,
      explorerActions,
      scmActions,
      reposActions,
      commitActions
    }),
    [
      view,
      setView,
      scmTab,
      setScmTab,
      viewOptions,
      setViewOptions,
      filters,
      setFilters,
      scmDeselected,
      setScmDeselected,
      isScmSelected,
      setScmSelected,
      scmGroups,
      setScmGroups,
      scmOnlySelected,
      setScmOnlySelected,
      scmLayout,
      setScmLayout,
      scmCollapsed,
      setScmCollapsed,
      quickPickOpen,
      openQuickPick,
      closeQuickPick,
      pendingRepoFocus,
      requestRepoFocus,
      consumeRepoFocus,
      pendingExplorerReveal,
      requestExplorerReveal,
      requestExplorerSelection,
      consumeExplorerReveal,
      pendingScmReveal,
      requestScmReveal,
      consumeScmReveal,
      scmFocusTicket,
      requestScmFocus
    ]
  )

  return <TreeUiContext.Provider value={value}>{children}</TreeUiContext.Provider>
}

export function useTreeUi(): TreeUiContextValue {
  const value = useContext(TreeUiContext)
  if (value === null) throw new Error('useTreeUi requires a TreeUiProvider')
  return value
}
