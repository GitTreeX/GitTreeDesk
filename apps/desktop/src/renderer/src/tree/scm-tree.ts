import type { ScmGroup, ScmRow } from './scm-model'

/** How changed files are arranged inside each group of a repository section. */
export type ScmLayout = 'list' | 'tree'

export const DEFAULT_SCM_LAYOUT: ScmLayout = 'list'

/** Collapse key of a folder node inside a group. */
export function dirCollapseKey(sectionKey: string, group: ScmGroup, dirPath: string): string {
  return `dir:${sectionKey}:${group}:${dirPath}`
}

/** Every folder between a repository group root and `dirPath` (inclusive). */
export function ancestorDirCollapseKeys(
  sectionKey: string,
  group: ScmGroup,
  dirPath: string
): string[] {
  const keys: string[] = []
  const segments = dirPath.split('/').filter((segment) => segment.length > 0)
  let current = ''
  for (const segment of segments) {
    current = current === '' ? segment : `${current}/${segment}`
    keys.push(dirCollapseKey(sectionKey, group, current))
  }
  return keys
}

export interface ScmDirNode {
  kind: 'dir'
  key: string
  name: string
  /** Repository-relative folder path without trailing slash. */
  path: string
  depth: number
  /** Number of changed rows anywhere under this folder. */
  count: number
  collapsed: boolean
}

export interface ScmRowNode {
  kind: 'row'
  row: ScmRow
  depth: number
}

export type ScmFileNode = ScmDirNode | ScmRowNode

interface Bucket {
  dirs: Map<string, Bucket>
  rows: ScmRow[]
  count: number
}

function emptyBucket(): Bucket {
  return { dirs: new Map(), rows: [], count: 0 }
}

function byName(a: { name: string }, b: { name: string }): number {
  return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
}

/**
 * Arranges one group's rows as a folder tree: folders first (numeric-aware alphabetical),
 * then files. A collapsed folder keeps its node in the list but withholds its children.
 */
export function buildScmFileNodes(
  rows: readonly ScmRow[],
  options: {
    sectionKey: string
    group: ScmGroup
    isCollapsed: (key: string) => boolean
  }
): ScmFileNode[] {
  const root = emptyBucket()
  for (const row of rows) {
    const segments = row.dir.split('/').filter((segment) => segment.length > 0)
    let bucket = root
    let path = ''
    for (const segment of segments) {
      path = path === '' ? segment : `${path}/${segment}`
      let child = bucket.dirs.get(segment)
      if (child === undefined) {
        child = emptyBucket()
        bucket.dirs.set(segment, child)
      }
      bucket = child
    }
    bucket.rows.push(row)
  }

  const countRows = (bucket: Bucket): number => {
    let total = bucket.rows.length
    for (const child of bucket.dirs.values()) total += countRows(child)
    bucket.count = total
    return total
  }
  countRows(root)

  const nodes: ScmFileNode[] = []
  const emit = (bucket: Bucket, depth: number, dirPath: string): void => {
    const sortedDirs = [...bucket.dirs.entries()].sort(([a], [b]) =>
      byName({ name: a }, { name: b })
    )
    for (const [name, child] of sortedDirs) {
      const childPath = dirPath === '' ? name : `${dirPath}/${name}`
      const key = dirCollapseKey(options.sectionKey, options.group, childPath)
      const collapsed = options.isCollapsed(key)
      nodes.push({
        kind: 'dir',
        key,
        name,
        path: childPath,
        depth,
        count: child.count,
        collapsed
      })
      if (!collapsed) emit(child, depth + 1, childPath)
    }
    const sortedRows = [...bucket.rows].sort(
      (a, b) => byName(a, b) || a.path.localeCompare(b.path)
    )
    for (const row of sortedRows) nodes.push({ kind: 'row', row, depth })
  }
  emit(root, 0, '')
  return nodes
}