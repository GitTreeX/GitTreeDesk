import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SHELL_LAYOUT,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
  allColumns,
  findColumn,
  sanitizeShellLayout,
  setAllCollapsed,
  setColumnCollapsed,
  setColumnWidth
} from '../src/renderer/src/shell/layout-model'

describe('shell layout model', () => {
  it('starts with Explorer, Source Control and Search on the left, Search third and collapsed', () => {
    expect(DEFAULT_SHELL_LAYOUT.left.map((column) => column.id)).toEqual(['explorer', 'scm', 'search'])
    expect(DEFAULT_SHELL_LAYOUT.right).toEqual([])
    expect(findColumn(DEFAULT_SHELL_LAYOUT, 'search')?.collapsed).toBe(true)
    expect(findColumn(DEFAULT_SHELL_LAYOUT, 'explorer')?.collapsed).toBe(false)
    expect(findColumn(DEFAULT_SHELL_LAYOUT, 'scm')?.collapsed).toBe(false)
  })

  it('clamps stored widths and updates just the targeted column', () => {
    const wide = setColumnWidth(DEFAULT_SHELL_LAYOUT, 'scm', 9999)
    expect(findColumn(wide, 'scm')?.width).toBe(SIDEBAR_MAX_WIDTH)
    const narrow = setColumnWidth(wide, 'scm', 1)
    expect(findColumn(narrow, 'scm')?.width).toBe(SIDEBAR_MIN_WIDTH)
    expect(findColumn(narrow, 'explorer')?.width).toBe(findColumn(DEFAULT_SHELL_LAYOUT, 'explorer')?.width)
  })

  it('toggles collapse per column and for all columns', () => {
    const one = setColumnCollapsed(DEFAULT_SHELL_LAYOUT, 'scm', true)
    expect(findColumn(one, 'scm')?.collapsed).toBe(true)
    expect(findColumn(one, 'explorer')?.collapsed).toBe(false)
    const all = setAllCollapsed(one, true)
    expect(allColumns(all).every((column) => column.collapsed)).toBe(true)
    expect(allColumns(setAllCollapsed(all, false)).every((column) => !column.collapsed)).toBe(true)
  })

  it('sanitizes persisted layouts and fills missing panels once', () => {
    expect(sanitizeShellLayout(null)).toBeNull()
    expect(sanitizeShellLayout([])).toBeNull()
    expect(sanitizeShellLayout('nope')).toBeNull()

    const stored = {
      left: [
        { id: 'scm', width: 9999, collapsed: true },
        { id: 'scm', width: 300, collapsed: false },
        { id: 'unknown', width: 300 }
      ],
      right: [{ id: 'explorer', width: 240 }]
    }
    const sanitized = sanitizeShellLayout(stored)
    expect(sanitized).not.toBeNull()
    if (sanitized === null) return
    expect(sanitized.left).toEqual([
      { id: 'scm', width: SIDEBAR_MAX_WIDTH, collapsed: true },
      { id: 'search', width: 300, collapsed: true }
    ])
    expect(sanitized.right).toEqual([{ id: 'explorer', width: 240, collapsed: false }])
  })

  it('restores missing default columns with their defaults', () => {
    const sanitized = sanitizeShellLayout({ left: [], right: [] })
    expect(sanitized?.left.map((column) => column.id)).toEqual(['explorer', 'scm', 'search'])
    expect(findColumn(sanitized ?? DEFAULT_SHELL_LAYOUT, 'search')?.collapsed).toBe(true)
  })

  it('keeps Search as the third left column for older stored layouts', () => {
    const legacy = sanitizeShellLayout({
      left: [
        { id: 'explorer', width: 300, collapsed: false },
        { id: 'scm', width: 300, collapsed: false }
      ],
      right: []
    })
    expect(legacy?.left.map((column) => column.id)).toEqual(['explorer', 'scm', 'search'])
    expect(findColumn(legacy ?? DEFAULT_SHELL_LAYOUT, 'search')?.collapsed).toBe(true)

    const middle = sanitizeShellLayout({
      left: [
        { id: 'explorer', width: 300, collapsed: false },
        { id: 'search', width: 320, collapsed: false },
        { id: 'scm', width: 300, collapsed: false }
      ],
      right: []
    })
    expect(middle?.left.map((column) => column.id)).toEqual(['explorer', 'scm', 'search'])
    expect(findColumn(middle ?? DEFAULT_SHELL_LAYOUT, 'search')?.collapsed).toBe(false)
  })
})
