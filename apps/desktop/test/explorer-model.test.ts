import { describe, expect, it } from 'vitest'
import type { FsEntry } from '@gitreedesk/shared'
import {
  ancestorsWithin,
  repoAncestorDirs,
  searchCollapsibleDirs,
  searchRows,
  sortEntries,
  visibleRows
} from '../src/renderer/src/tree/explorer-model'

const entry = (name: string, kind: FsEntry['kind'], dir = '/ws'): FsEntry => ({
  name,
  kind,
  path: `${dir}/${name}`
})

describe('sortEntries', () => {
  it('puts folders first and sorts names with the collator', () => {
    const entries = [
      entry('zeta.txt', 'file'),
      entry('docs', 'dir'),
      entry('alpha.txt', 'file'),
      entry('lib', 'dir'),
      entry('link', 'symlink')
    ]
    const sorted = sortEntries(entries, new Intl.Collator('en'))
    expect(sorted.map((item) => item.name)).toEqual(['docs', 'lib', 'alpha.txt', 'link', 'zeta.txt'])
  })

  it('sorts numbers naturally', () => {
    const entries = [entry('file10.md', 'file'), entry('file2.md', 'file')]
    const sorted = sortEntries(entries, new Intl.Collator('en', { numeric: true }))
    expect(sorted.map((item) => item.name)).toEqual(['file2.md', 'file10.md'])
  })
})

describe('visibleRows', () => {
  const collator = new Intl.Collator('en')
  const children = new Map<string, readonly FsEntry[]>([
    ['/ws', [entry('src', 'dir'), entry('README.md', 'file')]],
    ['/ws/src', [entry('index.ts', 'file'), entry('lib', 'dir', '/ws/src')]],
    ['/ws/src/lib', [entry('util.ts', 'file', '/ws/src/lib')]]
  ])

  it('lists only the root children when nothing is expanded', () => {
    const rows = visibleRows('/ws', children, new Set(), collator)
    expect(rows.map((row) => `${row.depth}:${row.name}`)).toEqual(['0:src', '0:README.md'])
    expect(rows[0]?.expandable).toBe(true)
    expect(rows[1]?.expandable).toBe(false)
  })

  it('walks expanded folders depth-first in display order', () => {
    const expanded = new Set(['/ws/src', '/ws/src/lib'])
    const rows = visibleRows('/ws', children, expanded, collator)
    expect(rows.map((row) => `${row.depth}:${row.name}`)).toEqual([
      '0:src',
      '1:lib',
      '2:util.ts',
      '1:index.ts',
      '0:README.md'
    ])
    expect(rows[0]?.expanded).toBe(true)
  })

  it('never expands symlinks even when the path is in the expanded set', () => {
    const withLink = new Map<string, readonly FsEntry[]>([
      ['/ws', [entry('linked', 'symlink')]],
      ['/ws/linked', [entry('target.ts', 'file', '/ws/linked')]]
    ])
    const rows = visibleRows('/ws', withLink, new Set(['/ws/linked']), collator)
    expect(rows.map((row) => row.name)).toEqual(['linked'])
    expect(rows[0]?.expandable).toBe(false)
  })
})

describe('ancestorsWithin', () => {
  it('lists ancestors from the root down to the parent', () => {
    expect(ancestorsWithin('/ws', '/ws/a/b/c.ts')).toEqual(['/ws/a', '/ws/a/b'])
    expect(ancestorsWithin('/ws', '/ws/a/b')).toEqual(['/ws/a'])
    expect(ancestorsWithin('/ws', '/ws/a')).toEqual([])
    expect(ancestorsWithin('/ws', '/other/a')).toEqual([])
  })
})

describe('repoAncestorDirs', () => {
  it('collects the folders above each checkout without the checkouts themselves', () => {
    expect(
      repoAncestorDirs('/ws', ['/ws/apps/web', '/ws/libs/ui/kit', '/ws/top'])
        .sort()
    ).toEqual(['/ws/apps', '/ws/libs', '/ws/libs/ui'])
  })

  it('ignores checkouts outside the root and empty roots', () => {
    expect(repoAncestorDirs('/ws', ['/other/apps/web', '/ws/top'])).toEqual([])
    expect(repoAncestorDirs('', ['/ws/apps/web'])).toEqual([])
  })
})

describe('searchRows', () => {
  const collator = new Intl.Collator('en')
  const children = new Map<string, readonly FsEntry[]>([
    ['/ws', [entry('src', 'dir'), entry('README.md', 'file'), entry('notes', 'dir')]],
    ['/ws/src', [entry('index.ts', 'file', '/ws/src')]]
  ])
  const labels = (rows: ReturnType<typeof searchRows>): string[] =>
    rows.map((row) => `${row.depth}:${row.name}`)

  it('returns loaded matches with their ancestor folders expanded', () => {
    const rows = searchRows('/ws', children, [], new Set(), 'index', collator)
    expect(labels(rows)).toEqual(['0:src', '1:index.ts'])
    expect(rows[0]).toMatchObject({ expandable: true, expanded: true })
    expect(rows[1]).toMatchObject({ expandable: false, expanded: false })
  })

  it('adds deep matches from disk and synthesizes their parent chain', () => {
    const found: FsEntry[] = [
      { name: 'config.yaml', path: '/ws/packages/app/config/config.yaml', kind: 'file' }
    ]
    const rows = searchRows('/ws', children, found, new Set(), 'config', collator)
    expect(labels(rows)).toEqual(['0:packages', '1:app', '2:config', '3:config.yaml'])
  })

  it('drops folders the user collapsed during the search without losing their siblings', () => {
    const found: FsEntry[] = [
      { name: 'config.yaml', path: '/ws/packages/app/config/config.yaml', kind: 'file' },
      { name: 'config.md', path: '/ws/docs/config.md', kind: 'file' }
    ]
    const rows = searchRows('/ws', children, found, new Set(['/ws/packages']), 'config', collator)
    expect(labels(rows)).toEqual(['0:docs', '1:config.md', '0:packages'])
    expect(rows[2]).toMatchObject({ expandable: true, expanded: false })
  })

  it('shows a matching folder as a plain row when nothing below it matches', () => {
    const rows = searchRows('/ws', children, [], new Set(), 'notes', collator)
    expect(labels(rows)).toEqual(['0:notes'])
    expect(rows[0]).toMatchObject({ expandable: false, expanded: false })
  })

  it('matches relative paths when the query contains a slash', () => {
    const rows = searchRows('/ws', children, [], new Set(), 'src/index', collator)
    expect(labels(rows)).toEqual(['0:src', '1:index.ts'])
  })

  it('returns nothing for an empty or whitespace-only query', () => {
    expect(searchRows('/ws', children, [], new Set(), '   ', collator)).toEqual([])
  })
})

describe('searchCollapsibleDirs', () => {
  const children = new Map<string, readonly FsEntry[]>([
    ['/ws', [entry('src', 'dir'), entry('README.md', 'file'), entry('notes', 'dir')]],
    ['/ws/src', [entry('index.ts', 'file', '/ws/src')]]
  ])

  it('lists every ancestor folder holding matching descendants, including deep matches', () => {
    const found: FsEntry[] = [
      { name: 'config.yaml', path: '/ws/packages/app/config/config.yaml', kind: 'file' },
      { name: 'config.md', path: '/ws/docs/config.md', kind: 'file' }
    ]
    expect(searchCollapsibleDirs('/ws', children, found, 'config').sort()).toEqual([
      '/ws/docs',
      '/ws/packages',
      '/ws/packages/app',
      '/ws/packages/app/config'
    ])
  })

  it('skips matching folders that have no matching descendants', () => {
    expect(searchCollapsibleDirs('/ws', children, [], 'notes')).toEqual([])
    expect(searchCollapsibleDirs('/ws', children, [], 'index')).toEqual(['/ws/src'])
  })

  it('folding every collapsible folder leaves only the top-level rows', () => {
    const found: FsEntry[] = [
      { name: 'config.yaml', path: '/ws/packages/app/config/config.yaml', kind: 'file' }
    ]
    const collapsible = new Set(searchCollapsibleDirs('/ws', children, found, 'config'))
    const rows = searchRows('/ws', children, found, collapsible, 'config', new Intl.Collator('en'))
    expect(rows.map((row) => row.name)).toEqual(['packages'])
    expect(rows[0]).toMatchObject({ expandable: true, expanded: false })
  })
})
