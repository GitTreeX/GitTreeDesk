import picomatch from 'picomatch'

const NOCASE = process.platform === 'win32'

/** Matches POSIX relative paths against glob patterns. Empty pattern lists match nothing. */
export function createPathMatcher(patterns: readonly string[]): (path: string) => boolean {
  if (patterns.length === 0) return () => false
  const isMatch = picomatch([...patterns], { dot: true, nocase: NOCASE })
  return (path: string) => isMatch(path)
}

/**
 * Subtree selector semantics: true when the path itself or any ancestor segment chain
 * matches one of the patterns. `backend/*` therefore also selects `backend/team/api`.
 */
export function matchesSubtree(patterns: readonly string[], path: string): boolean {
  const match = createPathMatcher(patterns)
  if (match(path)) return true

  const segments = path.split('/')
  for (let i = segments.length - 1; i > 0; i -= 1) {
    if (match(segments.slice(0, i).join('/'))) return true
  }
  return false
}

const GLOB_MAGIC = /[*?[\]{}()!+@]/

function normalizeScopePattern(raw: string): string {
  let pattern = raw.trim().replace(/\\/g, '/')
  while (pattern.startsWith('./')) pattern = pattern.slice(2)
  return pattern.replace(/\/+$/, '')
}

/**
 * Matcher for user-typed search scopes (include / exclude): a plain folder or file
 * path selects the entry itself and everything below it (`src` → `src/**`), while
 * a glob also selects everything under any directory it matches (`packages/*`
 * covers every file inside each package).
 */
export function createScopeMatcher(patterns: readonly string[]): (path: string) => boolean {
  const matchers: ((path: string) => boolean)[] = []
  for (const raw of patterns) {
    const pattern = normalizeScopePattern(raw)
    if (pattern.length === 0) continue
    if (!GLOB_MAGIC.test(pattern)) {
      const literal = NOCASE ? pattern.toLowerCase() : pattern
      matchers.push((path: string) => {
        const candidate = NOCASE ? path.toLowerCase() : path
        return candidate === literal || candidate.startsWith(`${literal}/`)
      })
      continue
    }
    const isMatch = picomatch(pattern, { dot: true, nocase: NOCASE })
    matchers.push((path: string) => {
      if (isMatch(path)) return true
      for (let slash = path.indexOf('/'); slash > 0; slash = path.indexOf('/', slash + 1)) {
        if (isMatch(path.slice(0, slash))) return true
      }
      return false
    })
  }
  return (path: string) => matchers.some((match) => match(path))
}
