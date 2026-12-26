import type { CommitInfo } from '@gitreedesk/shared'
import { readUpstreamMarks } from './graph'
import { logCommits } from './log'
import { runGit } from './run'

export interface OutgoingCommitsOptions {
  repoPath: string
  /** Newest unpushed commits to return; the total count is always exact. */
  limit?: number
  signal?: AbortSignal
}

export interface OutgoingCommitsResult {
  upstream: string | null
  total: number
  commits: CommitInfo[]
}

/**
 * Local commits on HEAD that are not reachable from the current branch's upstream.
 * Branches without an upstream have no unpushed set yet — publishing needs a remote first.
 */
export async function readOutgoingCommits(
  options: OutgoingCommitsOptions
): Promise<OutgoingCommitsResult> {
  const marks = await readUpstreamMarks({ repoPath: options.repoPath, signal: options.signal })
  if (marks.upstream === null) return { upstream: null, total: 0, commits: [] }
  const range = `${marks.upstream}..HEAD`
  const count = await runGit(['rev-list', '--count', range], {
    cwd: options.repoPath,
    signal: options.signal
  })
  const parsed = count.code === 0 ? Number.parseInt(count.stdout.trim(), 10) : Number.NaN
  const total = Number.isFinite(parsed) ? parsed : marks.outgoing.length
  if (total === 0) return { upstream: marks.upstream, total: 0, commits: [] }
  const page = await logCommits({
    repoPath: options.repoPath,
    revs: [range],
    maxCount: options.limit ?? 20,
    signal: options.signal
  })
  return { upstream: marks.upstream, total: Math.max(total, page.commits.length), commits: page.commits }
}