/**
 * Keys workspace-scoped UI state in the global ui_state store. The root is hashed so
 * long paths (or non-ASCII paths) always fit the key length limit and never collide
 * with globally scoped keys.
 */
export function workspaceStateKey(root: string, name: string): string {
  let hash = 0x811c9dc5
  for (let index = 0; index < root.length; index += 1) {
    hash ^= root.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return `workspace.${(hash >>> 0).toString(16)}.${name}`
}

/** True when `path` is `root` itself or lives below it (accepts either slash style). */
export function isPathInsideRoot(path: string, root: string): boolean {
  if (root.length === 0) return false
  const normalize = (value: string): string => value.replace(/\\/g, '/').replace(/\/+$/, '')
  const normalizedRoot = normalize(root)
  const normalizedPath = normalize(path)
  return normalizedPath === normalizedRoot || normalizedPath.startsWith(`${normalizedRoot}/`)
}