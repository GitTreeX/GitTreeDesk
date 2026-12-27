import { describe, expect, it } from 'vitest'
import type { RepoRecord } from '@gitreedesk/shared'
import { compareTabId } from '../src/renderer/src/editor/compare'
import {
  commitTabId,
  fileTabId,
  graphTabId,
  type EditorTab
} from '../src/renderer/src/editor/tabs'
import {
  restoreEditorTabs,
  serializeEditorTabs
} from '../src/renderer/src/editor/tabs-storage'
import { workspaceStateKey } from '../src/renderer/src/lib/workspace-state'

function record(overrides: Partial<RepoRecord>): RepoRecord {
  return {
    id: 'repo-id',
    root: 'C:/work',
    relPath: 'app',
    path: 'C:/work/app',
    gitDir: 'C:/work/app/.git',
    commonDir: 'C:/work/app/.git',
    kind: 'checkout',
    parentId: null,
    name: 'app',
    external: false,
    hasSubmodules: false,
    ...overrides
  }
}

describe('workspaceStateKey', () => {
  it('is stable per root and differs across roots and names', () => {
    const first = workspaceStateKey('C:/work/alpha', 'editor.tabs')
    expect(first).toBe(workspaceStateKey('C:/work/alpha', 'editor.tabs'))
    expect(first).not.toBe(workspaceStateKey('C:/work/beta', 'editor.tabs'))
    expect(first).not.toBe(workspaceStateKey('C:/work/alpha', 'explorer.state'))
    expect(first.startsWith('workspace.')).toBe(true)
    expect(first.length).toBeLessThanOrEqual(512)
  })
})

describe('editor tab persistence', () => {
  const app = record({ relPath: 'app' })
  const lib = record({
    id: 'lib-id',
    relPath: 'libs/lib',
    path: 'C:/work/libs/lib',
    gitDir: 'C:/work/libs/lib/.git',
    commonDir: 'C:/work/libs/lib/.git',
    name: 'lib'
  })
  const records = [app, lib]
  const locateRepo = (absPath: string): { repo: { gitDir: string; repoPath: string; name: string }; relPath: string } | null => {
    let best: RepoRecord | null = null
    for (const candidate of records) {
      if (!absPath.startsWith(`${candidate.path}/`)) continue
      if (best === null || candidate.path.length > best.path.length) best = candidate
    }
    return best === null
      ? null
      : {
          repo: { gitDir: best.gitDir, repoPath: best.path, name: best.name },
          relPath: absPath.slice(best.path.length + 1)
        }
  }

  it('restores file, diff, compare, graph and singleton tabs and re-resolves owners', () => {
    const tabs: EditorTab[] = [
      {
        kind: 'file',
        id: fileTabId('C:/work/app/src/index.ts'),
        path: 'C:/work/app/src/index.ts',
        name: 'index.ts',
        line: 12,
        focusTicket: 4,
        repo: { gitDir: app.gitDir, repoPath: app.path, name: app.name },
        relPath: 'src/index.ts',
        view: 'file'
      },
      {
        kind: 'file',
        id: fileTabId('C:/work/app/src/diff.ts'),
        path: 'C:/work/app/src/diff.ts',
        name: 'diff.ts',
        line: undefined,
        focusTicket: 2,
        repo: { gitDir: app.gitDir, repoPath: app.path, name: app.name },
        relPath: 'src/diff.ts',
        view: 'diff',
        diff: {
          path: 'src/diff.ts',
          origPath: undefined,
          from: { kind: 'index' },
          to: { kind: 'worktree' }
        }
      },
      {
        kind: 'compare',
        id: compareTabId('C:/work/app/a.ts', 'C:/work/app/b.ts'),
        leftPath: 'C:/work/app/a.ts',
        rightPath: 'C:/work/app/b.ts'
      },
      {
        kind: 'graph',
        id: graphTabId(lib.gitDir),
        repo: { gitDir: lib.gitDir, repoPath: lib.path, name: lib.name }
      },
      { kind: 'settings', id: 'settings' },
      { kind: 'shortcuts', id: 'shortcuts' }
    ]
    const snapshot = serializeEditorTabs({
      tabs,
      activeId: fileTabId('C:/work/app/src/diff.ts'),
      previewId: fileTabId('C:/work/app/src/index.ts')
    })
    const restored = restoreEditorTabs(JSON.parse(JSON.stringify(snapshot)), records, locateRepo)
    expect(restored).not.toBeNull()
    expect(restored!.tabs.map((tab) => tab.kind)).toEqual([
      'file',
      'file',
      'compare',
      'graph',
      'settings',
      'shortcuts'
    ])
    const first = restored!.tabs[0]
    expect(first.kind).toBe('file')
    if (first.kind === 'file') {
      expect(first.focusTicket).toBe(0)
      expect(first.repo?.gitDir).toBe(app.gitDir)
      expect(first.relPath).toBe('src/index.ts')
      expect(first.line).toBe(12)
    }
    const diff = restored!.tabs[1]
    expect(diff.kind).toBe('file')
    if (diff.kind === 'file') {
      expect(diff.view).toBe('diff')
      expect(diff.diff?.from).toEqual({ kind: 'index' })
      expect(diff.diff?.to).toEqual({ kind: 'worktree' })
    }
    expect(restored!.activeId).toBe(fileTabId('C:/work/app/src/diff.ts'))
    expect(restored!.previewId).toBe(fileTabId('C:/work/app/src/index.ts'))
  })

  it('drops malformed or orphaned entries and repairs active/preview ids', () => {
    const restored = restoreEditorTabs(
      {
        version: 1,
        tabs: [
          null,
          { kind: 'graph', repo: { gitDir: 'C:/gone/.git' } },
          {
            kind: 'commit',
            repo: { gitDir: app.gitDir },
            sha: 'abc123',
            path: 'a.ts',
            subject: 'msg'
          },
          {
            kind: 'file',
            path: 'C:/work/libs/lib/src/x.ts',
            view: 'diff',
            diff: { path: 'src/x.ts', from: { kind: 'bogus' }, to: { kind: 'worktree' } }
          },
          { kind: 'settings' },
          { kind: 'settings' }
        ],
        activeId: 'missing-tab',
        previewId: 'also-missing'
      },
      records,
      locateRepo
    )
    expect(restored).not.toBeNull()
    expect(restored!.tabs.map((tab) => tab.kind)).toEqual(['commit', 'file', 'settings'])
    const file = restored!.tabs[1]
    expect(file.kind).toBe('file')
    if (file.kind === 'file') {
      // Invalid diff source falls back to the editable file view but keeps the file.
      expect(file.view).toBe('file')
      expect(file.diff).toBeUndefined()
      expect(file.repo?.gitDir).toBe(lib.gitDir)
    }
    expect(restored!.tabs[0].id).toBe(commitTabId(app.gitDir, 'abc123', 'a.ts'))
    expect(restored!.activeId).toBe('settings')
    expect(restored!.previewId).toBeNull()
  })

  it('rejects unknown storage versions', () => {
    expect(restoreEditorTabs({ version: 2, tabs: [] }, records, locateRepo)).toBeNull()
    expect(restoreEditorTabs(null, records, locateRepo)).toBeNull()
  })
})