import type { DiffSource, RepoRecord } from '@gitreedesk/shared'
import { compareOrder, compareTabId } from './compare'
import {
  baseName,
  commitTabId,
  fileTabId,
  graphTabId,
  repoInfoOf,
  SETTINGS_TAB_ID,
  SHORTCUTS_TAB_ID,
  type EditorTab,
  type FileDiffState,
  type RepoTabInfo
} from './tabs'

/** Shape written to ui_state; dirty buffers are intentionally not included yet. */
export interface PersistedEditorTabs {
  version: 1
  tabs: EditorTab[]
  activeId: string | null
  previewId: string | null
}

export interface EditorTabsSnapshot {
  tabs: EditorTab[]
  activeId: string | null
  previewId: string | null
}

export function serializeEditorTabs(state: EditorTabsSnapshot): PersistedEditorTabs {
  return {
    version: 1,
    tabs: state.tabs,
    activeId: state.activeId,
    previewId: state.previewId
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function storedDiffSource(value: unknown): DiffSource | null {
  if (!isRecord(value)) return null
  if (value.kind === 'worktree' || value.kind === 'index') return { kind: value.kind }
  if (value.kind === 'rev' && typeof value.rev === 'string' && value.rev.length > 0) {
    return { kind: 'rev', rev: value.rev }
  }
  return null
}

/**
 * Rebuilds editor tabs saved by {@link serializeEditorTabs} against the current
 * workspace records. Unknown/corrupt entries are dropped and repo ownership is
 * re-resolved so stale checkout paths do not linger.
 */
export function restoreEditorTabs(
  stored: unknown,
  records: readonly RepoRecord[],
  locateRepo: (absPath: string) => { repo: RepoTabInfo; relPath: string } | null
): EditorTabsSnapshot | null {
  if (!isRecord(stored) || stored.version !== 1 || !Array.isArray(stored.tabs)) return null
  const byGitDir = new Map<string, RepoRecord>()
  for (const record of records) {
    if (record.gitDir.length > 0) byGitDir.set(record.gitDir, record)
  }
  const tabs: EditorTab[] = []
  const seen = new Set<string>()
  for (const raw of stored.tabs) {
    if (!isRecord(raw) || typeof raw.kind !== 'string' || tabs.length >= 200) continue
    let tab: EditorTab | null = null
    if (raw.kind === 'settings') {
      tab = { kind: 'settings', id: SETTINGS_TAB_ID }
    } else if (raw.kind === 'shortcuts') {
      tab = { kind: 'shortcuts', id: SHORTCUTS_TAB_ID }
    } else if (raw.kind === 'file' && typeof raw.path === 'string' && raw.path.length > 0) {
      const path = raw.path
      const located = locateRepo(path)
      let repo: RepoTabInfo | undefined = located?.repo
      let relPath: string | undefined = located?.relPath
      if (isRecord(raw.repo) && typeof raw.repo.gitDir === 'string') {
        const record = byGitDir.get(raw.repo.gitDir)
        if (record !== undefined) {
          repo = repoInfoOf(record)
          if (typeof raw.relPath === 'string') relPath = raw.relPath
        }
      }
      let view: 'file' | 'diff' = 'file'
      let diff: FileDiffState | undefined
      if (raw.view === 'diff' && repo !== undefined && isRecord(raw.diff)) {
        const from = storedDiffSource(raw.diff.from)
        const to = storedDiffSource(raw.diff.to)
        const diffPath =
          typeof raw.diff.path === 'string'
            ? raw.diff.path
            : typeof raw.relPath === 'string'
              ? raw.relPath
              : undefined
        if (from !== null && to !== null && diffPath !== undefined) {
          view = 'diff'
          diff = {
            path: diffPath,
            origPath: typeof raw.diff.origPath === 'string' ? raw.diff.origPath : undefined,
            from,
            to,
            ...(raw.diff.readOnly === true ? { readOnly: true } : {})
          }
        }
      }
      tab = {
        kind: 'file',
        id: fileTabId(path),
        path,
        name: baseName(path),
        line: typeof raw.line === 'number' && Number.isFinite(raw.line) ? raw.line : undefined,
        focusTicket: 0,
        ...(repo === undefined ? {} : { repo, relPath }),
        ...(typeof raw.origPath === 'string' ? { origPath: raw.origPath } : {}),
        view,
        ...(diff === undefined ? {} : { diff })
      }
    } else if (raw.kind === 'graph' && isRecord(raw.repo) && typeof raw.repo.gitDir === 'string') {
      const record = byGitDir.get(raw.repo.gitDir)
      if (record !== undefined) {
        const repo = repoInfoOf(record)
        tab = { kind: 'graph', id: graphTabId(repo.gitDir), repo }
      }
    } else if (
      raw.kind === 'commit' &&
      isRecord(raw.repo) &&
      typeof raw.repo.gitDir === 'string' &&
      typeof raw.sha === 'string' &&
      raw.sha.length > 0 &&
      typeof raw.path === 'string'
    ) {
      const record = byGitDir.get(raw.repo.gitDir)
      if (record !== undefined) {
        const repo = repoInfoOf(record)
        tab = {
          kind: 'commit',
          id: commitTabId(repo.gitDir, raw.sha, raw.path),
          repo,
          sha: raw.sha,
          parent: typeof raw.parent === 'string' ? raw.parent : null,
          path: raw.path,
          origPath: typeof raw.origPath === 'string' ? raw.origPath : null,
          subject: typeof raw.subject === 'string' ? raw.subject : ''
        }
      }
    } else if (
      raw.kind === 'compare' &&
      typeof raw.leftPath === 'string' &&
      typeof raw.rightPath === 'string'
    ) {
      const [leftPath, rightPath] = compareOrder(raw.leftPath, raw.rightPath)
      tab = { kind: 'compare', id: compareTabId(raw.leftPath, raw.rightPath), leftPath, rightPath }
    }
    if (tab === null || seen.has(tab.id)) continue
    seen.add(tab.id)
    tabs.push(tab)
  }
  const activeId =
    typeof stored.activeId === 'string' && seen.has(stored.activeId)
      ? stored.activeId
      : tabs[tabs.length - 1]?.id ?? null
  const previewId =
    typeof stored.previewId === 'string' && seen.has(stored.previewId) ? stored.previewId : null
  return { tabs, activeId, previewId }
}