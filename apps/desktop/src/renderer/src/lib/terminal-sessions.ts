import type { TerminalSessionInfo } from '@gitreedesk/shared'
import { isPathInsideRoot } from './workspace-state'

/** One saved terminal tab; only interactive shells are respawned after a main restart. */
export interface PersistedTerminalTab {
  id: string
  title: string
  cwd: string
  profileId: string
  interactive: boolean
}

export interface PersistedTerminalState {
  version: 1
  tabs: PersistedTerminalTab[]
  activeId: string | null
  activeIndex: number
}

export interface RestorableTerminalTab {
  /** Index in the saved tab list, used to restore the active selection. */
  index: number
  title: string
  cwd: string
  profileId: string
}

export const TERMINAL_RESTORE_LIMIT = 12

export function isInteractiveTerminal(session: TerminalSessionInfo): boolean {
  return (
    session.quickName === null &&
    !session.profileId.startsWith('quick:') &&
    !session.profileId.startsWith('tool:')
  )
}

/** Prefers the recorded creating workspace; older sessions fall back to their cwd. */
export function sessionBelongsToWorkspace(session: TerminalSessionInfo, root: string): boolean {
  if (typeof session.workspaceRoot === 'string' && session.workspaceRoot.length > 0) {
    return (
      isPathInsideRoot(session.workspaceRoot, root) && isPathInsideRoot(root, session.workspaceRoot)
    )
  }
  return isPathInsideRoot(session.cwd, root)
}

export function serializeTerminalState(
  sessions: readonly TerminalSessionInfo[],
  activeId: string | null
): PersistedTerminalState {
  const tabs: PersistedTerminalTab[] = sessions.map((session) => ({
    id: session.id,
    title: session.title,
    cwd: session.cwd,
    profileId: session.profileId,
    interactive: isInteractiveTerminal(session)
  }))
  const activeIndex = activeId === null ? -1 : tabs.findIndex((tab) => tab.id === activeId)
  return {
    version: 1,
    tabs,
    activeId: activeIndex >= 0 ? activeId : null,
    activeIndex
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export function sanitizePersistedTerminalState(stored: unknown): PersistedTerminalState | null {
  if (!isRecord(stored) || stored.version !== 1 || !Array.isArray(stored.tabs)) return null
  const tabs: PersistedTerminalTab[] = []
  for (const raw of stored.tabs.slice(0, 50)) {
    if (!isRecord(raw)) continue
    if (
      typeof raw.id !== 'string' ||
      typeof raw.title !== 'string' ||
      typeof raw.cwd !== 'string' ||
      typeof raw.profileId !== 'string' ||
      typeof raw.interactive !== 'boolean'
    ) {
      continue
    }
    tabs.push({
      id: raw.id,
      title: raw.title.slice(0, 200),
      cwd: raw.cwd,
      profileId: raw.profileId.slice(0, 200),
      interactive: raw.interactive
    })
  }
  let activeIndex =
    typeof stored.activeIndex === 'number' &&
    Number.isInteger(stored.activeIndex) &&
    stored.activeIndex >= -1 &&
    stored.activeIndex < tabs.length
      ? stored.activeIndex
      : -1
  let activeId =
    typeof stored.activeId === 'string' && tabs.some((tab) => tab.id === stored.activeId)
      ? stored.activeId
      : null
  if (activeId === null) {
    activeIndex = -1
  } else if (activeIndex === -1) {
    activeIndex = tabs.findIndex((tab) => tab.id === activeId)
  }
  return { version: 1, tabs, activeId, activeIndex }
}

/**
 * Interactive tabs that should be respawned after the main process restarted. The
 * saved cwd is kept when it still lives under the workspace; otherwise the workspace
 * root is used so a stale directory cannot block restoring the tab.
 */
export function restorableTerminalTabs(
  saved: PersistedTerminalState,
  root: string,
  limit: number = TERMINAL_RESTORE_LIMIT
): RestorableTerminalTab[] {
  const plan: RestorableTerminalTab[] = []
  for (const [index, tab] of saved.tabs.entries()) {
    if (!tab.interactive || plan.length >= limit) continue
    plan.push({
      index,
      title: tab.title,
      cwd: isPathInsideRoot(tab.cwd, root) ? tab.cwd : root,
      profileId: tab.profileId
    })
  }
  return plan
}