/**
 * The shell's dock layout is plain data: ordered columns on either side of the
 * editor. Rendering maps column ids to panel components, so rearranging panels
 * or adding drag-and-drop later only changes this state, not the shell markup.
 */

export type DockPanelId = 'explorer' | 'search' | 'scm'
export type DockSide = 'left' | 'right'

export interface DockColumnState {
  id: DockPanelId
  /** Column width in pixels while expanded. */
  width: number
  collapsed: boolean
}

export interface ShellLayoutState {
  left: DockColumnState[]
  right: DockColumnState[]
}

export const SIDEBAR_MIN_WIDTH = 220
export const SIDEBAR_MAX_WIDTH = 560

const PANEL_DEFAULT_WIDTHS: Record<DockPanelId, number> = {
  explorer: 280,
  search: 300,
  scm: 280
}

export const DEFAULT_SHELL_LAYOUT: ShellLayoutState = {
  left: [
    { id: 'explorer', width: PANEL_DEFAULT_WIDTHS.explorer, collapsed: false },
    { id: 'scm', width: PANEL_DEFAULT_WIDTHS.scm, collapsed: false },
    { id: 'search', width: PANEL_DEFAULT_WIDTHS.search, collapsed: true }
  ],
  right: []
}

export function clampPanelWidth(width: number): number {
  return Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, width))
}

export function allColumns(layout: ShellLayoutState): readonly DockColumnState[] {
  return [...layout.left, ...layout.right]
}

export function findColumn(layout: ShellLayoutState, id: DockPanelId): DockColumnState | null {
  return allColumns(layout).find((column) => column.id === id) ?? null
}

export function setColumnCollapsed(
  layout: ShellLayoutState,
  id: DockPanelId,
  collapsed: boolean
): ShellLayoutState {
  const patch = (columns: DockColumnState[]): DockColumnState[] =>
    columns.map((column) => (column.id === id ? { ...column, collapsed } : column))
  return { left: patch(layout.left), right: patch(layout.right) }
}

export function setColumnWidth(
  layout: ShellLayoutState,
  id: DockPanelId,
  width: number
): ShellLayoutState {
  const clamped = clampPanelWidth(width)
  const patch = (columns: DockColumnState[]): DockColumnState[] =>
    columns.map((column) => (column.id === id ? { ...column, width: clamped } : column))
  return { left: patch(layout.left), right: patch(layout.right) }
}

export function setAllCollapsed(layout: ShellLayoutState, collapsed: boolean): ShellLayoutState {
  const patch = (columns: DockColumnState[]): DockColumnState[] =>
    columns.map((column) => ({ ...column, collapsed }))
  return { left: patch(layout.left), right: patch(layout.right) }
}

/** Validates persisted layout data, keeping column order and filling missing panels. */
export function sanitizeShellLayout(stored: unknown): ShellLayoutState | null {
  if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) return null
  const source = stored as Record<string, unknown>
  const seen = new Set<DockPanelId>()

  const readSide = (value: unknown): DockColumnState[] => {
    if (!Array.isArray(value)) return []
    const columns: DockColumnState[] = []
    for (const item of value) {
      if (typeof item !== 'object' || item === null) continue
      const record = item as Record<string, unknown>
      const id = record['id']
      if (id !== 'explorer' && id !== 'search' && id !== 'scm') continue
      if (seen.has(id)) continue
      seen.add(id)
      const rawWidth = record['width']
      const width =
        typeof rawWidth === 'number' && Number.isFinite(rawWidth)
          ? clampPanelWidth(rawWidth)
          : PANEL_DEFAULT_WIDTHS[id]
      const collapsed = typeof record['collapsed'] === 'boolean' ? record['collapsed'] : false
      columns.push({ id, width, collapsed })
    }
    return columns
  }

  const left = readSide(source['left'])
  const right = readSide(source['right'])
  // Fill panels missing from older stored layouts with their defaults.
  for (const column of DEFAULT_SHELL_LAYOUT.left) {
    if (seen.has(column.id)) continue
    seen.add(column.id)
    left.push({ ...column })
  }
  // The left dock has no reordering UI: keep persisted columns in the canonical
  // order (Explorer, Source Control, Search) so Search stays the third button.
  const order = new Map(DEFAULT_SHELL_LAYOUT.left.map((column, index) => [column.id, index]))
  left.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
  return { left, right }
}
