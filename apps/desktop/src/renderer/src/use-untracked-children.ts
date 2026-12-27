import { useEffect, useRef, useState } from 'react'
import type { RepoRecord, RepoStatus, RepoStatusSnapshot } from '@gitreedesk/shared'
import { api } from './api'

/**
 * Resolves the files inside untracked directories that `git status` reports collapsed
 * (`dir/`), keyed by `<gitDir>\0<dirPath>`. Shared by the Source Control and Ignored
 * views so both can show the same folder hierarchy and preview the same files.
 */
export function useUntrackedChildren(
  records: readonly RepoRecord[],
  statuses: ReadonlyMap<string, RepoStatusSnapshot>
): ReadonlyMap<string, readonly string[]> {
  const [untrackedChildren, setUntrackedChildren] = useState<ReadonlyMap<string, readonly string[]>>(
    new Map()
  )
  const untrackedFetched = useRef(new Map<string, RepoStatus>())
  const untrackedPending = useRef(new Map<string, RepoStatus>())
  const statusesRef = useRef(statuses)
  statusesRef.current = statuses

  useEffect(() => {
    const fetched = untrackedFetched.current
    const pending = untrackedPending.current
    const active = new Set<string>()
    const jobs: Array<{ record: RepoRecord; status: RepoStatus; dirs: string[] }> = []
    for (const record of records) {
      if (record.gitDir === '') continue
      const status = statuses.get(record.gitDir)?.status
      if (status === undefined) continue
      const dirs = status.untracked.filter((path) => path.endsWith('/'))
      if (dirs.length === 0) continue
      const stale: string[] = []
      for (const dir of dirs) {
        const key = `${record.gitDir}\0${dir}`
        active.add(key)
        if (fetched.get(key) !== status && pending.get(key) !== status) stale.push(dir)
      }
      if (stale.length > 0) jobs.push({ record, status, dirs: stale })
    }
    for (const key of [...fetched.keys()]) if (!active.has(key)) fetched.delete(key)
    setUntrackedChildren((current) => {
      let changed = false
      const next = new Map(current)
      for (const key of [...next.keys()]) {
        if (active.has(key)) continue
        next.delete(key)
        changed = true
      }
      return changed ? next : current
    })
    for (const job of jobs) {
      const keys = job.dirs.map((dir) => `${job.record.gitDir}\0${dir}`)
      for (const key of keys) pending.set(key, job.status)
      void api
        .invoke('git:untrackedFiles', { gitDir: job.record.gitDir, dirs: job.dirs })
        .then((result) => {
          for (const key of keys) if (pending.get(key) === job.status) pending.delete(key)
          if (statusesRef.current.get(job.record.gitDir)?.status !== job.status) return
          for (const key of keys) fetched.set(key, job.status)
          setUntrackedChildren((current) => {
            let changed = false
            const next = new Map(current)
            for (const dir of job.dirs) {
              const key = `${job.record.gitDir}\0${dir}`
              const children = result.paths.filter((path) => path.startsWith(dir) && path !== dir)
              const previous = next.get(key)
              if (
                previous !== undefined &&
                previous.length === children.length &&
                previous.every((value, index) => value === children[index])
              ) {
                continue
              }
              next.set(key, children)
              changed = true
            }
            return changed ? next : current
          })
        })
        .catch(() => {
          for (const key of keys) if (pending.get(key) === job.status) pending.delete(key)
        })
    }
  }, [records, statuses])

  return untrackedChildren
}