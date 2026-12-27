import { describe, expect, it } from 'vitest'
import type { TerminalSessionInfo } from '@gitreedesk/shared'
import {
  restorableTerminalTabs,
  sanitizePersistedTerminalState,
  serializeTerminalState,
  sessionBelongsToWorkspace
} from '../src/renderer/src/lib/terminal-sessions'
import { isPathInsideRoot } from '../src/renderer/src/lib/workspace-state'

function session(overrides: Partial<TerminalSessionInfo>): TerminalSessionInfo {
  return {
    id: 's1',
    cwd: 'C:/work/app',
    workspaceRoot: 'C:/work',
    title: 'Terminal 1',
    profileId: 'pwsh',
    profileName: 'PowerShell',
    icon: null,
    color: null,
    quickName: null,
    running: true,
    exitCode: null,
    ...overrides
  }
}

describe('terminal session persistence helpers', () => {
  it('serializes tabs with the active index and round-trips through sanitize', () => {
    const sessions = [
      session({ id: 's1', title: 'Terminal 1', cwd: 'C:/work/app' }),
      session({
        id: 's2',
        title: 'pnpm dev',
        cwd: 'C:/work/app/web',
        profileId: 'quick:pnpm dev',
        quickName: 'pnpm dev'
      }),
      session({ id: 's3', title: 'Build', cwd: 'C:/work/libs/lib' })
    ]
    const stored = serializeTerminalState(sessions, 's3')
    expect(stored.activeIndex).toBe(2)
    expect(stored.tabs.map((tab) => tab.interactive)).toEqual([true, false, true])

    const sanitized = sanitizePersistedTerminalState(JSON.parse(JSON.stringify(stored)))
    expect(sanitized).toEqual(stored)
    expect(sanitizePersistedTerminalState({ version: 2, tabs: [] })).toBeNull()
    expect(sanitizePersistedTerminalState(null)).toBeNull()
  })

  it('drops malformed tabs and repairs stale active selection', () => {
    const sanitized = sanitizePersistedTerminalState({
      version: 1,
      tabs: [
        { id: 'ok', title: 'ok', cwd: 'C:/work/app', profileId: 'pwsh', interactive: true },
        { id: 'bad', title: 'bad', cwd: 42 },
        null
      ],
      activeId: 'missing',
      activeIndex: 9
    })
    expect(sanitized).not.toBeNull()
    expect(sanitized!.tabs.map((tab) => tab.id)).toEqual(['ok'])
    expect(sanitized!.activeId).toBeNull()
    expect(sanitized!.activeIndex).toBe(-1)
  })

  it('scopes sessions by recorded workspace root, falling back to cwd', () => {
    expect(sessionBelongsToWorkspace(session({}), 'C:/work')).toBe(true)
    expect(sessionBelongsToWorkspace(session({}), 'C:/work/app')).toBe(false)
    // A shell that cd'ed outside the workspace still belongs to the workspace it was created in.
    expect(
      sessionBelongsToWorkspace(session({ cwd: 'C:/elsewhere' }), 'C:/work')
    ).toBe(true)
    expect(
      sessionBelongsToWorkspace(session({ workspaceRoot: undefined, cwd: 'C:/work/app/src' }), 'C:/work')
    ).toBe(true)
    expect(
      sessionBelongsToWorkspace(session({ workspaceRoot: undefined, cwd: 'C:/workshop' }), 'C:/work')
    ).toBe(false)
  })

  it('plans only interactive tabs for respawn, falling back to the workspace root', () => {
    const stored = serializeTerminalState(
      [
        session({ id: 's1', title: 'Terminal 1', cwd: 'C:/work/app' }),
        session({ id: 's2', title: 'pnpm dev', cwd: 'C:/work/app', profileId: 'quick:x', quickName: 'x' }),
        session({ id: 's3', title: 'Custom', cwd: 'D:/other' }),
        session({ id: 's4', title: 'Terminal 4', cwd: 'C:/work/libs/lib' })
      ],
      's3'
    )
    const plan = restorableTerminalTabs(stored, 'C:/work')
    expect(plan).toEqual([
      { index: 0, title: 'Terminal 1', cwd: 'C:/work/app', profileId: 'pwsh' },
      { index: 2, title: 'Custom', cwd: 'C:/work', profileId: 'pwsh' },
      { index: 3, title: 'Terminal 4', cwd: 'C:/work/libs/lib', profileId: 'pwsh' }
    ])
    expect(restorableTerminalTabs(stored, 'C:/work', 1)).toHaveLength(1)
  })
})

describe('isPathInsideRoot', () => {
  it('accepts both slash styles and rejects prefix lookalikes', () => {
    expect(isPathInsideRoot('C:/work/app', 'C:\\work')).toBe(true)
    expect(isPathInsideRoot('C:\\work\\app', 'C:/work')).toBe(true)
    expect(isPathInsideRoot('C:/work', 'C:/work/')).toBe(true)
    expect(isPathInsideRoot('C:/workshop/app', 'C:/work')).toBe(false)
    expect(isPathInsideRoot('C:/work/app', '')).toBe(false)
  })
})