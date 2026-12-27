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