import { realpath } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { DiscoveryResult, DiscoveryStats, RepoRecord, RepoStatus, WorkspaceConfig } from '@gitreedesk/shared'
import { isRepoArchived } from '@gitreedesk/shared'
import type { GitPool } from '@gitreedesk/git-core'
import { loadWorkspaceConfig } from './config'
import { discoverRepositories } from './discovery'
import { mergeScopedRecords } from './incremental'
import { canonicalPath } from './paths'
import { WorkspaceRegistry, type RepoDiff } from './registry'
import { StatusScheduler, statusTargetFor, type StatusReason } from './scheduler'
import {
  parcelWatchBackend,
  WatcherService,
  type GitDirChangeBatch,
  type WatchBackend,
  type WatchScopeKind
} from './watcher'

const toPosix = (value: string): string => value.replace(/\\/g, '/')

/** Delay before retrying a scoped rescan whose candidate confirmation failed mid-creation. */
const CONFIRM_RETRY_MS = 500
const MAX_CONFIRM_RETRIES = 2
/**
 * Layered warm-up: the first background status read waits briefly so the cached tree can
 * paint and the renderer can report which repositories are actually visible; each
 * subsequent background read yields to interactive work before starting the next one.
 */
const WARM_BACKGROUND_DELAY_MS = 180
const WARM_BETWEEN_DELAY_MS = 20

interface WarmItem {
  record: RepoRecord
  urgent: boolean
}

export interface WorkspaceSessionOptions {
  root: string
  pool: GitPool
  /** Skips `workspace.json`; the given config wins. */
  config?: WorkspaceConfig
  /** `null` disables filesystem watching (tests, headless use); rescans stay available. */
  watchBackend?: WatchBackend | null
  /**
   * Records shown immediately on open (a cache-first open); the caller still runs a
   * full rescan so the tree converges on the live state. Empty or absent ⇒ the open
   * waits for discovery instead.
   */
  seedRecords?: readonly RepoRecord[]
  debounceMs?: number
  pollIntervalMs?: number
  treeWatchCap?: number
  /** Per-repo untracked listing mode for status reads; `undefined` keeps the default. */
  untrackedStrategy?: (record: RepoRecord) => 'no' | 'normal' | 'all' | undefined
  onStatus?: (key: string, status: RepoStatus) => void
  /** Per-read timing; `skipped` marks a fingerprint hit that avoided a git call. */
  onStatusRead?: (key: string, ms: number, skipped: boolean) => void
  onError?: (key: string, error: unknown) => void
  onReposChanged?: (diff: RepoDiff, records: RepoRecord[], stats?: DiscoveryStats) => void
  onIssues?: (issues: string[]) => void
  /** Raw working-tree change paths, for explorer invalidation. */
  onTreeChange?: (paths: readonly string[]) => void
  onDegraded?: (kind: WatchScopeKind, dir: string, degraded: boolean) => void
}

/**
 * Owns one open workspace: discovery and its incremental rescans, the repository
 * registry, the status scheduler, and filesystem watching. Filesystem events are
 * routed to scoped rescans (discovery) or debounced status refreshes (git dirs and
 * working trees the UI shows).
 */
export class WorkspaceSession {
  readonly #pool: GitPool
  readonly #options: WorkspaceSessionOptions
  readonly #scheduler: StatusScheduler
  #registry: WorkspaceRegistry | null = null
  #watcher: WatcherService | null = null
  #config: WorkspaceConfig | null = null
  #root = ''
  #queue: Promise<void> = Promise.resolve()
  #retryTimers = new Set<NodeJS.Timeout>()
  #retryPending = new Set<string>()
  #confirmRetries = new Map<string, number>()
  #opened = false
  #closed = false
  #warmQueue: WarmItem[] = []
  #warmKeys = new Set<string>()
  #warmRunning = false
  #warmTimer: NodeJS.Timeout | null = null

  constructor(options: WorkspaceSessionOptions) {
    this.#pool = options.pool
    this.#options = options
    this.#scheduler = new StatusScheduler({
      pool: options.pool,
      debounceMs: options.debounceMs,
      onStatus: (key, status) => options.onStatus?.(key, status),
      onRead: (key, ms, skipped) => options.onStatusRead?.(key, ms, skipped),
      onError: (key, error) => options.onError?.(key, error)
    })
  }

  get root(): string {
    return this.#root
  }

  get config(): WorkspaceConfig {
    if (this.#config === null) throw new Error('The workspace session is not open yet')
    return this.#config
  }

  get registry(): WorkspaceRegistry {
    if (this.#registry === null) throw new Error('The workspace session is not open yet')
    return this.#registry
  }

  get scheduler(): StatusScheduler {
    return this.#scheduler
  }

  async open(): Promise<DiscoveryResult> {
    if (this.#opened) throw new Error('The workspace session is already open')
    this.#opened = true

    const root = resolve(this.#options.root)
    this.#root = await realpath(root)
      .then(toPosix)
      .catch(() => toPosix(root))

    const loaded =
      this.#options.config === undefined
        ? await loadWorkspaceConfig(this.#root)
        : { config: this.#options.config, issues: [] as string[] }
    this.#config = loaded.config

    const seed = this.#options.seedRecords
    let result: DiscoveryResult
    if (seed !== undefined && seed.length > 0) {
      // Cache-first: reuse the previous session's records so the tree paints at once;
      // the caller follows up with a full rescan that converges on the live state.
      result = {
        repos: [...seed],
        stats: {
          dirsScanned: 0,
          candidates: 0,
          repos: seed.length,
          budgetExceeded: false,
          maxDepthReached: false
        },
        issues: []
      }
    } else {
      result = await discoverRepositories({ root: this.#root, config: loaded.config, pool: this.#pool })
    }

    if (loaded.issues.length > 0) this.#options.onIssues?.(loaded.issues)
    if (result.issues.length > 0) this.#options.onIssues?.(result.issues)

    this.#registry = new WorkspaceRegistry({ root: this.#root, config: loaded.config })
    this.#registry.replace(result.repos)

    const active = this.#activeRecords(result.repos)
    // Watching is not needed to paint the workspace; a large tree can take a while
    // to subscribe, so it starts in the background while statuses warm up.
    this.#startWatcher(loaded.config)
    this.#startLayeredWarmup(active)
    return result
  }

  /** Records that take part in status reads, watching and refreshes (archived ones are set aside). */
  #activeRecords(records: readonly RepoRecord[] = this.registry.all): RepoRecord[] {
    const config = this.#config
    if (config === null || config.archivedRepos.length === 0) return [...records]
    return records.filter((record) => !isRepoArchived(config, record.relPath))
  }

  #startWatcher(config: WorkspaceConfig): void {
    const backend = this.#options.watchBackend === undefined ? parcelWatchBackend : this.#options.watchBackend
    if (backend === null) return
    const watcher = new WatcherService({
      backend,
      root: this.#root,
      config,
      debounceMs: this.#options.debounceMs,
      pollIntervalMs: this.#options.pollIntervalMs,
      treeWatchCap: this.#options.treeWatchCap,
      onDiscoveryChange: (dirs) => void this.rescan(dirs),
      onGitDirChange: (batches, reason) => this.#refreshGitDirs(batches, reason),
      onTreeChange: (paths) => this.#refreshTree(paths),
      onDegraded: this.#options.onDegraded
    })
    this.#watcher = watcher
    void watcher.start().then(
      () => {
        if (this.#watcher !== watcher) return
        watcher.updateRepos(this.#activeRecords())
      },
      (error: unknown) => console.warn('[workspace] watcher failed to start', error)
    )
  }

  setConfig(config: WorkspaceConfig): void {
    this.#config = config
    this.#registry?.setConfig(config)
    this.#watcher?.setConfig(config)
    if (this.#registry !== null) this.#watcher?.updateRepos(this.#activeRecords())
  }

  /**
   * Applies a configuration edited while the workspace is open: archived repositories
   * stop being watched and lose their cached status, restored ones warm up again, and
   * an ignore-list change triggers a rescan so hidden repositories leave (or re-enter)
   * the registry.
   */
  async applyConfig(config: WorkspaceConfig): Promise<void> {
    if (!this.#opened) {
      this.setConfig(config)
      return
    }
    const previous = this.#config
    const ignoredChanged =
      previous === null ||
      previous.ignoredRepos.length !== config.ignoredRepos.length ||
      previous.ignoredRepos.some((pattern, index) => pattern !== config.ignoredRepos[index])
    const records = this.registry.all
    this.setConfig(config)
    this.#pruneWarmQueue()
    if (previous !== null) {
      for (const record of records) {
        const was = isRepoArchived(previous, record.relPath)
        const now = isRepoArchived(config, record.relPath)
        if (!was && now && record.gitDir !== '') this.#scheduler.forget(record.gitDir)
      }
      const restored = records.filter(
        (record) => isRepoArchived(previous, record.relPath) && !isRepoArchived(config, record.relPath)
      )
      if (restored.length > 0) void this.warmUp(restored)
    }
    if (ignoredChanged) await this.rescan()
  }

  /**
   * Re-runs discovery, either fully (`undefined`) or scoped to the given directories.
   * Full rescans resolve with the fresh discovery result; scoped ones return null.
   */
  rescan(dirs?: readonly string[]): Promise<DiscoveryResult | null> {
    if (!this.#opened) throw new Error('The workspace session is not open yet')
    return this.#enqueue(() => this.#rescanNow(dirs))
  }

  async warmUp(records?: readonly RepoRecord[]): Promise<void> {
    const targets = this.#activeRecords(records ?? this.registry.all)
    await Promise.allSettled(targets.map((record) => this.#requestStatus(record, 'warmup')))
  }

  /**
   * Promotes repositories the UI is showing (visible rows or expanded folders) to the
   * front of the warm-up queue. Repositories already read in this session are skipped;
   * watcher events keep their status fresh afterwards.
   */
  focusRepos(gitDirs: readonly string[]): void {
    if (!this.#opened || this.#closed || gitDirs.length === 0) return
    const active = this.#activeRecords()
    const byGitDir = new Map<string, RepoRecord>()
    for (const record of active) {
      if (record.gitDir.length > 0) byGitDir.set(record.gitDir, record)
    }

    const urgent: RepoRecord[] = []
    const urgentKeys = new Set<string>()
    for (const gitDir of gitDirs) {
      if (urgentKeys.has(gitDir)) continue
      const record = byGitDir.get(gitDir)
      if (record === undefined || this.#scheduler.getCached(gitDir) !== null) continue
      urgentKeys.add(gitDir)
      urgent.push(record)
    }
    if (urgent.length === 0) return

    // Drop matching background entries first so a newly visible repo is never queued twice.
    this.#warmQueue = this.#warmQueue.filter((item) => !urgentKeys.has(item.record.gitDir))
    for (const key of urgentKeys) this.#warmKeys.add(key)
    this.#warmQueue.unshift(...urgent.map((record) => ({ record, urgent: true })))
    this.#kickWarm()
  }

  /** Fallback polling cadence for degraded watch scopes; applies to future retries. */
  setPollIntervalMs(ms: number): void {
    this.#watcher?.setPollIntervalMs(ms)
  }

  /** Live watch scope counts; zeroes once the watcher is stopped. */
  watcherStats(): { scopes: number; subscribed: number; degraded: number } {
    return this.#watcher?.stats() ?? { scopes: 0, subscribed: 0, degraded: 0 }
  }

  /**
   * Watches a directory the UI currently shows. The path is canonicalized first: the
   * registry spells every checkout with its realpath, so a subscription made on some
   * other spelling (a Windows 8.3 temp path, a symlinked folder) would report events
   * the owner lookup can never match.
   */
  async watchDirectory(dir: string): Promise<void> {
    const watcher = this.#watcher
    if (watcher === null) return
    watcher.watchTree(await canonicalPath(resolve(dir)))
  }

  /** Releases the watch for a collapsed directory; the path canonicalizes the same way. */
  async unwatchDirectory(dir: string): Promise<void> {
    const watcher = this.#watcher
    if (watcher === null) return
    watcher.unwatchTree(await canonicalPath(resolve(dir)))
  }

  async close(): Promise<void> {
    if (this.#closed) return
    this.#closed = true
    if (this.#warmTimer !== null) clearTimeout(this.#warmTimer)
    this.#warmTimer = null
    this.#warmQueue = []
    this.#warmKeys.clear()
    for (const timer of this.#retryTimers) clearTimeout(timer)
    this.#retryTimers.clear()
    const watcher = this.#watcher
    this.#watcher = null
    if (watcher !== null) await watcher.stop()
    this.#scheduler.dispose()
  }

  #enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(task, task)
    this.#queue = run.then(
      () => undefined,
      () => undefined
    )
    return run
  }

  async #rescanNow(dirs?: readonly string[]): Promise<DiscoveryResult | null> {
    if (this.#closed) return null
    const registry = this.registry
    const config = this.config

    if (dirs === undefined) {
      const result = await discoverRepositories({ root: this.#root, config, pool: this.#pool })
      if (result.issues.length > 0) this.#options.onIssues?.(result.issues)
      this.#applyRecords(result.repos, result.stats)
      return result
    }

    let records = registry.all
    for (const dir of dirs) {
      const scope = await this.#scopeDirFor(dir)
      const result = await discoverRepositories({ root: this.#root, config, pool: this.#pool, scope })
      if (result.issues.length > 0) this.#options.onIssues?.(result.issues)
      // A candidate that failed confirmation may have been caught mid-creation (a
      // repository is registered moments after its directory appears); retry a few times.
      if (result.repos.length === 0 && result.issues.length > 0) this.#scheduleConfirmRetry(scope)
      else this.#confirmRetries.delete(scope)
      records = mergeScopedRecords(records, result.repos, scope)
    }
    this.#applyRecords(records)
    return null
  }

  async #scopeDirFor(dir: string): Promise<string> {
    // A directory deleted behind the app's back has no real path of its own, but the
    // records it owns are still spelled canonically — hence the ancestor fallback.
    return await canonicalPath(resolve(dir))
  }

  #scheduleConfirmRetry(scope: string): void {
    if (this.#retryPending.has(scope)) return
    const attempts = this.#confirmRetries.get(scope) ?? 0
    if (attempts >= MAX_CONFIRM_RETRIES) return

    this.#confirmRetries.set(scope, attempts + 1)
    this.#retryPending.add(scope)
    const timer = setTimeout(() => {
      this.#retryTimers.delete(timer)
      this.#retryPending.delete(scope)
      void this.rescan([scope])
    }, CONFIRM_RETRY_MS)
    this.#retryTimers.add(timer)
  }

  #applyRecords(next: readonly RepoRecord[], stats?: DiscoveryStats): void {
    const diff = this.registry.replace(next)
    for (const record of diff.removed) {
      this.#scheduler.forget(record.gitDir)
      this.#removeWarm([record.gitDir])
    }
    this.#pruneWarmQueue()
    this.#watcher?.updateRepos(this.#activeRecords())
    if (diff.added.length > 0 || diff.updated.length > 0) void this.warmUp([...diff.added, ...diff.updated])
    const changed = diff.added.length > 0 || diff.removed.length > 0 || diff.updated.length > 0
    // A full rescan reports even an unchanged result: its stats still refresh the UI.
    if (changed || stats !== undefined) {
      this.#options.onReposChanged?.(diff, this.registry.all, stats)
    }
  }

  #refreshGitDirs(batches: readonly GitDirChangeBatch[], reason: 'event' | 'poll'): void {
    // A degraded scope's poll is its only change signal: force a full read instead of
    // letting the git-dir fingerprint skip working-tree edits.
    const requestReason: StatusReason = reason === 'poll' ? 'fallback' : 'event'
    const records = this.#activeRecords()
    const targets = new Map<string, RepoRecord>()

    for (const batch of batches) {
      for (const record of records) {
        if (record.gitDir === '') continue
        const affected = batch.shared
          ? record.gitDir === batch.gitDir || record.commonDir === batch.gitDir
          : record.gitDir === batch.gitDir
        if (affected) targets.set(record.gitDir, record)
      }
    }

    for (const record of targets.values()) void this.#requestStatus(record, requestReason)
  }

  #refreshTree(paths: readonly string[]): void {
    this.#options.onTreeChange?.(paths)
    const records = this.#activeRecords()
    const seen = new Set<string>()

    for (const path of paths) {
      // Event paths are files; a degraded tree scope polls with its directory. Matching
      // the path itself covers both (a checkout root or anything beneath it).
      const entry = toPosix(path)
      const record = this.#ownerOf(entry, records)
      if (record === undefined || seen.has(record.gitDir)) continue
      seen.add(record.gitDir)
      void this.#requestStatus(record, 'event')
    }
  }

  #ownerOf(dirPosix: string, records: readonly RepoRecord[]): RepoRecord | undefined {
    let best: RepoRecord | undefined
    for (const record of records) {
      if (record.gitDir === '') continue
      if (dirPosix !== record.path && !dirPosix.startsWith(`${record.path}/`)) continue
      if (best === undefined || record.path.length > best.path.length) best = record
    }
    return best
  }

  /**
   * Queues every active repository for a slow background warm-up. Repositories the
   * renderer reports through {@link focusRepos} jump ahead of this queue and start at once,
   * so visible rows get their status first while the rest trickles in without saturating
   * the git pool.
   */
  #startLayeredWarmup(records: readonly RepoRecord[]): void {
    for (const record of records) {
      if (record.gitDir.length === 0 || this.#warmKeys.has(record.gitDir)) continue
      this.#warmKeys.add(record.gitDir)
      this.#warmQueue.push({ record, urgent: false })
    }
    if (this.#warmQueue.length === 0) return
    this.#warmTimer = setTimeout(() => {
      this.#warmTimer = null
      void this.#pumpWarm()
    }, WARM_BACKGROUND_DELAY_MS)
  }

  /** Cancels a pending background delay so urgent warm-up work starts immediately. */
  #kickWarm(): void {
    if (this.#warmTimer !== null) {
      clearTimeout(this.#warmTimer)
      this.#warmTimer = null
    }
    if (!this.#closed) void this.#pumpWarm()
  }

  async #pumpWarm(): Promise<void> {
    if (this.#warmRunning || this.#closed) return
    const next = this.#warmQueue.shift()
    if (next === undefined) return
    this.#warmKeys.delete(next.record.gitDir)

    if (!this.#isActive(next.record)) {
      void this.#pumpWarm()
      return
    }

    this.#warmRunning = true
    try {
      await this.#requestStatus(next.record, 'warmup')
    } finally {
      this.#warmRunning = false
    }
    if (this.#closed || this.#warmQueue.length === 0) return
    // Urgent work (a repository just scrolled into view) never waits behind the idle gap.
    if (this.#warmQueue[0]?.urgent === true) {
      void this.#pumpWarm()
      return
    }
    this.#warmTimer = setTimeout(() => {
      this.#warmTimer = null
      void this.#pumpWarm()
    }, WARM_BETWEEN_DELAY_MS)
  }

  #isActive(record: RepoRecord): boolean {
    const config = this.#config
    return config === null || !isRepoArchived(config, record.relPath)
  }

  #removeWarm(gitDirs: readonly string[]): void {
    const removed = new Set(gitDirs)
    if (removed.size === 0) return
    this.#warmQueue = this.#warmQueue.filter((item) => !removed.has(item.record.gitDir))
    for (const key of removed) this.#warmKeys.delete(key)
  }

  /** Drops queued work for repositories that became archived or disappeared. */
  #pruneWarmQueue(): void {
    const active = new Set(this.#activeRecords().map((record) => record.gitDir))
    const before = this.#warmQueue.length
    this.#warmQueue = this.#warmQueue.filter((item) => active.has(item.record.gitDir))
    if (this.#warmQueue.length !== before) {
      this.#warmKeys = new Set(this.#warmQueue.map((item) => item.record.gitDir))
    }
  }

  #requestStatus(record: RepoRecord, reason: StatusReason): Promise<RepoStatus | null> {
    if (record.gitDir === '') return Promise.resolve(null)
    const target = statusTargetFor(record)
    const untracked = this.#options.untrackedStrategy?.(record)
    if (untracked !== undefined) target.untracked = untracked
    return this.#scheduler.request(target, { reason }).catch(() => null)
  }
}
