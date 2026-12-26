import type { TerminalSessionInfo } from '@gitreedesk/shared'

/** Folder node of the terminal panel's directory tree. */
export interface TerminalDirNode {
  kind: 'dir'
  /** Normalized absolute path; also the collapse-state key. */
  path: string
  /** Short display name (workspace folder name, drive letter or `/`). */
  name: string
  /** Sessions whose working directory is exactly this folder. */
  sessions: TerminalSessionInfo[]
  /** Nested folders that contain at least one session. */
  dirs: TerminalDirNode[]
  /** Sessions anywhere in this subtree, including this folder. */
  total: number
}

interface MutableDirNode {
  path: string
  name: string
  sessions: TerminalSessionInfo[]
  dirs: Map<string, MutableDirNode>
}

interface ResolvedLocation {
  anchorPath: string
  anchorName: string
  segments: string[]
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

function isWindowsLike(path: string): boolean {
  return /^[A-Za-z]:\//.test(path) || path.startsWith('//')
}

function isRootPath(path: string): boolean {
  return path === '/' || /^[A-Za-z]:\/$/.test(path)
}

function normalizeDrive(path: string): string {
  if (!/^[a-z]:\//i.test(path)) return path
  return `${path.charAt(0).toUpperCase()}${path.slice(1)}`
}

/** Normalizes slashes and trailing slashes without resolving `..` against the filesystem. */
export function normalizeTerminalPath(raw: string): string {
  let path = raw.trim().replace(/\\/g, '/')
  if (path === '') return '/'
  const unc = path.startsWith('//')
  path = path.replace(/\/+/g, '/')
  if (unc) path = `/${path}`
  path = normalizeDrive(path)
  if (path.length > 1 && !isRootPath(path)) path = path.replace(/\/+$/, '')
  return path
}

function basename(path: string): string {
  if (path === '/') return '/'
  if (/^[A-Za-z]:\/$/.test(path)) return path.slice(0, 2)
  const trimmed = path.replace(/\/+$/, '')
  if (trimmed === '') return '/'
  if (trimmed.startsWith('//')) {
    const share = trimmed.slice(2).split('/').filter(Boolean)
    return share.length > 0 ? share[share.length - 1] ?? trimmed : trimmed
  }
  const index = trimmed.lastIndexOf('/')
  return index >= 0 ? trimmed.slice(index + 1) : trimmed
}

function splitAbsolute(path: string): ResolvedLocation {
  if (path === '/') return { anchorPath: '/', anchorName: '/', segments: [] }
  if (/^[A-Za-z]:\//.test(path)) {
    return {
      anchorPath: `${path.slice(0, 2)}/`,
      anchorName: path.slice(0, 2),
      segments: path.slice(3).split('/').filter(Boolean)
    }
  }
  if (path.startsWith('//')) {
    const parts = path.slice(2).split('/').filter(Boolean)
    const share = parts.slice(0, 2)
    const anchorPath = `//${share.join('/')}`
    return {
      anchorPath,
      anchorName: share[share.length - 1] ?? anchorPath,
      segments: parts.slice(2)
    }
  }
  return { anchorPath: '/', anchorName: '/', segments: path.split('/').filter(Boolean) }
}

function isSameOrInside(path: string, root: string): boolean {
  if (path === root) return true
  const prefix = root.endsWith('/') ? root : `${root}/`
  if (isWindowsLike(root)) return path.toLowerCase().startsWith(prefix.toLowerCase())
  return path.startsWith(prefix)
}

function resolveLocation(cwd: string, rootPath: string | null): ResolvedLocation {
  const normalizedCwd = normalizeTerminalPath(cwd)
  const normalizedRoot = rootPath === null ? null : normalizeTerminalPath(rootPath)
  if (normalizedRoot !== null && normalizedRoot !== '' && isSameOrInside(normalizedCwd, normalizedRoot)) {
    const cut = normalizedRoot.length + (normalizedRoot.endsWith('/') ? 0 : 1)
    const rest = normalizedCwd === normalizedRoot ? '' : normalizedCwd.slice(cut)
    return {
      anchorPath: normalizedRoot,
      anchorName: basename(normalizedRoot),
      segments: rest.split('/').filter(Boolean)
    }
  }
  return splitAbsolute(normalizedCwd)
}

function joinPath(parent: string, child: string): string {
  return parent.endsWith('/') ? `${parent}${child}` : `${parent}/${child}`
}

function createNode(path: string, name: string): MutableDirNode {
  return { path, name, sessions: [], dirs: new Map() }
}

function insertSession(
  roots: Map<string, MutableDirNode>,
  location: ResolvedLocation,
  session: TerminalSessionInfo
): void {
  let node = roots.get(location.anchorPath)
  if (node === undefined) {
    node = createNode(location.anchorPath, location.anchorName)
    roots.set(location.anchorPath, node)
  }
  for (const segment of location.segments) {
    const childPath = joinPath(node.path, segment)
    let child = node.dirs.get(childPath)
    if (child === undefined) {
      child = createNode(childPath, segment)
      node.dirs.set(childPath, child)
    }
    node = child
  }
  node.sessions.push(session)
}

function finalize(node: MutableDirNode): TerminalDirNode {
  const dirs = [...node.dirs.values()]
    .map(finalize)
    .sort((a, b) => collator.compare(a.name, b.name))
  const total = node.sessions.length + dirs.reduce((sum, dir) => sum + dir.total, 0)
  return {
    kind: 'dir',
    path: node.path,
    name: node.name,
    sessions: node.sessions,
    dirs,
    total
  }
}

/**
 * Groups terminal sessions by working directory. Sessions inside the workspace root hang under
 * that folder as the top anchor; sessions elsewhere start from their filesystem anchor
 * (drive letter, UNC share or `/`). Empty ancestor folders are kept so the path structure stays
 * visible.
 */
export function buildTerminalTree(
  sessions: readonly TerminalSessionInfo[],
  rootPath: string | null
): TerminalDirNode[] {
  const roots = new Map<string, MutableDirNode>()
  for (const session of sessions) {
    insertSession(roots, resolveLocation(session.cwd, rootPath), session)
  }
  return [...roots.values()]
    .map(finalize)
    .sort((a, b) => collator.compare(a.name, b.name))
}

/** Directory paths from the anchor down to `cwd`, used to auto-expand a session's branch. */
export function terminalDirAncestors(cwd: string, rootPath: string | null): string[] {
  const location = resolveLocation(cwd, rootPath)
  const result = [location.anchorPath]
  let path = location.anchorPath
  for (const segment of location.segments) {
    path = joinPath(path, segment)
    result.push(path)
  }
  return result
}