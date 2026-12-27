import { describe, expect, it } from 'vitest'
import {
  isInsideIgnoredRepo,
  isRepoArchived,
  isRepoIgnored,
  matchesRepoPattern,
  matchesRepoPatternExactly,
  normalizeRepoPattern,
  repoStateOf
} from '../src/repo-states'
import type { WorkspaceConfig } from '../src/workspace'

const config = (archivedRepos: string[], ignoredRepos: string[]): WorkspaceConfig => ({
  name: null,
  exclude: [],
  scan: { maxDepth: 8, maxEntries: 200_000, followSymlinks: false },
  groups: null,
  ignoredChanges: {},
  archivedRepos,
  ignoredRepos
})

describe('normalizeRepoPattern', () => {
  it('normalizes separators, leading ./ and slashes, and keeps globs', () => {
    expect(normalizeRepoPattern('  ./backend\\legacy/ ')).toBe('backend/legacy')
    expect(normalizeRepoPattern('/archive/**/')).toBe('archive/**')
    expect(normalizeRepoPattern('.')).toBe('.')
    expect(normalizeRepoPattern('   ')).toBeNull()
    expect(normalizeRepoPattern('/')).toBeNull()
  })
})

describe('matchesRepoPattern', () => {
  it('matches exact paths, single-segment wildcards and repositories nested under a match', () => {
    expect(matchesRepoPattern(['backend/legacy'], 'backend/legacy')).toBe(true)
    expect(matchesRepoPattern(['backend/legacy'], 'backend/legacy/sub')).toBe(true)
    expect(matchesRepoPattern(['backend/*'], 'backend/legacy')).toBe(true)
    expect(matchesRepoPattern(['backend/*'], 'backend/team/legacy')).toBe(true)
    expect(matchesRepoPattern(['backend/**'], 'backend/team/legacy')).toBe(true)
    expect(matchesRepoPattern(['backend/*'], 'frontend/legacy')).toBe(false)
  })

  it('matches case-insensitively and accepts dot for the root repository', () => {
    expect(matchesRepoPattern(['Backend/Legacy'], 'backend/legacy')).toBe(true)
    expect(matchesRepoPattern(['.'], '')).toBe(true)
    expect(matchesRepoPattern(['.'], 'backend/api')).toBe(false)
  })

  it('returns false for an empty pattern list', () => {
    expect(matchesRepoPattern([], 'backend/api')).toBe(false)
  })
})

describe('matchesRepoPatternExactly', () => {
  it('matches only the folder itself, not folders nested below it', () => {
    expect(matchesRepoPatternExactly(['GitTreeDesk/.fixtures'], 'GitTreeDesk/.fixtures')).toBe(true)
    expect(matchesRepoPatternExactly(['GitTreeDesk/.fixtures'], 'GitTreeDesk/.fixtures/acme')).toBe(false)
    expect(matchesRepoPatternExactly(['GitTreeDesk'], 'GitTreeDesk')).toBe(true)
    expect(matchesRepoPatternExactly(['GitTreeDesk'], 'GitTreeDesk/apps')).toBe(false)
  })

  it('supports globs, normalization and the root repository', () => {
    expect(matchesRepoPatternExactly(['backend/*'], 'backend/legacy')).toBe(true)
    expect(matchesRepoPatternExactly(['backend/*'], 'backend/legacy/sub')).toBe(false)
    expect(matchesRepoPatternExactly(['./GitTreeDesk/.fixtures/'], 'GitTreeDesk/.fixtures')).toBe(true)
    expect(matchesRepoPatternExactly(['.'], '')).toBe(true)
    expect(matchesRepoPatternExactly(['.'], 'backend')).toBe(false)
  })
})

describe('isInsideIgnoredRepo', () => {
  it('covers the directory itself and everything beneath it', () => {
    const patterns = ['archive/vendor']
    expect(isInsideIgnoredRepo(patterns, 'archive/vendor')).toBe(true)
    expect(isInsideIgnoredRepo(patterns, 'archive/vendor/tool')).toBe(true)
    expect(isInsideIgnoredRepo(patterns, 'archive')).toBe(false)
    expect(isInsideIgnoredRepo(patterns, 'archive/vendor2')).toBe(false)
  })
})

describe('repo state classification', () => {
  it('classifies active, archived and ignored repositories', () => {
    const cfg = config(['backend/*'], ['archive'])
    expect(repoStateOf(cfg, 'backend/api')).toBe('archived')
    expect(repoStateOf(cfg, 'frontend/site')).toBe('active')
    expect(repoStateOf(cfg, 'archive/old')).toBe('ignored')
    expect(isRepoArchived(cfg, 'archive/old')).toBe(false)
    expect(isRepoIgnored(cfg, 'archive/old')).toBe(true)
  })

  it('treats a missing config as active and lets ignored win over archived', () => {
    expect(repoStateOf(null, 'api')).toBe('active')
    expect(repoStateOf(config(['**'], ['api']), 'api')).toBe('ignored')
  })
})