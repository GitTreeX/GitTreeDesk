import { describe, expect, it } from 'vitest'
import type { TerminalSessionInfo } from '@gitreedesk/shared'
import { DEFAULT_TERMINAL_LAYOUT, sanitizeTerminalLayout } from '../src/renderer/src/lib/terminal'
import {
  buildTerminalTree,
  normalizeTerminalPath,
  terminalDirAncestors
} from '../src/renderer/src/lib/terminal-tree'

function session(id: string, cwd: string): TerminalSessionInfo {
  return {
    id,
    cwd,
    title: `Terminal ${id}`,
    profileId: 'pwsh',
    profileName: 'PowerShell',
    icon: null,
    color: null,
    quickName: null,
    running: true,
    exitCode: null
  }
}

describe('buildTerminalTree', () => {
  it('groups sessions by working directory and nests subfolders under the workspace root', () => {
    const sessions = [
      session('a', 'E:/Project/abrooka/GitTreeDesk'),
      session('b', 'E:/Project/abrooka/GitTreeDesk/apps/desktop'),
      session('c', 'E:/Project/abrooka/GitTreeDesk/apps/desktop'),
      session('d', 'E:/Project/abrooka/GitTreeDesk/apps/server')
    ]
    const roots = buildTerminalTree(sessions, 'E:/Project/abrooka/GitTreeDesk')
    expect(roots).toHaveLength(1)
    const root = roots[0]!
    expect(root.name).toBe('GitTreeDesk')
    expect(root.path).toBe('E:/Project/abrooka/GitTreeDesk')
    expect(root.sessions.map((entry) => entry.id)).toEqual(['a'])
    expect(root.total).toBe(4)

    const apps = root.dirs[0]!
    expect(apps.name).toBe('apps')
    expect(apps.sessions).toEqual([])
    expect(apps.dirs.map((dir) => dir.name)).toEqual(['desktop', 'server'])
    expect(apps.dirs[0]!.sessions.map((entry) => entry.id)).toEqual(['b', 'c'])
    expect(apps.dirs[0]!.total).toBe(2)
    expect(apps.dirs[1]!.total).toBe(1)
  })

  it('normalizes backslashes, drive letters and trailing slashes', () => {
    expect(normalizeTerminalPath('c:\\Work\\Repo\\')).toBe('C:/Work/Repo')
    expect(normalizeTerminalPath('C:/')).toBe('C:/')

    const roots = buildTerminalTree(
      [session('a', 'e:\\project\\repo\\src'), session('b', 'E:/project/repo/dist')],
      'E:\\project\\repo'
    )
    expect(roots.map((node) => node.name)).toEqual(['repo'])
    expect(roots[0]!.dirs.map((node) => node.name)).toEqual(['dist', 'src'])
  })

  it('keeps sessions outside the workspace under their own filesystem anchor', () => {
    const rootPath = '/home/me/project'
    const roots = buildTerminalTree(
      [session('in', '/home/me/project/web'), session('out', '/tmp/build')],
      rootPath
    )
    expect(roots.map((node) => node.name).sort()).toEqual(['/', 'project'])
    const workspace = roots.find((node) => node.name === 'project')!
    expect(workspace.sessions).toHaveLength(0)
    expect(workspace.dirs.map((node) => node.name)).toEqual(['web'])
    expect(workspace.dirs[0]!.sessions.map((entry) => entry.id)).toEqual(['in'])
    const filesystemRoot = roots.find((node) => node.name === '/')!
    expect(filesystemRoot.path).toBe('/')
    const tmp = filesystemRoot.dirs[0]!
    expect(tmp.path).toBe('/tmp')
    expect(tmp.sessions).toHaveLength(0)
    expect(tmp.dirs.map((node) => node.name)).toEqual(['build'])
    expect(tmp.dirs[0]!.sessions.map((entry) => entry.id)).toEqual(['out'])
  })

  it('returns an empty list when there are no sessions and orders folders naturally', () => {
    expect(buildTerminalTree([], '/work')).toEqual([])
    const roots = buildTerminalTree(
      [
        session('10', '/work/repo10'),
        session('2', '/work/repo2'),
        session('1', '/work/repo1')
      ],
      '/work'
    )
    expect(roots[0]!.dirs.map((node) => node.name)).toEqual(['repo1', 'repo2', 'repo10'])
  })
})

describe('terminalDirAncestors', () => {
  it('lists every folder from the anchor down to the cwd', () => {
    expect(terminalDirAncestors('E:/work/repo/apps/desktop', 'E:/work/repo')).toEqual([
      'E:/work/repo',
      'E:/work/repo/apps',
      'E:/work/repo/apps/desktop'
    ])
    expect(terminalDirAncestors('/tmp/a', '/work')).toEqual(['/', '/tmp', '/tmp/a'])
  })
})

describe('terminal layout preference', () => {
  it('defaults to the folder tree and only accepts known modes', () => {
    expect(DEFAULT_TERMINAL_LAYOUT).toBe('tree')
    expect(sanitizeTerminalLayout('tree')).toBe('tree')
    expect(sanitizeTerminalLayout('tabs')).toBe('tabs')
    expect(sanitizeTerminalLayout('grid')).toBeNull()
    expect(sanitizeTerminalLayout(null)).toBeNull()
  })
})