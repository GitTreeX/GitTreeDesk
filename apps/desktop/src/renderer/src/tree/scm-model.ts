import {
  compileIgnoredPatterns,
  filterStatusByIgnored,
  isIgnoredChange,
  type ChangeKind,
  type RepoOperationKind,
  type RepoRecord,
  type RepoStatus
} from '@gitreedesk/shared'
import { checkoutKey } from './repos-model'

export type ScmGroup = 'conflicts' | 'staged' | 'unstaged' | 'untracked'

/** Display order of the groups inside one repository section. */
export const SCM_GROUPS: readonly ScmGroup[] = ['conflicts', 'staged', 'unstaged', 'untracked']

export type ScmGroupVisibility = Record<ScmGroup, boolean>

export const DEFAULT_SCM_GROUPS: ScmGroupVisibility = {
  conflicts: true,
  staged: true,
  unstaged: true,
  untracked: true
}

export type ScmRowKind = ChangeKind | 'untracked' | 'conflict'

export interface ScmRow {
  /** Unique inside a repository section: `<group>\0<path>`. */
  id: string
  group: ScmGroup
  kind: ScmRowKind
  /** Repo-relative path; untracked directories keep their trailing slash. */
  path: string
  name: string
  dir: string
  /** Single-letter status marker. */
  letter: string
  origPath?: string
}

export interface ScmGroupBlock {
  group: ScmGroup
  rows: ScmRow[]
  /** Rows withheld by the untracked cap; zero for every other group. */
  hidden: number
}

export interface ScmRepoSection {
  /** Checkout key, the same key the Repos view uses for its checkbox. */
  key: string
  record: RepoRecord
  operation: RepoOperationKind
  groups: ScmGroupBlock[]
  counts: Record<ScmGroup, number>
}

export const UNTRACKED_PAGE = 200

/** Collapse key of a repository section header. */
export function repoCollapseKey(sectionKey: string): string {
  return `repo:${sectionKey}`
}

/** Collapse key of a group header inside a repository section. */
export function groupCollapseKey(sectionKey: string, group: ScmGroup): string {
  return `group:${sectionKey}:${group}`
}

const LETTER_BY_KIND: Record<ScmRowKind, string> = {
  added: 'A',
  modified: 'M',
  deleted: 'D',
  renamed: 'R',
  copied: 'C',
  typeChanged: 'T',
  untracked: 'U',
  conflict: '!'
}

export interface ScmModelOptions {
  records: readonly RepoRecord[]
  statusFor: (record: RepoRecord) => RepoStatus | null
  /** Checkout key selected in the Repos view (not filtered out). */
  isSelected: (key: string) => boolean
  /** When true, repositories that are not checked in the Repos view are omitted. */
  onlySelected: boolean
  groups: ScmGroupVisibility
  /** Per-repository untracked cap; defaults to {@link UNTRACKED_PAGE}. */
  untrackedLimitFor?: (key: string) => number
  /** "Ignored for now" patterns for a checkout; those changes count as absent. */
  ignoredFor?: (record: RepoRecord) => readonly string[]
  /**
   * Files inside an untracked directory reported as a collapsed entry by `git status`.
   * `undefined` keeps the collapsed directory row until its contents are known.
   */
  untrackedChildrenFor?: (record: RepoRecord, dirPath: string) => readonly string[] | undefined
  /** Archived repositories stay out of Source Control until restored. */
  isArchived?: (record: RepoRecord) => boolean
  /**
   * Which repositories the list covers: `changes` (dirty or pinned, the default),
   * `aheadBehind` (upstream ahead/behind), `operation` (unfinished operation or
   * detached HEAD) or `all` (every included repository, even clean ones).
   */
  quickFilter?: ScmQuickFilter
  /** Free-text filter matched against repository paths and changed file paths. */
  query?: string
}

export type ScmQuickFilter = 'changes' | 'aheadBehind' | 'operation' | 'all'

export const SCM_QUICK_FILTERS: readonly ScmQuickFilter[] = [
  'changes',
  'aheadBehind',
  'operation',
  'all'
]

export const DEFAULT_SCM_QUICK_FILTER: ScmQuickFilter = 'changes'

function matchesScmQuery(record: RepoRecord, status: RepoStatus, needle: string): boolean {
  if (
    record.relPath.toLowerCase().includes(needle) ||
    record.name.toLowerCase().includes(needle)
  ) {
    return true
  }
  const hits = (path: string): boolean => path.toLowerCase().includes(needle)
  return (
    status.staged.some((change) => hits(change.path) || (change.origPath !== undefined && hits(change.origPath))) ||
    status.unstaged.some((change) => hits(change.path) || (change.origPath !== undefined && hits(change.origPath))) ||
    status.untracked.some(hits) ||
    status.conflicted.some((entry) => hits(entry.path))
  )
}

function nameOf(path: string): string {
  const trimmed = path.endsWith('/') ? path.slice(0, -1) : path
  const slash = trimmed.lastIndexOf('/')
  return slash === -1 ? trimmed : trimmed.slice(slash + 1)
}

function dirOf(path: string): string {
  const trimmed = path.endsWith('/') ? path.slice(0, -1) : path
  const slash = trimmed.lastIndexOf('/')
  return slash === -1 ? '' : trimmed.slice(0, slash)
}

function makeRow(group: ScmGroup, path: string, kind: ScmRowKind, origPath?: string): ScmRow {
  return {
    id: `${group}\u0000${path}`,
    group,
    kind,
    path,
    name: nameOf(path),
    dir: dirOf(path),
    letter: LETTER_BY_KIND[kind],
    ...(origPath === undefined ? {} : { origPath })
  }
}

/**
 * Replaces an untracked directory entry (`dir/`) with the files inside it once they
 * are known, so the tree shows the same `dir` → file hierarchy as staged changes.
 */
function expandUntracked(
  record: RepoRecord,
  paths: readonly string[],
  childrenFor: ScmModelOptions['untrackedChildrenFor'],
  ignored: ((path: string) => boolean) | null
): string[] {
  if (childrenFor === undefined) return paths as string[]
  const expanded: string[] = []
  const seen = new Set<string>()
  const add = (path: string): void => {
    if (seen.has(path)) return
    seen.add(path)
    expanded.push(path)
  }
  let changed = false
  for (const path of paths) {
    if (!path.endsWith('/')) {
      add(path)
      continue
    }
    const children = childrenFor(record, path)?.filter(
      (child) => child.startsWith(path) && child !== path && !(ignored?.(child) ?? false)
    )
    if (children === undefined) {
      // Contents are not known yet: keep the collapsed directory entry until they arrive.
      add(path)
      continue
    }
    changed = true
    for (const child of children) add(child)
  }
  return changed ? expanded : (paths as string[])
}

/**
 * Raw status with "ignored for now" changes removed and collapsible untracked directories
 * resolved to the files that remain visible (an all-ignored directory disappears entirely).
 */
function statusWithIgnoredApplied(
  record: RepoRecord,
  raw: RepoStatus,
  options: Pick<ScmModelOptions, 'ignoredFor' | 'untrackedChildrenFor'>
): RepoStatus {
  const ignored = options.ignoredFor?.(record) ?? []
  const ignoredMatches = ignored.length > 0 ? compileIgnoredPatterns(ignored) : null
  const rawStatus = ignored.length > 0 ? filterStatusByIgnored(raw, ignored) : raw
  const untrackedPaths = expandUntracked(
    record,
    rawStatus.untracked,
    options.untrackedChildrenFor,
    ignoredMatches
  )
  return untrackedPaths === rawStatus.untracked
    ? rawStatus
    : { ...rawStatus, untracked: untrackedPaths }
}

function byPath(rows: ScmRow[]): ScmRow[] {
  return rows.sort((a, b) => a.path.localeCompare(b.path))
}

/**
 * Builds the Source Control rows: one section per checkout with changes. Repositories
 * with an unfinished operation or a detached HEAD are always listed; the rest can be
 * narrowed to the checkboxes of the Repos view and are hidden when clean.
 */
export function buildScmModel(options: ScmModelOptions): ScmRepoSection[] {
  const records = [...options.records]
    .filter((record) => options.isArchived?.(record) !== true)
    .sort((a, b) => a.relPath.localeCompare(b.relPath))
  const mode = options.quickFilter ?? DEFAULT_SCM_QUICK_FILTER
  const needle = (options.query ?? '').trim().toLowerCase()
  const sections: ScmRepoSection[] = []

  for (const record of records) {
    const raw = options.statusFor(record)
    if (raw === null) continue
    const status = statusWithIgnoredApplied(record, raw, options)

    const key = checkoutKey(record)
    const counts: Record<ScmGroup, number> = {
      conflicts: status.conflicted.length,
      staged: status.staged.length,
      unstaged: status.unstaged.length,
      untracked: status.untracked.length
    }
    const total = counts.conflicts + counts.staged + counts.unstaged + counts.untracked
    // Detached HEAD is pinned like an unfinished operation: checking out a tag or commit
    // usually leaves a clean tree, and the section carries the "Create branch here" banner.
    const pinned = status.operation !== 'none' || status.head.detached
    // A clean tree can still have local commits waiting to be pushed; keep the section so
    // they stay reachable from the Source Control view.
    const hasOutgoing = status.upstream !== null && status.upstream.ahead > 0
    const selected = options.isSelected(key)

    if (mode === 'changes') {
      // Pinned sections stay visible regardless of the checkbox scope.
      if (!pinned) {
        if (total === 0 && !hasOutgoing) continue
        if (options.onlySelected && !selected) continue
      }
    } else if (mode === 'aheadBehind') {
      if (status.upstream === null || status.upstream.ahead + status.upstream.behind === 0) continue
      if (options.onlySelected && !selected) continue
    } else if (mode === 'operation') {
      if (!pinned) continue
      if (options.onlySelected && !selected) continue
    } else if (options.onlySelected && !selected) {
      continue
    }
    if (needle.length > 0 && !matchesScmQuery(record, status, needle)) continue

    const groups: ScmGroupBlock[] = []
    if (options.groups.conflicts && counts.conflicts > 0) {
      groups.push({
        group: 'conflicts',
        rows: byPath(status.conflicted.map((entry) => makeRow('conflicts', entry.path, 'conflict'))),
        hidden: 0
      })
    }
    if (options.groups.staged && counts.staged > 0) {
      groups.push({
        group: 'staged',
        rows: byPath(
          status.staged.map((change) => makeRow('staged', change.path, change.kind, change.origPath))
        ),
        hidden: 0
      })
    }
    if (options.groups.unstaged && counts.unstaged > 0) {
      groups.push({
        group: 'unstaged',
        rows: byPath(
          status.unstaged.map((change) => makeRow('unstaged', change.path, change.kind, change.origPath))
        ),
        hidden: 0
      })
    }
    if (options.groups.untracked && counts.untracked > 0) {
      const limit = options.untrackedLimitFor?.(key) ?? UNTRACKED_PAGE
      const all = byPath(status.untracked.map((path) => makeRow('untracked', path, 'untracked')))
      const rows = all.slice(0, Math.max(0, limit))
      groups.push({ group: 'untracked', rows, hidden: all.length - rows.length })
    }

    // In the default view a repository whose every visible group is hidden drops out.
    if (mode === 'changes' && groups.length === 0 && !pinned && !hasOutgoing) continue
    sections.push({ key, record, operation: status.operation, groups, counts })
  }

  return sections
}

/**
 * Number of repository sections each quick filter would show under the same
 * archived / ignored-change / selection / search options as {@link buildScmModel}.
 * Used by the filter bar to show live counts without constructing every row.
 */
export function countScmQuickFilters(
  options: Omit<ScmModelOptions, 'quickFilter'>
): Record<ScmQuickFilter, number> {
  const result: Record<ScmQuickFilter, number> = {
    changes: 0,
    aheadBehind: 0,
    operation: 0,
    all: 0
  }
  const needle = (options.query ?? '').trim().toLowerCase()
  const onlySelected = options.onlySelected

  for (const record of options.records) {
    if (options.isArchived?.(record) === true) continue
    const raw = options.statusFor(record)
    if (raw === null) continue
    const status = statusWithIgnoredApplied(record, raw, options)
    if (needle.length > 0 && !matchesScmQuery(record, status, needle)) continue

    const counts: Record<ScmGroup, number> = {
      conflicts: status.conflicted.length,
      staged: status.staged.length,
      unstaged: status.unstaged.length,
      untracked: status.untracked.length
    }
    const total = counts.conflicts + counts.staged + counts.unstaged + counts.untracked
    const pinned = status.operation !== 'none' || status.head.detached
    const hasOutgoing = status.upstream !== null && status.upstream.ahead > 0
    const selected = options.isSelected(checkoutKey(record))
    const visibleGroups =
      (options.groups.conflicts && counts.conflicts > 0) ||
      (options.groups.staged && counts.staged > 0) ||
      (options.groups.unstaged && counts.unstaged > 0) ||
      (options.groups.untracked && counts.untracked > 0)

    if (
      pinned ||
      ((total > 0 || hasOutgoing) &&
        (!onlySelected || selected) &&
        (visibleGroups || hasOutgoing))
    ) {
      result.changes += 1
    }
    if (
      status.upstream !== null &&
      status.upstream.ahead + status.upstream.behind > 0 &&
      (!onlySelected || selected)
    ) {
      result.aheadBehind += 1
    }
    if (pinned && (!onlySelected || selected)) result.operation += 1
    if (!onlySelected || selected) result.all += 1
  }

  return result
}

/** One ignored pattern and whatever changes it currently covers (empty when stale). */
export interface IgnoredChangeEntry {
  pattern: string
  rows: ScmRow[]
  /** True when nothing in the current status matches the pattern any more. */
  stale: boolean
}

export interface IgnoredRepoSection {
  key: string
  record: RepoRecord
  entries: IgnoredChangeEntry[]
}

/**
 * Rows for the "Ignored for now" tab: one section per checkout with configured
 * patterns, each pattern showing the raw changes it hides so the user can preview
 * them and restore. Conflicts are never ignored and therefore never listed here.
 */
export function buildIgnoredModel(options: {
  records: readonly RepoRecord[]
  statusFor: (record: RepoRecord) => RepoStatus | null
  ignoredFor: (record: RepoRecord) => readonly string[]
  isArchived?: (record: RepoRecord) => boolean
  /** Same untracked-directory expansion the active change list uses. */
  untrackedChildrenFor?: (record: RepoRecord, dirPath: string) => readonly string[] | undefined
}): IgnoredRepoSection[] {
  const records = [...options.records]
    .filter((record) => options.isArchived?.(record) !== true)
    .sort((a, b) => a.relPath.localeCompare(b.relPath))
  const sections: IgnoredRepoSection[] = []
  for (const record of records) {
    const patterns = [...new Set(options.ignoredFor(record).filter((pattern) => pattern.length > 0))]
    if (patterns.length === 0) continue
    const status = options.statusFor(record)
    const entries: IgnoredChangeEntry[] = patterns.map((pattern) => {
      const matches = compileIgnoredPatterns([pattern])
      const rows: ScmRow[] = []
      if (status !== null) {
        for (const change of status.staged) {
          if (isIgnoredChange(matches, change)) {
            rows.push(makeRow('staged', change.path, change.kind, change.origPath))
          }
        }
        for (const change of status.unstaged) {
          if (isIgnoredChange(matches, change)) {
            rows.push(makeRow('unstaged', change.path, change.kind, change.origPath))
          }
        }
        for (const path of status.untracked) {
          if (!path.endsWith('/')) {
            if (matches(path)) rows.push(makeRow('untracked', path, 'untracked'))
            continue
          }
          const children = options.untrackedChildrenFor?.(record, path)
          if (children === undefined) {
            if (matches(path)) rows.push(makeRow('untracked', path, 'untracked'))
            continue
          }
          // A folder pattern may target a nested folder inside this collapsed entry.
          const matched = children.filter((child) => child !== path && matches(child))
          for (const child of matched) rows.push(makeRow('untracked', child, 'untracked'))
          if (matched.length === 0 && matches(path)) {
            rows.push(makeRow('untracked', path, 'untracked'))
          }
        }
      }
      const sorted = byPath(rows)
      return { pattern, rows: sorted, stale: sorted.length === 0 }
    })
    sections.push({ key: checkoutKey(record), record, entries })
  }
  return sections
}

/** Pathspecs that stage the current content of the rows (skips already-staged rows). */
export function stagePathspecs(rows: readonly ScmRow[]): string[] {
  const paths = new Set<string>()
  for (const row of rows) {
    if (row.group === 'staged') continue
    paths.add(row.path)
  }
  return [...paths]
}

/** Pathspecs that undo staging; a staged rename needs both of its sides. */
export function unstagePathspecs(rows: readonly ScmRow[]): string[] {
  const paths = new Set<string>()
  for (const row of rows) {
    if (row.group !== 'staged') continue
    paths.add(row.path)
    if (row.origPath !== undefined) paths.add(row.origPath)
  }
  return [...paths]
}
