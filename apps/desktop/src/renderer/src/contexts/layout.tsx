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
import { api } from '../api'
import {
  DEFAULT_SHELL_LAYOUT,
  allColumns,
  findColumn,
  sanitizeShellLayout,
  setAllCollapsed,
  setColumnCollapsed,
  setColumnWidth,
  type DockPanelId,
  type ShellLayoutState
} from '../shell/layout-model'

const LAYOUT_KEY = 'shell.layout'
const LEGACY_WIDTH_KEY = 'shell.sidebarWidth'
const LEGACY_COLLAPSED_KEY = 'shell.sidebarCollapsed'

interface ShellLayoutContextValue {
  layout: ShellLayoutState
  togglePanel: (id: DockPanelId) => void
  setPanelCollapsed: (id: DockPanelId, collapsed: boolean) => void
  setAllPanelsCollapsed: (collapsed: boolean) => void
  /** Live width during a resize drag; call `commitPanelWidth` to persist. */
  setPanelWidth: (id: DockPanelId, width: number) => void
  commitPanelWidth: () => void
}

const ShellLayoutContext = createContext<ShellLayoutContextValue | null>(null)

function persistLayout(layout: ShellLayoutState): void {
  void api.invoke('ui-state:set', { key: LAYOUT_KEY, value: layout }).catch((error: unknown) => {
    console.error(`[layout] persisting ${LAYOUT_KEY} failed`, error)
  })
}

async function loadStoredLayout(): Promise<ShellLayoutState | null> {
  try {
    const [stored, legacyWidth, legacyCollapsed] = await Promise.all([
      api.invoke('ui-state:get', { key: LAYOUT_KEY }),
      api.invoke('ui-state:get', { key: LEGACY_WIDTH_KEY }),
      api.invoke('ui-state:get', { key: LEGACY_COLLAPSED_KEY })
    ])
    const sanitized = sanitizeShellLayout(stored.value)
    if (sanitized !== null) return sanitized
    let layout = DEFAULT_SHELL_LAYOUT
    if (typeof legacyWidth.value === 'number' && Number.isFinite(legacyWidth.value)) {
      layout = setColumnWidth(layout, 'explorer', legacyWidth.value)
    }
    if (typeof legacyCollapsed.value === 'boolean') {
      layout = setColumnCollapsed(layout, 'explorer', legacyCollapsed.value)
    }
    return layout
  } catch {
    return null
  }
}

export function ShellLayoutProvider({ children }: { children: ReactNode }): JSX.Element {
  const [layout, setLayout] = useState<ShellLayoutState>(DEFAULT_SHELL_LAYOUT)
  const layoutRef = useRef<ShellLayoutState>(DEFAULT_SHELL_LAYOUT)
  const touchedRef = useRef(false)

  useEffect(() => {
    let live = true
    void loadStoredLayout().then((stored) => {
      if (!live || stored === null || touchedRef.current) return
      layoutRef.current = stored
      setLayout(stored)
    })
    return () => {
      live = false
    }
  }, [])

  const apply = useCallback((next: ShellLayoutState, persistNow: boolean): void => {
    touchedRef.current = true
    layoutRef.current = next
    setLayout(next)
    if (persistNow) persistLayout(next)
  }, [])

  const togglePanel = useCallback(
    (id: DockPanelId) => {
      const column = findColumn(layoutRef.current, id)
      if (column === null) return
      apply(setColumnCollapsed(layoutRef.current, id, !column.collapsed), true)
    },
    [apply]
  )

  const setPanelCollapsed = useCallback(
    (id: DockPanelId, collapsed: boolean) => {
      const column = findColumn(layoutRef.current, id)
      if (column === null || column.collapsed === collapsed) return
      apply(setColumnCollapsed(layoutRef.current, id, collapsed), true)
    },
    [apply]
  )

  const setAllPanelsCollapsed = useCallback(
    (collapsed: boolean) => {
      const columns = allColumns(layoutRef.current)
      if (columns.every((column) => column.collapsed === collapsed)) return
      apply(setAllCollapsed(layoutRef.current, collapsed), true)
    },
    [apply]
  )

  const setPanelWidth = useCallback(
    (id: DockPanelId, width: number) => {
      const current = layoutRef.current
      const column = findColumn(current, id)
      if (column === null || column.width === width) return
      apply(setColumnWidth(current, id, width), false)
    },
    [apply]
  )

  const commitPanelWidth = useCallback(() => persistLayout(layoutRef.current), [])

  const value = useMemo(
    () => ({
      layout,
      togglePanel,
      setPanelCollapsed,
      setAllPanelsCollapsed,
      setPanelWidth,
      commitPanelWidth
    }),
    [layout, togglePanel, setPanelCollapsed, setAllPanelsCollapsed, setPanelWidth, commitPanelWidth]
  )

  return <ShellLayoutContext.Provider value={value}>{children}</ShellLayoutContext.Provider>
}

export function useShellLayout(): ShellLayoutContextValue {
  const value = useContext(ShellLayoutContext)
  if (value === null) throw new Error('useShellLayout requires a ShellLayoutProvider')
  return value
}
