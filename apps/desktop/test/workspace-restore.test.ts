import { realpathSync } from 'node:fs'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { GitPool } from '@gitreedesk/git-core'
import { WorkspaceService } from '../src/main/services/workspace-service'

const real = (path: string): string => realpathSync.native(path).replace(/\\/g, '/')

const dirs: string[] = []
const pools: GitPool[] = []
const services: WorkspaceService[] = []

async function tempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

function makeService(userDataDir: string): WorkspaceService {
  const pool = new GitPool()
  pools.push(pool)
  const instance = new WorkspaceService({
    userDataDir,
    pool,
    watchBackend: null,
    emit: () => {}
  })
  services.push(instance)
  return instance
}

afterEach(async () => {
  for (const instance of services) await instance.dispose().catch(() => {})
  services.length = 0
  for (const pool of pools) pool.dispose()
  pools.length = 0
  for (const dir of dirs) {
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
  dirs.length = 0
})

describe('WorkspaceService.restoreLast', () => {
  it('reattaches a live session and reopens the last workspace after a restart', async () => {
    const root = await tempDir('gtd-restore-root-')
    const userData = await tempDir('gtd-restore-data-')
    await mkdir(join(root, 'app'), { recursive: true })

    const first = makeService(userData)
    const opened = await first.open(root)
    expect(opened.root).toBe(real(root))

    const live = await first.restoreLast()
    expect(live.descriptor?.root).toBe(real(root))

    await first.dispose()
    const second = makeService(userData)
    const restored = await second.restoreLast()
    expect(restored.descriptor?.root).toBe(real(root))
    expect(restored.descriptor?.records.map((record) => record.relPath)).toEqual([])
  })

  it('forgets the saved workspace when the user closes it explicitly', async () => {
    const root = await tempDir('gtd-restore-close-root-')
    const userData = await tempDir('gtd-restore-close-data-')
    const first = makeService(userData)
    await first.open(root)
    await first.close()
    await first.dispose()

    const second = makeService(userData)
    expect((await second.restoreLast()).descriptor).toBeNull()
  })

  it('drops a saved workspace whose folder has disappeared', async () => {
    const root = await tempDir('gtd-restore-missing-root-')
    const userData = await tempDir('gtd-restore-missing-data-')
    const first = makeService(userData)
    await first.open(root)
    await first.dispose()
    await rm(root, { recursive: true, force: true })

    const second = makeService(userData)
    expect((await second.restoreLast()).descriptor).toBeNull()
    // The stale root is cleared so later launches do not retry it.
    expect((await second.restoreLast()).descriptor).toBeNull()
  })
})