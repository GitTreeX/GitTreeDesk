import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GitPool, runGitOrThrow } from '@gitreedesk/git-core'
import { WorkspaceSession } from '../src/session'
import type { WatchBackend, WatchSubscription } from '../src/watcher'

const IDENTITY = ['-c', 'user.name=GitTreeDesk Test', '-c', 'user.email=test@gitreedesk.invalid']

let dirs: string[] = []
let pools: GitPool[] = []
let sessions: WorkspaceSession[] = []

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'gtd-open-'))
  dirs.push(dir)
  return dir
}

async function initRepo(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true })
  await runGitOrThrow([...IDENTITY, 'init', '-q', '-b', 'main'], { cwd: dir })
  await runGitOrThrow([...IDENTITY, 'commit', '-q', '--allow-empty', '-m', 'init'], { cwd: dir })
}

afterEach(async () => {
  for (const instance of sessions) await instance.close()
  sessions = []
  for (const pool of pools) pool.dispose()
  pools = []
  for (const dir of dirs) {
    for (let attempt = 0; ; attempt += 1) {
      try {
        await rm(dir, { recursive: true, force: true })
        break
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code
        if (attempt >= 9 || (code !== 'EBUSY' && code !== 'EPERM' && code !== 'ENOTEMPTY')) throw error
        await new Promise((resolve) => setTimeout(resolve, 200))
      }
    }
  }
  dirs = []
})

describe('WorkspaceSession.open with a slow watcher', () => {
  it('returns the tree without waiting for the root subscription, then attaches watches', async () => {
    const root = await tempDir()
    await initRepo(join(root, 'app'))

    let resolveSubscribe: ((subscription: WatchSubscription) => void) | null = null
    let subscribeCalls = 0
    const closeSpy = vi.fn(async () => undefined)
    const backend: WatchBackend = {
      subscribe: () => {
        subscribeCalls += 1
        return new Promise<WatchSubscription>((resolve) => {
          resolveSubscribe = resolve
        })
      }
    }
    const pool = new GitPool()
    pools.push(pool)
    const session = new WorkspaceSession({ root, pool, watchBackend: backend })
    sessions.push(session)

    const started = Date.now()
    const result = await session.open()
    expect(result.repos.map((record) => record.relPath)).toEqual(['app'])
    expect(Date.now() - started).toBeLessThan(2_000)
    expect(subscribeCalls).toBeGreaterThanOrEqual(1)
    expect(session.watcherStats().subscribed).toBe(0)

    expect(resolveSubscribe).not.toBeNull()
    resolveSubscribe!({ close: closeSpy })
    await vi.waitFor(() => expect(session.watcherStats().subscribed).toBeGreaterThanOrEqual(1))

    await session.close()
    // The root subscription may stay open during close if it never resolved, but a
    // resolved one must be released.
    expect(closeSpy).toHaveBeenCalled()
  })
})