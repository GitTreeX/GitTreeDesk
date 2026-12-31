import type { FsEntry } from '@gitreedesk/shared'

export interface ExplorerRow {
  path: string
  name: string
  kind: FsEntry['kind']
  depth: number
  /** Kind folders expand; symlinks never do (discovery ignores them). */
  expandable: boolean
  expanded: boolean
}

/** Folders first, then a locale-aware compare (numbers sort naturally). */
export function sortEntries(entries: readonly FsEntry[], collator: Intl.Collator): FsEntry[] {
  return [...entries].sort((a, b) => {
    const groupA = a.kind === 'dir' ? 0 : 1
    const groupB = b.kind === 'dir' ? 0 : 1
    if (groupA !== groupB) return groupA - groupB
    return collator.compare(a.name, b.name)
  })
}

/**
 * Flattens the visible tree: children of the root plus the children of every
 * expanded loaded folder, depth-first in display order.
 */
export function visibleRows(
  root: string,
  childrenByPath: ReadonlyMap<string, readonly FsEntry[]>,
  expanded: ReadonlySet<string>,
  collator: Intl.Collator
): ExplorerRow[] {
  const rows: ExplorerRow[] = []

  const walk = (dir: string, depth: number): void => {
    const entries = childrenByPath.get(dir)
    if (entries === undefined) return
    for (const entry of sortEntries(entries, collator)) {
      const expandable = entry.kind === 'dir'
      const isExpanded = expandable && expanded.has(entry.path)
      rows.push({
        path: entry.path,
        name: entry.name,
        kind: entry.kind,
        depth,
        expandable,
        expanded: isExpanded
      })
      if (isExpanded) walk(entry.path, depth + 1)
    }
  }

  walk(root, 0)
  return rows
}

/** Ancestors of a path up to (excluding) the root, outermost first. */
export function ancestorsWithin(root: string, path: string): string[] {
  if (!path.startsWith(`${root}/`)) return []
  const segments = path.slice(root.length + 1).split('/')
  segments.pop()
  const ancestors: string[] = []
  let current = root
  for (const segment of segments) {
    current = `${current}/${segment}`
    ancestors.push(current)
  }
  return ancestors
}

/**
 * Folders to expand so every listed repository checkout inside the root becomes
 * a visible row: the ancestors between the root and each checkout, never the
 * checkouts themselves. Checkouts outside the root are ignored.
 */
export function repoAncestorDirs(root: string, repoPaths: readonly string[]): string[] {
  if (root === '') return []
  const dirs = new Set<string>()
  for (const path of repoPaths) {
    for (const ancestor of ancestorsWithin(root, path)) dirs.add(ancestor)
  }
  return [...dirs]
}

/** True when a name (or relative path for queries containing `/`) matches the filter text. */
export function matchesExplorerFilter(name: string, relativePath: string, query: string): boolean {
  const needle = query.trim().toLowerCase()
  if (needle.length === 0) return true
  if (needle.includes('/')) return relativePath.toLowerCase().includes(needle)
  return name.toLowerCase().includes(needle)
}

interface SearchGraph {
  childrenOf: Map<string, FsEntry[]>
  /** Folders holding matching descendants, so the tree gives them a chevron. */
  expandableDirs: Set<string>
}

/** Match graph shared by the search rows and the collapse-all targets. */
function buildSearchGraph(
  root: string,
  loaded: ReadonlyMap<string, readonly FsEntry[]>,
  found: readonly FsEntry[],
  query: string
): SearchGraph | null {
  const needle = query.trim().toLowerCase()
  if (needle.length === 0 || root === '') return null

  const nameOf = (path: string): string => {
    const index = path.lastIndexOf('/')
    return index < 0 ? path : path.slice(index + 1)
  }
  const parentOf = (path: string): string => path.slice(0, path.lastIndexOf('/'))

  const matches: FsEntry[] = []
  const seen = new Set<string>()
  const consider = (entry: FsEntry): void => {
    if (entry.path === root || !entry.path.startsWith(`${root}/`) || seen.has(entry.path)) return
    seen.add(entry.path)
    const relative = entry.path.slice(root.length + 1)
    if (matchesExplorerFilter(entry.name, relative, needle)) matches.push(entry)
  }

  for (const entries of loaded.values()) {
    for (const entry of entries) consider(entry)
  }
  for (const entry of found) consider(entry)
  if (matches.length === 0) return null

  const childrenOf = new Map<string, FsEntry[]>()
  const put = (parent: string, entry: FsEntry): void => {
    const bucket = childrenOf.get(parent)
    if (bucket === undefined) childrenOf.set(parent, [entry])
    else if (!bucket.some((existing) => existing.path === entry.path)) bucket.push(entry)
  }

  // Ancestors of matches (including deep ones not loaded in the tree) are
  // synthesized as folder rows so the hierarchy stays visible.
  const expandableDirs = new Set<string>()
  for (const entry of matches) {
    put(parentOf(entry.path), entry)
    for (const ancestor of ancestorsWithin(root, entry.path)) {
      put(parentOf(ancestor), { name: nameOf(ancestor), path: ancestor, kind: 'dir' })
      expandableDirs.add(ancestor)
    }
  }

  return { childrenOf, expandableDirs }
}

/**
 * Folders the search view can fold: every ancestor folder that holds matching
 * descendants, including ones hidden below folders the user already folded.
 */
export function searchCollapsibleDirs(
  root: string,
  loaded: ReadonlyMap<string, readonly FsEntry[]>,
  found: readonly FsEntry[],
  query: string
): string[] {
  const graph = buildSearchGraph(root, loaded, found, query)
  return graph === null ? [] : [...graph.expandableDirs]
}

/**
 * Rows for the Explorer filter: entries whose name matches, taken from everything
 * already loaded plus deep matches found on disk, keeping ancestor folders for
 * context. Matching directories expand only to reveal matching descendants;
 * `collapsed` holds directories the user folded during this search. The caller's
 * loaded children and expansion state are never mutated, so clearing the query
 * restores the tree exactly as it was.
 */
export function searchRows(
  root: string,
  loaded: ReadonlyMap<string, readonly FsEntry[]>,
  found: readonly FsEntry[],
  collapsed: ReadonlySet<string>,
  query: string,
  collator: Intl.Collator
): ExplorerRow[] {
  const graph = buildSearchGraph(root, loaded, found, query)
  if (graph === null) return []
  const { childrenOf, expandableDirs } = graph

  // Dirs with matching descendants get a chevron; others are plain rows.

  const rows: ExplorerRow[] = []
  const walk = (dir: string, depth: number): void => {
    const entries = childrenOf.get(dir)
    if (entries === undefined) return
    for (const entry of sortEntries(entries, collator)) {
      const expandable = entry.kind === 'dir' && expandableDirs.has(entry.path)
      const expanded = expandable && !collapsed.has(entry.path)
      rows.push({
        path: entry.path,
        name: entry.name,
        kind: entry.kind,
        depth,
        expandable,
        expanded
      })
      if (expanded) walk(entry.path, depth + 1)
    }
  }
  walk(root, 0)
  return rows
}
