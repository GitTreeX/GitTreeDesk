import { describe, expect, it } from 'vitest'
import {
  compileIgnoredPatterns,
  filterStatusByIgnored,
  normalizeIgnoredPattern,
  type RepoStatus
} from '../src'

function status(overrides: Partial<RepoStatus> = {}): RepoStatus {
  return {
    head: { ref: 'main', detached: false, sha: 'abc' },
    upstream: null,
    staged: [],
    unstaged: [],
    untracked: [],
    conflicted: [],
    operation: 'none',
    stashCount: 0,
    submodulesPresent: false,
    ...overrides
  }
}

describe('normalizeIgnoredPattern', () => {
  it('trims, normalizes separators and strips wrapping slashes', () => {
    expect(normalizeIgnoredPattern('  .env ')).toBe('.env')
    expect(normalizeIgnoredPattern('./notes/')).toBe('notes')
    expect(normalizeIgnoredPattern('/scratch//')).toBe('scratch')
    expect(normalizeIgnoredPattern('dir\\file.txt')).toBe('dir/file.txt')
    expect(normalizeIgnoredPattern('   ')).toBeNull()
  })
})

describe('compileIgnoredPatterns', () => {
  it('matches exact paths, directories and everything beneath them', () => {
    const matches = compileIgnoredPatterns(['.env', 'notes/', 'scratch/private.md'])
    expect(matches('.env')).toBe(true)
    expect(matches('packages/api/.env')).toBe(false)
    expect(matches('notes')).toBe(true)
    expect(matches('notes/')).toBe(true)
    expect(matches('notes/todo.md')).toBe(true)
    expect(matches('notes/sub/deep.md')).toBe(true)
    expect(matches('notebook/todo.md')).toBe(false)
    expect(matches('scratch/private.md')).toBe(true)
    expect(matches('scratch/private.md.bak')).toBe(false)
  })

  it('supports single-segment, globstar and single-character wildcards', () => {
    const matches = compileIgnoredPatterns(['*.local.md', '**/generated/**', 'tmp?.txt'])
    expect(matches('a.local.md')).toBe(true)
    expect(matches('sub/a.local.md')).toBe(false)
    expect(matches('generated/a.ts')).toBe(true)
    expect(matches('packages/web/generated/a.ts')).toBe(true)
    expect(matches('tmp1.txt')).toBe(true)
    expect(matches('tmp12.txt')).toBe(false)
  })

  it('returns a predicate that never matches for empty pattern lists', () => {
    const matches = compileIgnoredPatterns([])
    expect(matches('anything')).toBe(false)
  })
})

describe('filterStatusByIgnored', () => {
  it('drops ignored changes, including rename origins, and keeps conflicts', () => {
    const raw = status({
      staged: [
        { path: '.env', kind: 'modified' },
        { path: 'src/new.ts', origPath: 'src/old.ts', kind: 'renamed' }
      ],
      unstaged: [{ path: 'notes/todo.md', kind: 'modified' }],
      untracked: ['.env.local', 'todo-1.md', 'src/app.ts'],
      conflicted: [{ path: 'src/conflict.ts', kind: 'conflict', sides: [] } as never]
    })
    const filtered = filterStatusByIgnored(raw, ['.env', 'notes/', 'todo-*.md', 'src/old.ts'])
    expect(filtered.staged).toEqual([])
    expect(filtered.unstaged).toEqual([])
    expect(filtered.untracked).toEqual(['.env.local', 'src/app.ts'])
    expect(filtered.conflicted).toHaveLength(1)
  })

  it('returns the same object when nothing matches', () => {
    const raw = status({ untracked: ['readme.md'] })
    expect(filterStatusByIgnored(raw, ['.env'])).toBe(raw)
  })
})