import { describe, expect, it } from 'vitest'
import type { ScmRow } from '../src/renderer/src/tree/scm-model'
import {
  ancestorDirCollapseKeys,
  buildScmFileNodes,
  dirCollapseKey
} from '../src/renderer/src/tree/scm-tree'

function row(path: string, group: ScmRow['group'] = 'unstaged'): ScmRow {
  const trimmed = path.endsWith('/') ? path.slice(0, -1) : path
  const slash = trimmed.lastIndexOf('/')
  return {
    id: `${group}\u0000${path}`,
    group,
    kind: group === 'untracked' ? 'untracked' : 'modified',
    path,
    name: slash === -1 ? trimmed : trimmed.slice(slash + 1),
    dir: slash === -1 ? '' : trimmed.slice(0, slash),
    letter: group === 'untracked' ? 'U' : 'M'
  }
}

const options = { sectionKey: 'repo', group: 'unstaged' as const, isCollapsed: () => false }

describe('scm file tree', () => {
  it('nests files under folders, folders first and sorted naturally', () => {
    const nodes = buildScmFileNodes(
      [row('src/b.ts'), row('README.md'), row('src/a/x.ts'), row('src/a/v10.ts'), row('src/a/v2.ts')],
      options
    )
    expect(
      nodes.map((node) => (node.kind === 'dir' ? `d:${node.depth}:${node.path}:${node.count}` : `f:${node.depth}:${node.row.path}`))
    ).toEqual([
      'd:0:src:4',
      'd:1:src/a:3',
      'f:2:src/a/v2.ts',
      'f:2:src/a/v10.ts',
      'f:2:src/a/x.ts',
      'f:1:src/b.ts',
      'f:0:README.md'
    ])
  })

  it('withholds children of a collapsed folder but keeps the folder node', () => {
    const key = dirCollapseKey('repo', 'unstaged', 'src/a')
    const nodes = buildScmFileNodes([row('src/a/x.ts'), row('src/b.ts')], {
      ...options,
      isCollapsed: (candidate) => candidate === key
    })
    expect(nodes.map((node) => (node.kind === 'dir' ? node.path : node.row.path))).toEqual([
      'src',
      'src/a',
      'src/b.ts'
    ])
    expect(nodes.find((node) => node.kind === 'dir' && node.path === 'src/a')).toMatchObject({
      collapsed: true,
      count: 1
    })
  })

  it('renders rows relative to a folder treated as the tree root', () => {
    const nodes = buildScmFileNodes(
      [row('harmonyArkTS/cache/a.json', 'untracked'), row('harmonyArkTS/root.ts', 'untracked')],
      {
        sectionKey: 'repo\0harmonyArkTS/',
        group: 'ignored',
        isCollapsed: () => false,
        rootDir: 'harmonyArkTS'
      }
    )
    expect(
      nodes.map((node) => (node.kind === 'dir' ? `d:${node.depth}:${node.path}:${node.count}` : `f:${node.depth}:${node.row.name}`))
    ).toEqual(['d:0:cache:1', 'f:1:a.json', 'f:0:root.ts'])
  })

  it('keeps an untracked directory row as a leaf and lists ancestor keys', () => {
    const nodes = buildScmFileNodes([row('notes/todo/', 'untracked')], {
      sectionKey: 'repo',
      group: 'untracked',
      isCollapsed: () => false
    })
    expect(nodes.map((node) => (node.kind === 'dir' ? `d:${node.path}` : `f:${node.row.path}`))).toEqual([
      'd:notes',
      'f:notes/todo/'
    ])
    expect(ancestorDirCollapseKeys('repo', 'untracked', 'notes/todo')).toEqual([
      'dir:repo:untracked:notes',
      'dir:repo:untracked:notes/todo'
    ])
  })
})