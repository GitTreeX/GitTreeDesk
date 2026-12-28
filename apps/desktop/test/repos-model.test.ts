import { describe, expect, it } from 'vitest'
import type { RepoRecord, RepoStatus } from '@gitreedesk/shared'
import {
  buildReposTree,
  checkoutKey,
  fetchAllTargets,
  isAheadBehind,
  isDirty,
  isSubmoduleRecord,
  recordForPath,
  type RepoFilters,
  type ReposRow
} from '../src/renderer/src/tree/repos-model'
import { nextSelectable, seekSelectable } from '../src/renderer/src/tree/nav'

const NO_FILTERS: RepoFilters = { dirty: false, aheadBehind: false, worktrees: false, scope: 'all' }

function record(partial: Partial<RepoRecord> & { path: string }): RepoRecord {
  const id = partial.id ?? `${partial.path}/.git`
  const kind = partial.kind ?? 'repository'
  const name = partial.name ?? (partial.path.split('/').pop() ?? partial.path)
  return {
    id,
    root: '/ws',
    relPath: partial.relPath ?? partial.path.replace('/ws/', ''),
    path: partial.path,
    // A linked worktree shares the main checkout's id but has its own git dir.
    gitDir: partial.gitDir ?? (kind === 'worktree' ? `${id}/worktrees/${name}` : id),
    commonDir: partial.commonDir ?? id,
    kind,
    parentId: partial.parentId ?? null,
    name,
    external: partial.external ?? false,
    hasSubmodules: partial.hasSubmodules ?? false
  }
}

function status(partial: Partial<RepoStatus> = {}): RepoStatus {
  return {
    head: { ref: 'main', sha: 'a'.repeat(40), detached: false, unborn: false },
    upstream: null,
    staged: [],
    unstaged: [],
    untracked: [],
    conflicted: [],
    operation: 'none',
    stashCount: 0,
    submodulesPresent: false,
    ...partial
  }
}

const noStatus = (): RepoStatus | null => null

function summarize(rows: ReposRow[]): string[] {
  return rows.map((row) => {
    if (row.type === 'group') return `#${row.label}`
    if (row.type === 'pendingSubmodule') return `${'  '.repeat(row.depth)}~${row.name}`
    return `${'  '.repeat(row.node.depth)}${row.node.record.name}`
  })
}

const baseOptions = {
  showExternal: false,
  filters: NO_FILTERS,
  groups: null,
  statusFor: noStatus,
  isActive: () => true,
  expanded: null
} as const

describe('buildReposTree', () => {
  it('derives groups from the first path segment and leaves root repositories ungrouped', () => {
    const records = [
      record({ path: '/ws/api-server' }),
      record({ path: '/ws/backend/api' }),
      record({ path: '/ws/backend/worker' }),
      record({ path: '/ws/frontend/site' })
    ]
    expect(summarize(buildReposTree(records, baseOptions))).toEqual([
      'api-server',
      '#backend',
      'api',
      'worker',
      '#frontend',
      'site'
    ])
  })

  it('uses configured groups in configuration order', () => {
    const records = [
      record({ path: '/ws/backend/api' }),
      record({ path: '/ws/client/web' }),
      record({ path: '/ws/tools/cli' })
    ]
    const rows = buildReposTree(records, {
      ...baseOptions,
      groups: [
        { name: 'Apps', match: ['client/*'] },
        { name: 'Services', match: ['backend/*'] }
      ]
    })
    // Ungrouped checkouts render first, before any group header.
    expect(summarize(rows)).toEqual(['cli', '#Apps', 'web', '#Services', 'api'])
  })

  it('nests linked worktrees under the main checkout', () => {
    const main = record({ path: '/ws/app' })
    const worktree = record({
      path: '/ws/__worktree__/app_feat',
      id: main.id,
      parentId: main.id,
      kind: 'worktree'
    })
    const rows = buildReposTree([main, worktree], baseOptions)
    expect(summarize(rows)).toEqual(['app', '  app_feat'])
    const repos = rows.filter((row) => row.type === 'repo')
    expect(repos[0]?.node.hasWorktreeChildren).toBe(true)
    expect(repos[1]?.node.depth).toBe(1)
    expect(repos[1]?.node.isMain).toBe(false)
  })

  it('nests submodule checkouts and marks them', () => {
    const superproject = record({ path: '/ws/super', hasSubmodules: true })
    const submodule = record({
      path: '/ws/super/lib/dep',
      id: `${superproject.id}/modules/lib/dep`,
      parentId: superproject.id,
      commonDir: `${superproject.id}/modules/lib/dep`
    })
    const rows = buildReposTree([superproject, submodule], baseOptions)
    const repos = rows.filter((row) => row.type === 'repo')
    expect(repos).toHaveLength(2)
    expect(repos[1]?.node.isSubmodule).toBe(true)
    expect(repos[1]?.node.depth).toBe(1)
    expect(isSubmoduleRecord(submodule)).toBe(true)
  })

  it('lists uninitialized submodules as placeholder rows under their parent', () => {
    const superproject = record({ path: '/ws/super', hasSubmodules: true })
    const submodule = record({
      path: '/ws/super/lib/dep',
      id: `${superproject.id}/modules/lib/dep`,
      parentId: superproject.id,
      commonDir: `${superproject.id}/modules/lib/dep`
    })
    const pending = new Map([['/ws/super', [{ path: 'libs/missing', name: 'missing' }]]])
    const rows = buildReposTree([superproject, submodule], {
      ...baseOptions,
      pendingSubmodules: pending
    })
    expect(summarize(rows)).toEqual(['super', '  dep', '  ~missing'])
    const node = rows.find((row) => row.type === 'repo')?.node
    expect(node?.hasChildren).toBe(true)
    expect(node?.childCount).toBe(2)
    expect(rows.find((row) => row.type === 'pendingSubmodule')).toMatchObject({
      path: 'libs/missing',
      name: 'missing',
      depth: 1
    })
  })

  it('keeps placeholders expandable but hidden while the parent is collapsed', () => {
    const superproject = record({ path: '/ws/super', hasSubmodules: true })
    const pending = new Map([['/ws/super', [{ path: 'libs/missing', name: 'missing' }]]])
    const rows = buildReposTree([superproject], {
      ...baseOptions,
      expanded: new Set<string>(),
      pendingSubmodules: pending
    })
    expect(rows.filter((row) => row.type === 'pendingSubmodule')).toHaveLength(0)
    const node = rows.find((row) => row.type === 'repo')?.node
    expect(node?.hasChildren).toBe(true)
    expect(node?.expanded).toBe(false)
  })

  it('hides external worktrees unless enabled', () => {
    const main = record({ path: '/ws/app' })
    const external = record({
      path: '/elsewhere/app_hotfix',
      id: main.id,
      parentId: main.id,
      kind: 'worktree',
      external: true,
      relPath: '../app_hotfix'
    })
    const hidden = buildReposTree([main, external], baseOptions)
    expect(hidden.filter((row) => row.type === 'repo')).toHaveLength(1)
    const shown = buildReposTree([main, external], { ...baseOptions, showExternal: true })
    expect(shown.filter((row) => row.type === 'repo')).toHaveLength(2)
  })

  it('keeps hasChildren when collapsed but hides the children', () => {
    const main = record({ path: '/ws/app' })
    const worktree = record({
      path: '/ws/__worktree__/app_feat',
      id: main.id,
      parentId: main.id,
      kind: 'worktree'
    })
    const rows = buildReposTree([main, worktree], { ...baseOptions, expanded: new Set<string>() })
    const repos = rows.filter((row) => row.type === 'repo')
    expect(repos).toHaveLength(1)
    expect(repos[0]?.node.hasChildren).toBe(true)
    expect(repos[0]?.node.expanded).toBe(false)
  })

  it('filters on dirty, ahead/behind and worktrees with AND semantics', () => {
    const clean = record({ path: '/ws/clean' })
    const dirtyMain = record({ path: '/ws/dirty' })
    const dirtyWorktree = record({
      path: '/ws/__worktree__/dirty_feat',
      id: dirtyMain.id,
      parentId: dirtyMain.id,
      kind: 'worktree'
    })
    const synced = record({ path: '/ws/synced' })
    const statuses = new Map<string, RepoStatus>([
      [dirtyMain.gitDir, status({ unstaged: [{ path: 'a.ts', kind: 'modified' }] })],
      [dirtyWorktree.gitDir, status()],
      [synced.gitDir, status({ upstream: { ref: 'origin/main', ahead: 2, behind: 1 } })]
    ])
    const options = {
      ...baseOptions,
      statusFor: (candidate: RepoRecord) => statuses.get(candidate.gitDir) ?? null
    }

    expect(summarize(buildReposTree([clean, dirtyMain, dirtyWorktree, synced], {
      ...options,
      filters: { ...NO_FILTERS, dirty: true }
    }))).toEqual(['dirty'])

    expect(summarize(buildReposTree([clean, dirtyMain, dirtyWorktree, synced], {
      ...options,
      filters: { ...NO_FILTERS, aheadBehind: true }
    }))).toEqual(['synced'])

    expect(summarize(buildReposTree([clean, dirtyMain, dirtyWorktree, synced], {
      ...options,
      filters: { ...NO_FILTERS, worktrees: true }
    }))).toEqual(['dirty', '  dirty_feat'])

    expect(summarize(buildReposTree([clean, dirtyMain, dirtyWorktree, synced], {
      ...options,
      filters: { dirty: true, aheadBehind: false, worktrees: true, scope: 'all' }
    }))).toEqual(['dirty'])
  })

  it('applies the state filters to children nested inside a matched parent', () => {
    const root = record({ path: '/ws/towerta', name: 'towerta' })
    const cleanChild = record({ path: '/ws/towerta/clean', parentId: root.id })
    const dirtyChild = record({ path: '/ws/towerta/dirty', parentId: root.id })
    const syncedChild = record({ path: '/ws/towerta/synced', parentId: root.id })
    const worktreeChild = record({
      path: '/ws/towerta/__worktree__/feat',
      name: 'feat',
      id: cleanChild.id,
      parentId: cleanChild.id,
      kind: 'worktree'
    })
    const statuses = new Map<string, RepoStatus>([
      [root.gitDir, status({ unstaged: [{ path: 'README.md', kind: 'modified' }] })],
      [cleanChild.gitDir, status()],
      [dirtyChild.gitDir, status({ untracked: ['a.ts'] })],
      [syncedChild.gitDir, status({ upstream: { ref: 'origin/main', ahead: 1, behind: 0 } })]
    ])
    const records = [root, cleanChild, dirtyChild, syncedChild, worktreeChild]
    const options = {
      ...baseOptions,
      statusFor: (candidate: RepoRecord) => statuses.get(candidate.gitDir) ?? null
    }

    expect(summarize(buildReposTree(records, {
      ...options,
      filters: { ...NO_FILTERS, dirty: true }
    }))).toEqual(['towerta', '  dirty'])

    expect(summarize(buildReposTree(records, {
      ...options,
      filters: { ...NO_FILTERS, aheadBehind: true }
    }))).toEqual(['towerta', '  synced'])

    expect(summarize(buildReposTree(records, {
      ...options,
      filters: { ...NO_FILTERS, worktrees: true }
    }))).toEqual(['towerta', '  clean', '    feat'])
  })

  it('filters by active and disabled repositories', () => {
    const active = record({ path: '/ws/active' })
    const disabled = record({ path: '/ws/disabled' })
    const activeWorktree = record({
      path: '/ws/__worktree__/active_feat',
      id: active.id,
      parentId: active.id,
      kind: 'worktree'
    })
    const options = {
      ...baseOptions,
      isActive: (candidate: RepoRecord) =>
        candidate.path === active.path || candidate.path === activeWorktree.path
    }
    const records = [active, disabled, activeWorktree]

    expect(summarize(buildReposTree(records, {
      ...options,
      filters: { ...NO_FILTERS, scope: 'active' }
    }))).toEqual(['active', '  active_feat'])

    expect(summarize(buildReposTree(records, {
      ...options,
      filters: { ...NO_FILTERS, scope: 'disabled' }
    }))).toEqual(['disabled'])
  })
})

describe('status helpers', () => {
  it('detects dirty and ahead/behind states', () => {
    expect(isDirty(status())).toBe(false)
    expect(isDirty(status({ untracked: ['a.ts'] }))).toBe(true)
    expect(isDirty(status({ conflicted: [{ path: 'a.ts', code: 'UU' }] }))).toBe(true)
    expect(isAheadBehind(status())).toBe(false)
    expect(isAheadBehind(status({ upstream: { ref: 'origin/main', ahead: 0, behind: 3 } }))).toBe(true)
  })

  it('derives the SCM checkout key', () => {
    const withGitDir = record({ path: '/ws/app' })
    expect(checkoutKey(withGitDir)).toBe(withGitDir.gitDir)
    const unresolved = record({ path: '/ws/app', gitDir: '' })
    expect(checkoutKey(unresolved)).toBe('/ws/app')
  })
})

describe('buildReposTree query filter', () => {
  const records = [
    record({ path: '/ws/backend/api' }),
    record({ path: '/ws/backend/worker' }),
    record({ path: '/ws/frontend/site' })
  ]

  it('keeps only matching repositories under their group', () => {
    const rows = buildReposTree(records, { ...baseOptions, query: 'api' })
    expect(summarize(rows)).toEqual(['#backend', 'api'])
  })

  it('matches relative paths and ignores case', () => {
    const rows = buildReposTree(records, { ...baseOptions, query: 'BACKEND/' })
    expect(summarize(rows)).toEqual(['#backend', 'api', 'worker'])
  })

  it('keeps an ancestor repository when only its nested checkout matches', () => {
    const parent = record({ path: '/ws/project', name: 'project' })
    const sub = record({
      path: '/ws/project/vendor/lib',
      parentId: parent.id,
      id: `${parent.path}/.git/modules/vendor/lib`,
      relPath: 'project/vendor/lib'
    })
    const rows = buildReposTree([parent, sub], {
      ...baseOptions,
      expanded: new Set<string>(),
      query: 'lib'
    })
    expect(summarize(rows)).toEqual(['project', '  lib'])
  })

  it('returns no rows when nothing matches', () => {
    expect(buildReposTree(records, { ...baseOptions, query: 'zzz' })).toEqual([])
  })
})

describe('recordForPath', () => {
  it('picks the innermost checkout for paths inside a nested worktree', () => {
    const outer = record({ path: '/ws/towerta', name: 'towerta' })
    const nested = record({ path: '/ws/towerta/towerta-lib-core', name: 'towerta-lib-core' })
    const worktree = record({
      path: '/ws/towerta/workspace/agent/.git-worktree/towerta-lib-core-ui-state',
      name: 'towerta-lib-core-ui-state',
      kind: 'worktree',
      id: nested.id,
      parentId: nested.id
    })
    const records = [outer, nested, worktree]
    const file = `${worktree.path}/native/state.ts`

    expect(recordForPath(records, file)).toBe(worktree)
    expect(recordForPath(records, worktree.path)).toBe(worktree)
    expect(recordForPath(records, `${nested.path}/index.ts`)).toBe(nested)
    expect(recordForPath(records, `${outer.path}/README.md`)).toBe(outer)
    expect(recordForPath(records, '/ws/towerta-other/README.md')).toBeNull()
  })
})

describe('tree navigation', () => {
  const rows = [{ selectable: false }, { selectable: true }, { selectable: false }, { selectable: true }]
  const isSelectable = (row: (typeof rows)[number]): boolean => row.selectable

  it('steps over non-selectable rows', () => {
    expect(nextSelectable(rows, 1, 1, isSelectable)).toBe(3)
    expect(nextSelectable(rows, 3, -1, isSelectable)).toBe(1)
  })

  it('stays put at the edges', () => {
    expect(nextSelectable(rows, 3, 1, isSelectable)).toBe(3)
    expect(nextSelectable(rows, 1, -1, isSelectable)).toBe(1)
  })

  it('seeks the first selectable row from a position', () => {
    expect(seekSelectable(rows, 0, 1, isSelectable)).toBe(1)
    expect(seekSelectable(rows, 3, -1, isSelectable)).toBe(3)
    expect(seekSelectable([{ selectable: false }], 0, 1, isSelectable)).toBe(-1)
  })
})

describe('fetchAllTargets', () => {
  const config = { archivedRepos: ['legacy'], ignoredRepos: ['vendor'] }

  it('includes only active repositories', () => {
    const records = [
      record({ path: '/ws/api-server' }),
      record({ path: '/ws/legacy' }),
      record({ path: '/ws/vendor/lib' }),
      record({ path: '/ws/pending', gitDir: '' })
    ]
    expect(fetchAllTargets(records, config).map((entry) => entry.name)).toEqual(['api-server'])
  })

  it('matches archived and ignored patterns against nested paths', () => {
    const records = [
      record({ path: '/ws/group/legacy' }),
      record({ path: '/ws/vendor/nested/lib' }),
      record({ path: '/ws/group/app' })
    ]
    const scoped = { archivedRepos: ['group/legacy*'], ignoredRepos: ['vendor/**'] }
    expect(fetchAllTargets(records, scoped).map((entry) => entry.name)).toEqual(['app'])
  })

  it('fetches a shared repository once, preferring the main checkout', () => {
    const main = record({ path: '/ws/app', name: 'app' })
    const worktree = record({ path: '/ws/app-wt', name: 'app-wt', kind: 'worktree', id: main.id })
    expect(fetchAllTargets([worktree, main], config)).toEqual([main])
  })

  it('uses an active worktree when the main checkout is archived', () => {
    const main = record({ path: '/ws/legacy', name: 'legacy' })
    const worktree = record({ path: '/ws/legacy-wt', name: 'legacy-wt', kind: 'worktree', id: main.id })
    expect(fetchAllTargets([main, worktree], config)).toEqual([worktree])
  })

  it('treats every repository as active without workspace config', () => {
    const records = [record({ path: '/ws/a' }), record({ path: '/ws/b' })]
    expect(fetchAllTargets(records, null).map((entry) => entry.name)).toEqual(['a', 'b'])
  })
})
