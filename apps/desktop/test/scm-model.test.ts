import { describe, expect, it } from 'vitest'
import type { RepoRecord, RepoStatus } from '@gitreedesk/shared'
import {
  buildIgnoredModel,
  buildScmModel,
  countScmQuickFilters,
  DEFAULT_SCM_GROUPS,
  groupCollapseKey,
  repoCollapseKey,
  stagePathspecs,
  unstagePathspecs,
  UNTRACKED_PAGE,
  type ScmModelOptions,
  type ScmRow
} from '../src/renderer/src/tree/scm-model'

function record(partial: Partial<RepoRecord> & { path: string }): RepoRecord {
  const id = partial.id ?? `${partial.path}/.git`
  const kind = partial.kind ?? 'repository'
  const name = partial.name ?? (partial.path.split('/').pop() ?? partial.path)
  return {
    id,
    root: '/ws',
    relPath: partial.relPath ?? partial.path.replace('/ws/', ''),
    path: partial.path,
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

function options(overrides: Partial<ScmModelOptions> = {}): ScmModelOptions {
  return {
    records: [],
    statusFor: () => null,
    isSelected: () => true,
    onlySelected: true,
    groups: DEFAULT_SCM_GROUPS,
    ...overrides
  }
}

function pathsOf(row: ScmRow[] | undefined): string[] {
  return (row ?? []).map((entry) => entry.path)
}

describe('buildScmModel', () => {
  it('lists dirty repositories with group order conflicts, staged, unstaged, untracked', () => {
    const repo = record({ path: '/ws/app' })
    const model = buildScmModel(
      options({
        records: [repo],
        statusFor: () =>
          status({
            conflicted: [{ path: 'c.txt', code: 'UU' }],
            staged: [{ path: 'b.txt', kind: 'added' }],
            unstaged: [{ path: 'a.txt', kind: 'modified' }],
            untracked: ['notes/']
          })
      })
    )

    expect(model).toHaveLength(1)
    const section = model[0]
    expect(section?.record.path).toBe('/ws/app')
    expect(section?.groups.map((group) => group.group)).toEqual([
      'conflicts',
      'staged',
      'unstaged',
      'untracked'
    ])
    expect(section?.groups.map((group) => group.rows[0]?.letter)).toEqual(['!', 'A', 'M', 'U'])
    expect(section?.groups[3]?.rows[0]?.name).toBe('notes')
    expect(section?.groups[3]?.rows[0]?.path).toBe('notes/')
    expect(section?.groups[3]?.rows[0]?.dir).toBe('')
    expect(section?.groups[1]?.rows[0]?.kind).toBe('added')
  })

  it('expands a collapsed untracked directory into its files and folder path', () => {
    const repo = record({ path: '/ws/app' })
    const model = buildScmModel(
      options({
        records: [repo],
        statusFor: () =>
          status({
            untracked: ['.gitreedesk/', 'loose.txt']
          }),
        ignoredFor: () => ['.gitreedesk/private.log'],
        untrackedChildrenFor: (_record, dir) =>
          dir === '.gitreedesk/'
            ? ['.gitreedesk/workspace.json', '.gitreedesk/private.log']
            : undefined
      })
    )
    const section = model[0]
    expect(section?.counts.untracked).toBe(2)
    expect(pathsOf(section?.groups[0]?.rows)).toEqual(['.gitreedesk/workspace.json', 'loose.txt'])
    expect(section?.groups[0]?.rows[0]).toMatchObject({
      group: 'untracked',
      name: 'workspace.json',
      dir: '.gitreedesk',
      letter: 'U'
    })
  })

  it('hides clean repositories and keeps reproducibility of the checkout key', () => {
    const clean = record({ path: '/ws/lib' })
    const dirty = record({ path: '/ws/app' })
    const model = buildScmModel(
      options({
        records: [clean, dirty],
        statusFor: (target) => (target.path === '/ws/app' ? status({ untracked: ['x.txt'] }) : status())
      })
    )
    expect(model.map((section) => section.record.path)).toEqual(['/ws/app'])
    expect(model[0]?.key).toBe(dirty.gitDir)
  })

  it('filters by the Repos view selection unless an operation is unfinished', () => {
    const deselected = record({ path: '/ws/app' })
    const operating = record({ path: '/ws/backend' })
    const model = buildScmModel(
      options({
        records: [deselected, operating],
        isSelected: (key) => key !== deselected.gitDir,
        statusFor: (target) =>
          target.path === '/ws/app'
            ? status({ unstaged: [{ path: 'a.txt', kind: 'modified' }] })
            : status({ operation: 'merge', conflicted: [{ path: 'b.txt', code: 'UU' }] })
      })
    )
    expect(model.map((section) => section.record.path)).toEqual(['/ws/backend'])
    expect(model[0]?.operation).toBe('merge')
  })

  it('shows unfinished operations even without any pending change', () => {
    const repo = record({ path: '/ws/app' })
    const model = buildScmModel(
      options({
        records: [repo],
        statusFor: () => status({ operation: 'rebase' })
      })
    )
    expect(model).toHaveLength(1)
    expect(model[0]?.groups).toEqual([])
    expect(model[0]?.operation).toBe('rebase')
  })

  it('keeps a clean detached checkout listed regardless of the Repos selection filter', () => {
    const repo = record({ path: '/ws/app' })
    const model = buildScmModel(
      options({
        records: [repo],
        isSelected: () => false,
        statusFor: () =>
          status({ head: { ref: null, sha: 'c'.repeat(40), detached: true, unborn: false } })
      })
    )
    expect(model).toHaveLength(1)
    expect(model[0]?.groups).toEqual([])
    expect(model[0]?.operation).toBe('none')
  })

  it('drops hidden groups but counts every change', () => {
    const repo = record({ path: '/ws/app' })
    const model = buildScmModel(
      options({
        records: [repo],
        groups: { ...DEFAULT_SCM_GROUPS, untracked: false },
        statusFor: () =>
          status({
            staged: [{ path: 'b.txt', kind: 'modified' }],
            untracked: ['x.txt', 'y.txt']
          })
      })
    )
    expect(model[0]?.groups.map((group) => group.group)).toEqual(['staged'])
    expect(model[0]?.counts.untracked).toBe(2)
  })

  it('caps untracked rows and reports the remainder', () => {
    const repo = record({ path: '/ws/app' })
    const untracked = Array.from({ length: UNTRACKED_PAGE + 7 }, (_, index) => `f${index}.txt`)
    const model = buildScmModel(
      options({
        records: [repo],
        statusFor: () => status({ untracked })
      })
    )
    expect(model[0]?.groups[0]?.rows).toHaveLength(UNTRACKED_PAGE)
    expect(model[0]?.groups[0]?.hidden).toBe(7)
  })

  it('sorts repositories by relative path', () => {
    const records = [
      record({ path: '/ws/backend/worker', relPath: 'backend/worker' }),
      record({ path: '/ws/app', relPath: 'app' })
    ]
    const model = buildScmModel(
      options({
        records,
        statusFor: () => status({ untracked: ['x.txt'] })
      })
    )
    expect(model.map((section) => section.record.relPath)).toEqual(['app', 'backend/worker'])
  })
})

describe('collapse keys', () => {
  it('namespaces repository and group headers by checkout key', () => {
    expect(repoCollapseKey('/ws/app/.git')).toBe('repo:/ws/app/.git')
    expect(groupCollapseKey('/ws/app/.git', 'unstaged')).toBe('group:/ws/app/.git:unstaged')
  })
})

describe('pathspec helpers', () => {
  it('stagePathspecs skips staged rows and de-duplicates', () => {
    const rows: ScmRow[] = [
      { id: 'u\0a.txt', group: 'untracked', kind: 'untracked', path: 'a.txt', name: 'a.txt', dir: '', letter: 'U' },
      { id: 'w\0a.txt', group: 'unstaged', kind: 'modified', path: 'a.txt', name: 'a.txt', dir: '', letter: 'M' },
      { id: 's\0b.txt', group: 'staged', kind: 'modified', path: 'b.txt', name: 'b.txt', dir: '', letter: 'M' }
    ]
    expect(stagePathspecs(rows)).toEqual(['a.txt'])
  })

  it('unstagePathspecs includes both sides of a staged rename', () => {
    const rows: ScmRow[] = [
      {
        id: 's\0new.txt',
        group: 'staged',
        kind: 'renamed',
        path: 'new.txt',
        name: 'new.txt',
        dir: '',
        letter: 'R',
        origPath: 'old.txt'
      },
      { id: 'w\0a.txt', group: 'unstaged', kind: 'modified', path: 'a.txt', name: 'a.txt', dir: '', letter: 'M' }
    ]
    expect(unstagePathspecs(rows)).toEqual(['new.txt', 'old.txt'])
  })
})

describe('row reshape helpers via model', () => {
  it('splits nested paths into name and directory', () => {
    const repo = record({ path: '/ws/app' })
    const model = buildScmModel(
      options({
        records: [repo],
        statusFor: () => status({ unstaged: [{ path: 'content/中文 文档/笔记.md', kind: 'modified' }] })
      })
    )
    const row = model[0]?.groups[0]?.rows[0]
    expect(row?.name).toBe('笔记.md')
    expect(row?.dir).toBe('content/中文 文档')
  })
})

describe('ignored changes', () => {
  it('hides ignored paths from the change list', () => {
    const repo = record({ path: '/ws/app' })
    const model = buildScmModel(
      options({
        records: [repo],
        statusFor: () =>
          status({
            unstaged: [
              { path: '.env', kind: 'modified' },
              { path: 'src/a.ts', kind: 'modified' }
            ],
            untracked: ['todo-notes.md']
          }),
        ignoredFor: () => ['.env', 'todo-*.md']
      })
    )
    expect(model[0]?.groups.flatMap((group) => group.rows).map((row) => row.path)).toEqual(['src/a.ts'])
  })

  it('lists one entry per pattern with its matches and stale entries', () => {
    const repo = record({ path: '/ws/app' })
    const sections = buildIgnoredModel({
      records: [repo],
      statusFor: () => status({ unstaged: [{ path: '.env', kind: 'modified' }] }),
      ignoredFor: () => ['.env', 'gone.log']
    })
    expect(sections).toHaveLength(1)
    expect(sections[0]?.entries.map((entry) => [entry.pattern, entry.stale, entry.rows.map((row) => row.path)])).toEqual([
      ['.env', false, ['.env']],
      ['gone.log', true, []]
    ])
  })

  it('hides a whole ignored folder and lists its changes, expanding untracked folders', () => {
    const repo = record({ path: '/ws/app' })
    const statusFor = (): RepoStatus =>
      status({
        unstaged: [
          { path: 'harmonyArkTS/a.ts', kind: 'modified' },
          { path: 'harmonyArkTS/sub/b.ts', kind: 'modified' },
          { path: 'harmonyArkTS-old/c.ts', kind: 'modified' },
          { path: 'src/keep.ts', kind: 'modified' }
        ],
        untracked: ['dist/']
      })
    const untrackedChildrenFor = (_repo: RepoRecord, dirPath: string): readonly string[] | undefined =>
      dirPath === 'dist/' ? ['dist/a.js', 'dist/sub/b.js'] : undefined
    const ignoredFor = (): readonly string[] => ['harmonyArkTS/', 'dist/']

    const model = buildScmModel(
      options({ records: [repo], statusFor, ignoredFor, untrackedChildrenFor })
    )
    expect(model[0]?.groups.flatMap((group) => group.rows).map((row) => row.path)).toEqual([
      'harmonyArkTS-old/c.ts',
      'src/keep.ts'
    ])

    const sections = buildIgnoredModel({ records: [repo], statusFor, ignoredFor, untrackedChildrenFor })
    expect(
      sections[0]?.entries.map((entry) => [
        entry.pattern,
        entry.stale,
        entry.rows.map((row) => row.path)
      ])
    ).toEqual([
      ['harmonyArkTS/', false, ['harmonyArkTS/a.ts', 'harmonyArkTS/sub/b.ts']],
      ['dist/', false, ['dist/a.js', 'dist/sub/b.js']]
    ])
  })

  it('ignores a nested folder inside a collapsed untracked directory', () => {
    const repo = record({ path: '/ws/app' })
    const statusFor = (): RepoStatus => status({ untracked: ['sub/'] })
    const untrackedChildrenFor = (): readonly string[] => [
      'sub/keep.ts',
      'sub/drop/a.ts',
      'sub/drop/deep/b.ts'
    ]
    const ignoredFor = (): readonly string[] => ['sub/drop/']
    const base = options({ records: [repo], statusFor, ignoredFor, untrackedChildrenFor })

    const model = buildScmModel(base)
    expect(model[0]?.groups.flatMap((group) => group.rows).map((row) => row.path)).toEqual([
      'sub/keep.ts'
    ])

    const sections = buildIgnoredModel({ records: [repo], statusFor, ignoredFor, untrackedChildrenFor })
    expect(sections[0]?.entries[0]?.rows.map((row) => row.path)).toEqual([
      'sub/drop/a.ts',
      'sub/drop/deep/b.ts'
    ])

    const allIgnored = { ...base, ignoredFor: () => ['sub/'] }
    expect(buildScmModel(allIgnored)).toEqual([])
    expect(countScmQuickFilters(allIgnored).changes).toBe(0)
  })

  it('leaves archived repositories out of the change list and the ignored model', () => {
    const api = record({ path: '/ws/api' })
    const web = record({ path: '/ws/web' })
    const isArchived = (repo: RepoRecord): boolean => repo.relPath === 'web'
    const model = buildScmModel(
      options({
        records: [api, web],
        statusFor: () => status({ unstaged: [{ path: 'a.ts', kind: 'modified' }] }),
        isArchived
      })
    )
    expect(model.map((section) => section.record.relPath)).toEqual(['api'])

    const sections = buildIgnoredModel({
      records: [api, web],
      statusFor: () => status({ unstaged: [{ path: 'b.ts', kind: 'modified' }] }),
      ignoredFor: () => ['b.ts'],
      isArchived
    })
    expect(sections.map((section) => section.record.relPath)).toEqual(['api'])
  })
})

describe('buildScmModel quick filters and query', () => {
  const clean = record({ path: '/ws/clean' })
  const dirty = record({ path: '/ws/dirty' })
  const ahead = record({ path: '/ws/ahead' })
  const rebasing = record({ path: '/ws/rebasing', relPath: 'services/rebasing' })

  const statuses = new Map<string, RepoStatus>([
    ['clean', status()],
    ['dirty', status({ unstaged: [{ path: 'src/app.ts', kind: 'modified' }] })],
    ['ahead', status({ upstream: { ref: 'origin/main', ahead: 2, behind: 1 } })],
    [
      'rebasing',
      status({
        operation: 'rebase',
        staged: [{ path: 'README.md', kind: 'modified' }]
      })
    ]
  ])
  const statusFor = (repo: RepoRecord): RepoStatus | null => statuses.get(repo.name) ?? null

  it('keeps dirty, pinned and unpushed-ahead repositories in the default changes view', () => {
    const model = buildScmModel(
      options({ records: [clean, dirty, ahead, rebasing], statusFor, onlySelected: false })
    )
    expect(model.map((section) => section.record.name)).toEqual(['ahead', 'dirty', 'rebasing'])
  })

  it('shows only repositories with upstream ahead or behind commits', () => {
    const model = buildScmModel(
      options({
        records: [clean, dirty, ahead, rebasing],
        statusFor,
        onlySelected: false,
        quickFilter: 'aheadBehind'
      })
    )
    expect(model.map((section) => section.record.name)).toEqual(['ahead'])
    expect(model[0]?.groups).toEqual([])
  })

  it('shows only repositories with an unfinished operation or detached HEAD', () => {
    const model = buildScmModel(
      options({
        records: [clean, dirty, ahead, rebasing],
        statusFor,
        onlySelected: false,
        quickFilter: 'operation'
      })
    )
    expect(model.map((section) => section.record.name)).toEqual(['rebasing'])
  })

  it('lists every selected repository including clean ones under the all filter', () => {
    const all = buildScmModel(
      options({
        records: [clean, dirty, ahead, rebasing],
        statusFor,
        onlySelected: false,
        quickFilter: 'all'
      })
    )
    expect(all).toHaveLength(4)
    expect(all.map((section) => section.record.name).sort()).toEqual([
      'ahead',
      'clean',
      'dirty',
      'rebasing'
    ])

    const selected = buildScmModel(
      options({
        records: [clean, dirty, ahead, rebasing],
        statusFor,
        onlySelected: true,
        quickFilter: 'all',
        isSelected: (key) => key === ahead.gitDir
      })
    )
    expect(selected.map((section) => section.record.name)).toEqual(['ahead'])
  })

  it('matches repositories by name, path and changed file path', () => {
    const base = { records: [clean, dirty, ahead, rebasing], statusFor, onlySelected: false }
    const byRepo = buildScmModel(options({ ...base, query: 'DIRTY' }))
    expect(byRepo.map((section) => section.record.name)).toEqual(['dirty'])

    const byPath = buildScmModel(options({ ...base, query: 'services/' }))
    expect(byPath.map((section) => section.record.name)).toEqual(['rebasing'])

    const byFile = buildScmModel(options({ ...base, query: 'app.ts' }))
    expect(byFile.map((section) => section.record.name)).toEqual(['dirty'])

    const byStaged = buildScmModel(options({ ...base, quickFilter: 'all', query: 'readme' }))
    expect(byStaged.map((section) => section.record.name)).toEqual(['rebasing'])

    const none = buildScmModel(options({ ...base, query: 'missing-xyz' }))
    expect(none).toEqual([])
  })

  it('ignored-for-now patterns still keep matching rows out of the list', () => {
    const model = buildScmModel(
      options({
        records: [dirty],
        statusFor,
        onlySelected: false,
        ignoredFor: () => ['src/app.ts'],
        query: 'app.ts'
      })
    )
    expect(model).toEqual([])
  })
})

describe('countScmQuickFilters', () => {
  it('matches the section count each quick filter would build', () => {
    const dirty = record({ path: '/ws/app' })
    const ahead = record({ path: '/ws/backend' })
    const clean = record({ path: '/ws/lib' })
    const operating = record({ path: '/ws/ops' })
    const statuses = new Map<string, RepoStatus>([
      [
        dirty.gitDir,
        status({ staged: [{ path: 'src/app.ts', kind: 'modified' }] })
      ],
      [
        ahead.gitDir,
        status({
          upstream: { ref: 'origin/main', ahead: 2, behind: 1 },
          unstaged: [{ path: 'src/server.ts', kind: 'modified' }]
        })
      ],
      [clean.gitDir, status()],
      [
        operating.gitDir,
        status({ operation: 'rebase', head: { ref: 'main', sha: 'b'.repeat(40), detached: true, unborn: false } })
      ]
    ])
    const base: Omit<ScmModelOptions, 'quickFilter'> = {
      records: [dirty, ahead, clean, operating],
      statusFor: (target) => statuses.get(target.gitDir) ?? null,
      isSelected: () => true,
      onlySelected: false,
      groups: DEFAULT_SCM_GROUPS
    }

    const counts = countScmQuickFilters(base)
    for (const filter of ['changes', 'aheadBehind', 'operation', 'all'] as const) {
      expect(counts[filter]).toBe(buildScmModel({ ...base, quickFilter: filter }).length)
    }
    expect(counts).toEqual({ changes: 3, aheadBehind: 1, operation: 1, all: 4 })

    const scoped = countScmQuickFilters({
      ...base,
      onlySelected: true,
      isSelected: (key) => key !== dirty.gitDir
    })
    expect(scoped).toEqual({ changes: 2, aheadBehind: 1, operation: 1, all: 3 })

    const ignored = countScmQuickFilters({ ...base, ignoredFor: (target) => (target === dirty ? ['src/app.ts'] : []) })
    expect(ignored.changes).toBe(2)

    const searched = countScmQuickFilters({ ...base, query: 'lib' })
    expect(searched).toEqual({ changes: 0, aheadBehind: 0, operation: 0, all: 1 })
  })
})
