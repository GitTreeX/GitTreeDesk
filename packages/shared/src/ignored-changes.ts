import type { FileChange, RepoStatus } from './git'

/**
 * Per-checkout patterns of local changes the user chose to set aside ("ignore for now").
 * Keyed by checkout `relPath` (workspace-relative POSIX path; `''` is the root checkout).
 * Patterns are repo-relative paths or globs (`*`, `**`, `?`); a pattern also covers
 * everything beneath a matching directory.
 */
export type WorkspaceIgnoredChanges = Record<string, string[]>

export function normalizeIgnoredPattern(raw: string): string | null {
  const trimmed = raw.trim().replace(/\\/g, '/')
  if (trimmed.length === 0) return null
  const relative = trimmed.replace(/^\.\//, '').replace(/^\/+/, '').replace(/\/+$/, '')
  return relative.length === 0 ? null : relative
}

function escapeRegExpChar(char: string): string {
  return /[.*+?^${}()|[\]\\]/.test(char) ? `\\${char}` : char
}

function patternToRegExp(pattern: string): RegExp {
  let source = ''
  for (let i = 0; i < pattern.length; i += 1) {
    const char = pattern[i]
    if (char === '*') {
      if (pattern[i + 1] === '*') {
        if (pattern[i + 2] === '/') {
          source += '(?:.*/)?'
          i += 2
        } else {
          source += '.*'
          i += 1
        }
      } else {
        source += '[^/]*'
      }
    } else if (char === '?') {
      source += '[^/]'
    } else {
      source += escapeRegExpChar(char ?? '')
    }
  }
  return new RegExp(`^${source}$`)
}

/** Compiles patterns into a predicate over repo-relative POSIX paths. */
export function compileIgnoredPatterns(patterns: readonly string[]): (path: string) => boolean {
  const compiled = patterns
    .map(normalizeIgnoredPattern)
    .filter((pattern): pattern is string => pattern !== null)
    .map(patternToRegExp)
  if (compiled.length === 0) return () => false

  return (path: string): boolean => {
    const candidate = path.replace(/\/+$/, '')
    if (candidate.length === 0) return false
    const segments = candidate.split('/')
    for (const regex of compiled) {
      if (regex.test(candidate)) return true
      // A matching directory also covers everything inside it.
      for (let i = 1; i < segments.length; i += 1) {
        if (regex.test(segments.slice(0, i).join('/'))) return true
      }
    }
    return false
  }
}

/** True when a change entry (path or rename origin) is covered by the patterns. */
export function isIgnoredChange(matches: (path: string) => boolean, change: FileChange): boolean {
  if (matches(change.path)) return true
  return change.origPath !== undefined && matches(change.origPath)
}

/**
 * Returns the status with ignored entries removed from staged, unstaged and untracked.
 * Returns the same object when nothing matched so referential equality stays useful.
 * Conflicts are never filtered: they block operations and must stay visible.
 */
export function filterStatusByIgnored(
  status: RepoStatus,
  patterns: readonly string[]
): RepoStatus {
  const matches = compileIgnoredPatterns(patterns)
  const staged = status.staged.filter((change) => !isIgnoredChange(matches, change))
  const unstaged = status.unstaged.filter((change) => !isIgnoredChange(matches, change))
  const untracked = status.untracked.filter((path) => !matches(path))
  if (
    staged.length === status.staged.length &&
    unstaged.length === status.unstaged.length &&
    untracked.length === status.untracked.length
  ) {
    return status
  }
  return { ...status, staged, unstaged, untracked }
}