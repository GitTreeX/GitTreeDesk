import type { WorkspaceConfig } from './workspace'

/**
 * Where a repository stands in the workspace configuration:
 * - `active`: discovered, watched, refreshed, shown in every view.
 * - `archived`: still listed (dimmed) so it can be restored, but not read,
 *   refreshed or watched, and hidden from Source Control.
 * - `ignored`: skipped during discovery entirely — not listed, watched or read.
 */
export type RepoState = 'active' | 'archived' | 'ignored'

/** Normalizes one repository entry (exact relPath or glob) from workspace.json. */
export function normalizeRepoPattern(input: string): string | null {
  let value = input.trim().replace(/\\/g, '/')
  if (value === '.') return '.'
  while (value.startsWith('./')) value = value.slice(2)
  value = value.replace(/^\/+/, '').replace(/\/+$/, '')
  return value.length === 0 ? null : value
}

const cache = new Map<string, RegExp>()

/** `*` stays inside a segment, `**` crosses segments, `?` matches one character. */
function patternToRegExp(pattern: string): RegExp {
  const cached = cache.get(pattern)
  if (cached !== undefined) return cached
  let source = '^'
  let index = 0
  while (index < pattern.length) {
    const char = pattern[index]!
    if (char === '*') {
      if (pattern[index + 1] === '*') {
        if (pattern[index + 2] === '/') {
          source += '(?:.*/)?'
          index += 3
        } else {
          source += '.*'
          index += 2
        }
        continue
      }
      source += '[^/]*'
      index += 1
      continue
    }
    if (char === '?') {
      source += '[^/]'
      index += 1
      continue
    }
    source += /[.*+^${}()|[\]\\]/.test(char) ? `\\${char}` : char
    index += 1
  }
  source += '$'
  const regex = new RegExp(source, 'i')
  cache.set(pattern, regex)
  return regex
}

/**
 * True when the workspace-relative path itself is matched by one of the patterns.
 * Descendants of a matched folder are not included; use `matchesRepoPattern` for
 * that. `.` selects the workspace root itself when it is a repository.
 */
export function matchesRepoPatternExactly(patterns: readonly string[], relPath: string): boolean {
  if (patterns.length === 0) return false
  const candidate = relPath.replace(/\\/g, '/').replace(/\/+$/, '')
  for (const raw of patterns) {
    const pattern = normalizeRepoPattern(raw)
    if (pattern === null) continue
    if (pattern === '.') {
      if (candidate === '') return true
      continue
    }
    if (candidate !== '' && patternToRegExp(pattern).test(candidate)) return true
  }
  return false
}

/**
 * True when a checkout's workspace-relative path matches one of the patterns, or
 * lives inside a directory a pattern matches — a folder entry also covers the
 * repositories nested below it. `.` selects the workspace root itself when it is
 * a repository.
 */
export function matchesRepoPattern(patterns: readonly string[], relPath: string): boolean {
  if (patterns.length === 0) return false
  const candidate = relPath.replace(/\\/g, '/').replace(/\/+$/, '')
  const values = [candidate]
  const segments = candidate.split('/')
  for (let i = segments.length - 1; i >= 1; i -= 1) values.push(segments.slice(0, i).join('/'))
  return values.some((value) => matchesRepoPatternExactly(patterns, value))
}

/** True when the relative path is one of the patterns or lives inside a matched directory. */
export function isInsideIgnoredRepo(patterns: readonly string[], relPath: string): boolean {
  return matchesRepoPattern(patterns, relPath)
}

export function isRepoArchived(
  config: Pick<WorkspaceConfig, 'archivedRepos'> | null | undefined,
  relPath: string
): boolean {
  return config !== null && config !== undefined && matchesRepoPattern(config.archivedRepos, relPath)
}

export function isRepoIgnored(
  config: Pick<WorkspaceConfig, 'ignoredRepos'> | null | undefined,
  relPath: string
): boolean {
  return config !== null && config !== undefined && matchesRepoPattern(config.ignoredRepos, relPath)
}

/** Ignored wins over archived when both match, so a hidden repository never shows as archived. */
export function repoStateOf(
  config: Pick<WorkspaceConfig, 'archivedRepos' | 'ignoredRepos'> | null | undefined,
  relPath: string
): RepoState {
  if (config === null || config === undefined) return 'active'
  if (matchesRepoPattern(config.ignoredRepos, relPath)) return 'ignored'
  if (matchesRepoPattern(config.archivedRepos, relPath)) return 'archived'
  return 'active'
}