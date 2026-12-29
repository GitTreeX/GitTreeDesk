import type { DiffSource, RepoRecord } from '@gitreedesk/shared'

export interface RepoTabInfo {
  gitDir: string
  /** Absolute worktree root, forward slashes. */
  repoPath: string
  name: string
}

/** Which view a file tab shows: the editable file, or a diff of it. */
export type FileViewMode = 'file' | 'unstaged' | 'staged'

/** Comparison shown by a file tab while it is in the diff view. */
export interface FileDiffState {
  /** Repo-relative path of the new side. */
  path: string
  origPath: string | undefined
  from: DiffSource
  to: DiffSource
  /** Preview only: hunk staging actions are hidden (used for ignored changes). */
  readOnly?: boolean
}

export interface FileTab {
  kind: 'file'
  id: string
  /** Absolute path, forward slashes. */
  path: string
  name: string
  /** Line to reveal; re-requesting bumps {@link focusTicket}. */
  line: number | undefined
  focusTicket: number
  /** Repository owning the file; enables the File / Changes / Staged switcher. */
  repo?: RepoTabInfo
  /** Repo-relative path of the new side. */
  relPath?: string
  origPath?: string | null
  /** Defaults to the editable file view. */
  view?: 'file' | 'diff'
  /** Present while {@link view} is `'diff'`. */
  diff?: FileDiffState
}

/** A file tab known to belong to a repository and to be showing a comparison. */
export type FileDiffTab = FileTab & { repo: RepoTabInfo; diff: FileDiffState }

export interface CommitTab {
  kind: 'commit'
  id: string
  repo: RepoTabInfo
  sha: string
  /** First parent; `null` for a root commit. */
  parent: string | null
  path: string
  origPath: string | null
  subject: string
  /** Bumped when the same commit file is opened again; asks the view to land on its first change again. */
  revealTicket?: number
}

export interface CompareTab {
  kind: 'compare'
  id: string
  /** Absolute paths of the two sides, forward slashes; the alphabetically earlier one is left. */
  leftPath: string
  rightPath: string
}

export interface GraphTab {
  kind: 'graph'
  id: string
  repo: RepoTabInfo
}

export interface SettingsTab {
  kind: 'settings'
  id: string
}

export interface ShortcutsTab {
  kind: 'shortcuts'
  id: string
}

export type EditorTab = FileTab | CommitTab | CompareTab | GraphTab | SettingsTab | ShortcutsTab

export const SETTINGS_TAB_ID = 'settings'
export const SHORTCUTS_TAB_ID = 'shortcuts'

/** Graph tabs kept open at once; the least recently used one closes to make room. */
export const GRAPH_TAB_LIMIT = 5

export function fileTabId(path: string): string {
  return `file:${path}`
}

export function commitTabId(gitDir: string, sha: string, path: string): string {
  return `commit:${gitDir}\u0000${sha}\u0000${path}`
}

export function graphTabId(gitDir: string): string {
  return `graph:${gitDir}`
}

export function repoInfoOf(record: RepoRecord): RepoTabInfo {
  return { gitDir: record.gitDir, repoPath: record.path, name: record.name }
}

export function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}