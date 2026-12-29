import type { AppInfo, PerfStats } from './api'
import type { ConflictSide } from './conflicts'
import type {
  AutoStashReport,
  BackupRef,
  CommitDetails,
  CommitInfo,
  FileChange,
  FileHistoryEntry,
  GitRef,
  GraphStashEntry,
  HeadCommit,
  RemoteInfo,
  RemoteTag,
  RepoStatus,
  RepoWorktree,
  StashEntry,
  SubmoduleInfo
} from './git'
import type {
  TerminalHostFrame,
  TerminalResolutionInfo,
  TerminalSessionInfo
} from './terminal'
import type { UpdateSnapshot } from './update'
import type { DiscoveryStats, RepoRecord, WatchScopeKind, WorkspaceConfig } from './workspace'

export type SettingsScope = 'user' | 'workspace'

export interface RecentWorkspace {
  /** Normalized workspace root. */
  root: string
  name: string | null
  /** Epoch milliseconds; `null` for workspaces hidden from the recent list. */
  lastOpenedAt: number | null
}

/** Status of one checkout; the git dir is the stable key across worktrees. */
export interface RepoStatusSnapshot {
  gitDir: string
  status: RepoStatus
  /** Epoch milliseconds of the read that produced this status. */
  updatedAt: number
}

export interface WorkspaceDescriptor {
  /** Normalized (realpath, forward slashes) workspace root. */
  root: string
  config: WorkspaceConfig
  records: RepoRecord[]
  trusted: boolean
  /** Non-fatal discovery problems, newest batch. */
  issues: string[]
  stats: DiscoveryStats
  /** Cached statuses from an earlier session, so the UI can paint before the first refresh. */
  statuses: RepoStatusSnapshot[]
}

export interface WorkspaceOpenRequest {
  root: string
}

export interface WorkspaceRemoveRecentRequest {
  root: string
}

export interface WorkspaceRescanRequest {
  /** Absolute directories to rescan; omitted rescans the whole workspace. */
  dirs?: string[]
  /** Doubles the directory budget for this session before the full rescan. */
  raiseBudget?: boolean
}

export interface WorkspaceFocusReposRequest {
  /** Git dirs of repositories currently visible in the UI; they warm before the rest. */
  gitDirs: string[]
}

export interface WorkspaceRestoreResponse {
  /** The attached or reopened workspace, or null when there is nothing to restore. */
  descriptor: WorkspaceDescriptor | null
}

export interface WorkspaceSetIgnoredChangesRequest {
  /** Checkout relPath (workspace-relative POSIX; `''` for the root checkout). */
  repo: string
  /** Full pattern list for that checkout; an empty list removes the entry. */
  patterns: string[]
}

export interface GitStatusRequest {
  /** Checkout key: the record's git dir. */
  gitDir: string
  refresh?: boolean
}

export interface GitPathsRequest {
  /** Checkout key: the record's git dir. */
  gitDir: string
  /** Repo-relative paths (forward slashes) exactly as reported by status. */
  paths: string[]
}

export interface GitCheckoutRequest {
  /** Checkout key: the record's git dir. */
  gitDir: string
}

export interface GitIgnoreRequest {
  /** Checkout key: the record's git dir. */
  gitDir: string
  /** Repo-relative path of the untracked entry; a trailing slash marks a directory. */
  path: string
}

export interface GitUntrackedFilesRequest {
  /** Checkout key: the record's git dir. */
  gitDir: string
  /** Repo-relative untracked directories (trailing slash) to expand. */
  dirs: string[]
}

export interface GitUntrackedFilesResponse {
  /** Repo-relative untracked files under the requested directories. */
  paths: string[]
}

export interface FsWatchRequest {
  path: string
}

export type FsEntryKind = 'file' | 'dir' | 'symlink'

export interface FsEntry {
  name: string
  /** Absolute real path, forward slashes. */
  path: string
  kind: FsEntryKind
}

export interface FsReadDirRequest {
  path: string
}

export interface FsSearchRequest {
  /** Folder to search below (inside the workspace). */
  path: string
  /** Case-insensitive text matched against entry names (or relative paths when it contains `/`). */
  query: string
  /** Maximum number of matching entries returned. */
  limit?: number
}

export interface FsSearchResponse {
  entries: FsEntry[]
  /** True when the walk hit the entry or result limit before finishing. */
  truncated: boolean
}

export interface FsCreateRequest {
  parent: string
  name: string
  kind: 'file' | 'dir'
}

export interface FsRenameRequest {
  path: string
  newName: string
}

export interface FsDuplicateRequest {
  path: string
  /** Appended to the base name: `notes.md` → `notes-<suffix>.md`. */
  suffix: string
}

export interface FsPathRequest {
  path: string
}

export interface EditorOpenRequest {
  path: string
  line?: number
}

/** How an external tool launches: the OS shell action, the default handler, a GUI app or a CLI agent. */
export type ExternalToolKind = 'fileManager' | 'defaultApp' | 'gui' | 'cli'

export type ExternalToolTarget = 'file' | 'dir'

/** How a GUI tool accepts a line number alongside a path. */
export type ExternalToolLineStyle = 'goto' | 'lineFlag'

/** One locally detected application that can open a file or directory. */
export interface ExternalToolInfo {
  /** Stable id from the built-in catalog (e.g. `vscode`, `idea`, `codex`). */
  id: string
  name: string
  kind: ExternalToolKind
  /** Resolved executable path; empty for the built-in file manager and default app. */
  executable: string
  /** Fixed leading argv passed before the target path (e.g. macOS `open -na <app> --args`). */
  args: string[]
  /** Which kinds of paths the tool accepts. */
  targets: ExternalToolTarget[]
  lineStyle: ExternalToolLineStyle | null
}

export interface ExternalToolsListResponse {
  tools: ExternalToolInfo[]
}

export interface ExternalToolOpenRequest {
  toolId: string
  path: string
  line?: number
}

export interface ExternalToolOpenResponse {
  ok: boolean
  /** Terminal session started when the tool is a CLI agent. */
  session?: TerminalSessionInfo
}

export interface FsReadFileRequest {
  path: string
  /** Reads past the size cap after the user explicitly asked to open the file anyway. */
  allowLarge?: boolean
}

export type FsFileKind = 'text' | 'binary' | 'image' | 'tooLarge'

export interface FsReadFileResponse {
  exists: boolean
  kind: FsFileKind
  size: number
  mtimeMs: number
  text: string | null
  dataUrl: string | null
}

export interface FsStatResponse {
  exists: boolean
  kind: 'file' | 'dir' | 'other' | 'missing'
  size: number
  mtimeMs: number
}

export interface FsWriteFileRequest {
  path: string
  text: string
  /** Last known mtime; a mismatch fails the write so nothing is overwritten silently. */
  expectedMtimeMs?: number
}

export interface FsWriteFileResponse {
  mtimeMs: number
}

export type DiffSourceKind = 'worktree' | 'index' | 'rev'

export interface DiffSource {
  kind: DiffSourceKind
  /** Revision name for `rev` sources, e.g. `HEAD`, a branch or a commit sha. */
  rev?: string
}

export interface GitDiffRequest {
  /** Checkout key: the record's git dir. */
  gitDir: string
  /** Repo-relative path of the new side; for renames this is the new name. */
  path: string
  /** Old-side path of a rename. */
  origPath?: string
  from: DiffSource
  to: DiffSource
  /** Reads past the size cap when the user explicitly asked for the full diff. */
  allowLarge?: boolean
}

export interface GitDiffSide {
  /** Display name of the source: a revision name, `INDEX` or `WORKTREE`. */
  label: string
  exists: boolean
  size: number
  text: string | null
  dataUrl: string | null
}

export interface GitDiffResponse {
  path: string
  origPath: string | null
  kind: FsFileKind
  /** Raw unified patch for hunk application; empty when hunks do not apply. */
  patch: string
  old: GitDiffSide
  new: GitDiffSide
}

export interface GitApplyHunkRequest {
  gitDir: string
  /** A single-hunk unified patch, exactly as produced from the diff payload. */
  patch: string
  mode: 'stage' | 'unstage' | 'revert'
  /** Set when the patch describes one line and carries no shared context. */
  zeroContext?: boolean
}

export interface GitCommitRequest {
  /** Checkout key: the record's git dir. */
  gitDir: string
  /** Empty keeps the amended commit's message; required otherwise. */
  message: string
  signOff?: boolean
  amend?: boolean
  /** Stages every change before committing (Commit all / amend including the working tree). */
  stageAll?: boolean
}

export interface GitHeadCommitRequest {
  /** Checkout key: the record's git dir. */
  gitDir: string
}

export interface GitHeadCommitResponse {
  /** HEAD commit with its full message; `null` on an unborn branch. */
  commit: HeadCommit | null
  /** HEAD is contained in a remote-tracking branch, i.e. already published. */
  pushed: boolean
}

export interface GitFileHistoryRequest {
  gitDir: string
  path: string
  limit?: number
  skip?: number
  /** Walk the file back through renames; each entry then names the path it had in that commit. */
  follow?: boolean
}

export interface GitRefsRequest {
  gitDir: string
}

export interface GitBranchCheckoutRequest {
  /** Checkout key: the record's git dir. */
  gitDir: string
  /** Local branch to switch to. */
  name: string
}

export interface GitCheckoutDetachRequest {
  gitDir: string
  /** Revision to detach onto: a commit, tag or remote branch. */
  rev: string
}

export interface BranchOpResponse {
  /** Auto-stash guard outcome of the switch. */
  stash: AutoStashReport
}

export interface GitBranchCreateRequest {
  gitDir: string
  name: string
  /** Revision to start from (branch, tag, commit); omitted starts at HEAD. */
  startPoint?: string
  /** Switches to the new branch right away. */
  checkout?: boolean
  /** Remote-tracking ref to track, e.g. `origin/feat`. */
  upstream?: string
}

export interface GitBranchCreateResponse extends BranchOpResponse {
  upstream: string | null
}

export interface GitBranchRenameRequest {
  gitDir: string
  name: string
  newName: string
}

export interface GitBranchDeleteRequest {
  gitDir: string
  name: string
  /** Confirms deleting a branch that is not fully merged (backup ref included). */
  force?: boolean
}

export interface GitBranchDeleteResponse {
  /** The branch tip was reachable from HEAD. */
  merged: boolean
  /** Safety ref taken before an unmerged branch was deleted. */
  backup: BackupRef | null
  /** Undo affordance of the recorded deletion. */
  undo: UndoHint | null
}

export interface GitBranchSetUpstreamRequest {
  gitDir: string
  name: string
  /** Remote-tracking ref, e.g. `origin/main`. */
  upstream: string
}

export interface GitRemotesRequest {
  gitDir: string
}

export interface GitRemotesResponse {
  remotes: RemoteInfo[]
  /** Remote that fetch and push default to; `null` when none is configured. */
  defaultRemote: string | null
}

export interface GitRemoteAddRequest {
  gitDir: string
  name: string
  url: string
}

export interface GitRemoteRemoveRequest {
  gitDir: string
  name: string
}

export interface GitRemoteSetUrlRequest {
  gitDir: string
  name: string
  url: string
  /** Rewrites the separate push URL instead of the fetch URL. */
  push?: boolean
}

export interface GitFetchRequest {
  gitDir: string
  /** Remote to fetch; omitted uses the default remote. */
  remote?: string
  prune?: boolean
  followTags?: boolean
}

export interface GitFetchResponse {
  remote: string
  /** At least one remote-tracking ref or tag moved. */
  updated: boolean
  /** Raw stdout/stderr of the fetch. */
  output: string
}

export interface GitPullRequest {
  gitDir: string
  remote?: string
  branch?: string
}

export interface GitPullResponse {
  /** HEAD moved to a new commit. */
  updated: boolean
  stash: AutoStashReport
}

export interface GitFetchManyRequest {
  gitDirs: string[]
  prune?: boolean
  followTags?: boolean
}

export interface GitPullManyRequest {
  gitDirs: string[]
}

export interface GitBatchResult {
  gitDir: string
  /** Display name of the repository. */
  name: string
  ok: boolean
  /** Something moved; with `ok` false the entry failed instead. */
  updated: boolean
  /** Raw git output for the expandable details. */
  output: string
  /** Cleaned failure message when `ok` is false. */
  error: string | null
  /** Auto-stash report of a pull; `null` for fetch. */
  stash: AutoStashReport | null
}

export interface GitPushRequest {
  gitDir: string
  /** Local branch to push. */
  branch: string
  /** Remotes to push to, in order; omitted uses the repository's default remote. */
  remotes?: string[]
  /** Sets this remote as the branch's upstream (`-u`); omitted leaves tracking untouched. */
  upstreamRemote?: string
  /** Never a plain force; the caller confirms behind a warning. */
  forceWithLease?: boolean
}

export interface GitPushResult {
  remote: string
  ok: boolean
  /** Raw git output for the expandable details. */
  output: string
  /** Cleaned failure message when `ok` is false. */
  error: string | null
}

export interface GitPushResponse {
  /** Per-remote outcome, in the order the remotes were requested. */
  results: GitPushResult[]
}

export interface GitTagCreateRequest {
  gitDir: string
  name: string
  /** Revision the tag points at, e.g. `HEAD`, a branch or a commit sha. */
  target: string
  /** A message makes the tag annotated; omit for a lightweight tag. */
  message?: string
  /** Pushes the tag after creating it. */
  push?: boolean
  /** Remote for the push; omitted uses the default remote. */
  remote?: string
}

export interface GitTagCreateResponse {
  /** Remote the tag was pushed to; `null` when it was not pushed. */
  remote: string | null
}

export interface GitTagDeleteRequest {
  gitDir: string
  name: string
}

export interface GitTagPushRequest {
  gitDir: string
  name: string
  remote?: string
}

export interface GitTagPushAllRequest {
  gitDir: string
  remote?: string
}

export interface GitTagPushResponse {
  remote: string
  output: string
}

export interface GitTagDeleteRemoteRequest {
  gitDir: string
  name: string
  remote?: string
}

export interface GitRemoteTagsRequest {
  gitDir: string
  remote?: string
}

export interface GitRemoteTagsResponse {
  /** Remote that was read; `null` when the repository has no remotes. */
  remote: string | null
  tags: RemoteTag[]
}

export interface GitDiffFilesRequest {
  gitDir: string
  from: DiffSource
  to: DiffSource
  /** Repo-relative file or directory; only changes under it are listed. */
  path?: string
}

export interface GitDiffFilesResponse {
  files: FileChange[]
}

export type MergeMode = 'default' | 'no-ff' | 'ff-only' | 'squash'

export interface GitMergeRequest {
  gitDir: string
  /** Revision to merge into the current branch. */
  rev: string
  /** Omitted merges with git's default: fast-forward when possible. */
  mode?: MergeMode
}

export interface GitMergeResponse {
  /** Conflicts stopped the merge; the operation banner takes over. */
  stopped: boolean
  upToDate: boolean
  fastForward: boolean
  /** Raw combined output for the details drawer. */
  output: string
}

export interface GitRebaseRequest {
  gitDir: string
  /** Ref to rebase the current branch onto. */
  onto: string
}

export interface GitRebasePlanRequest {
  gitDir: string
  /** Commits after this revision are replayed; the plan lists them oldest first. */
  base: string
}

export interface GitRebasePlanResponse {
  /** Non-merge commits above `base`, oldest first. */
  commits: CommitInfo[]
}

export type RebaseAction = 'pick' | 'reword' | 'edit' | 'squash' | 'fixup' | 'drop'

export interface GitRebaseStep {
  sha: string
  action: RebaseAction
  /** Replacement message of a `reword`; message of a `squash` group when provided. */
  message?: string
}

export interface GitRebaseInteractiveRequest {
  gitDir: string
  /** Revision whose descendants are replayed (`git rebase -i <base>`). */
  base: string
  steps: GitRebaseStep[]
}

export interface GitOperationResponse {
  /** The operation stopped: conflicts or an edit point left it in progress. */
  stopped: boolean
  output: string
  /** Undo affordance of the safety ref taken before the operation. */
  undo: UndoHint | null
}

/** Addresses the operation in progress (merge, rebase, cherry-pick or revert). */
export interface GitOpRequest {
  gitDir: string
}

export interface GitCherryPickRequest {
  gitDir: string
  /** Commits to apply, oldest first; one element may itself be an `A..B` range. */
  revs: readonly string[]
  /** Stages the changes and stops before committing. */
  noCommit?: boolean
  /** Parent number when picking a merge commit (1-based). */
  mainline?: number
}

export interface GitRevertRequest {
  gitDir: string
  /** Commits to undo, newest first; one element may itself be an `A..B` range. */
  revs: readonly string[]
  noCommit?: boolean
  /** Parent number when reverting a merge commit (1-based). */
  mainline?: number
}

export type ResetMode = 'soft' | 'mixed' | 'hard'

export interface GitResetRequest {
  gitDir: string
  /** Revision the branch is moved to. */
  target: string
  mode: ResetMode
}

export interface GitResetResponse {
  before: string | null
  after: string | null
  /** Safety ref taken before a `hard` reset; `null` for soft and mixed. */
  backup: BackupRef | null
  /** Undo affordance of the recorded operation. */
  undo: UndoHint | null
}

/** Points at the operation-log row that an Undo action restores. */
export interface UndoHint {
  entryId: number
  op: string
  backupRef: string | null
}

export interface GitConflictResolveRequest {
  gitDir: string
  path: string
  resolution: ConflictSide
}

export interface GitOpenMergeToolRequest {
  gitDir: string
  /** Absolute path of the conflicted file (forward slashes). */
  path: string
}

export interface GitStashCreateRequest {
  gitDir: string
  message?: string
  includeUntracked?: boolean
  keepIndex?: boolean
  /** Repo-relative paths to stash; omitted stashes everything. */
  paths?: string[]
}

export interface GitStashCreateResponse {
  /** False when the working tree had nothing to stash. */
  created: boolean
  output: string
}

export interface GitStashListResponse {
  stashes: StashEntry[]
}

export interface GitStashRequest {
  gitDir: string
  /** Stash selector, e.g. `stash@{0}`. */
  stash: string
}

export interface GitStashDropResponse {
  backup: BackupRef | null
  undo: UndoHint | null
}

export interface GitStashFilesResponse {
  files: FileChange[]
}

export interface GitStashDiffRequest extends GitStashRequest {
  /** Restricts the diff to one repo-relative path. */
  path?: string
}

export interface GitStashDiffResponse {
  diff: string
}

export interface GitLogRequest {
  gitDir: string
  /** Extra revisions or ranges, e.g. `A..B`; omitted walks from HEAD. */
  revs?: string[]
  limit?: number
  skip?: number
}

export interface GitLogResponse {
  commits: CommitInfo[]
  hasMore: boolean
}

export interface GitGraphRequest {
  /** Checkout key: the record's git dir. */
  gitDir: string
  /** Revisions or ranges to walk; omitted walks every branch, remote-tracking branch, tag and HEAD. */
  revs?: string[]
  /** Literal substring of the author name or email. */
  author?: string
  /** `--since` boundary; any date git understands. */
  since?: string
  /** `--until` boundary. */
  until?: string
  /** Case-insensitive literal substring of the commit message, or a full/abbreviated commit id (4+ hex digits). */
  grep?: string
  /** Repo-relative path restricting the history to one file or directory. */
  path?: string
  limit?: number
  skip?: number
  /** Counts the full matching history for the load-more footer. */
  countTotal?: boolean
}

export interface GitGraphResponse {
  commits: CommitInfo[]
  hasMore: boolean
  /** Upstream ref of the current branch; `null` when none is set. */
  upstream: string | null
  /** Commits on HEAD but not on the upstream — not pushed yet. */
  outgoing: string[]
  /** Commits on the upstream but not on HEAD — not pulled yet. */
  incoming: string[]
  /** Local branches, remote-tracking branches and tags for the lane labels. */
  refs: GitRef[]
  /** Stash entries shown in the unfiltered graph; empty on filtered or later pages. */
  stashes: GraphStashEntry[]
  /** Size of the full matching history when `countTotal` was set; `null` otherwise. */
  total: number | null
}

/** Local commits of the current branch that have not reached its upstream yet. */
export interface GitOutgoingRequest {
  gitDir: string
  /** How many recent unpushed commits to return; the total count is always exact. */
  limit?: number
}

export interface GitOutgoingResponse {
  /** Upstream ref of the current branch; `null` when the branch has no upstream. */
  upstream: string | null
  /** Every unpushed commit counted, even when only the newest `limit` are listed. */
  total: number
  commits: CommitInfo[]
}

/** Recent commits of several repositories folded into one workspace timeline. */
export interface GitActivityRequest {
  /** Checkout keys to read; an empty list reads nothing. */
  gitDirs: string[]
  /** `--since` boundary every repository walks its HEAD from; any date git understands. */
  since?: string
  /** Cap per repository so one busy checkout cannot flood the timeline. */
  maxPerRepo?: number
  /** Literal substring of the author name or email. */
  author?: string
  /** Case-insensitive literal substring of the commit message. */
  grep?: string
}

export interface GitActivityEntry {
  /** Checkout key the commit was read from. */
  gitDir: string
  /** Display name of that checkout, resolved while the read was in flight. */
  repoName: string
  commit: CommitInfo
}

export interface GitActivityResponse {
  /** Newest first across every repository, ordered by author date. */
  entries: GitActivityEntry[]
  /** Checkout keys whose read failed; the surviving entries still render. */
  failures: { gitDir: string; message: string }[]
  /** Checkout keys that filled the per-repository cap, so older commits fell outside the page. */
  truncated: string[]
}

export interface GitCommitDetailsRequest {
  /** Checkout key: the record's git dir. */
  gitDir: string
  /** Commit sha or revision to inspect. */
  sha: string
}

export interface GitCommitDetailsResponse {
  commit: CommitDetails
}

export interface GitEditCommitRequest {
  /** Checkout key: the record's git dir. */
  gitDir: string
  /** Commits to rewrite, matched by sha. */
  targets: string[]
  /** Replacement message; a single target only. */
  message?: string
  /** Replacement author; the name and email go together. */
  authorName?: string
  authorEmail?: string
  /** Replacement author date (ISO 8601), applied to every target. */
  authorDate?: string
  /** Replacement committer date (ISO 8601), applied to every target. */
  committerDate?: string
}

export interface GitEditCommitResponse {
  /** Conflicts stopped the rewrite; continue or abort through the operation banner. */
  stopped: boolean
  /** HEAD after the rewrite. */
  sha: string
  /** Safety ref taken before the rewrite. */
  backup: BackupRef
  /** Undo affordance of the recorded rewrite. */
  undo: UndoHint
}

export interface GitOpLogRequest {
  gitDir: string
  limit?: number
}

export interface OpLogEntryInfo {
  id: number
  op: string
  backupRef: string | null
  /** Epoch milliseconds. */
  at: number
  /** Ref or name the operation acted on, when known. */
  target: string | null
}

export interface GitOpLogResponse {
  entries: OpLogEntryInfo[]
}

export interface BackupEntry {
  ref: string
  op: string
  sha: string
  /** ISO 8601 timestamp parsed from the ref name. */
  createdAt: string
  /** Ref the backup can restore, when known (e.g. the deleted branch). */
  target: string | null
}

export interface GitBackupsResponse {
  entries: BackupEntry[]
}

export interface GitRestoreBackupRequest {
  gitDir: string
  /** Full backup ref name, e.g. `refs/gitreedesk/backup/reset-hard/…`. */
  ref: string
}

export interface GitOpLogUndoRequest {
  gitDir: string
  /** Operation-log row recorded by the operation that should be undone. */
  entryId: number
}

export interface GitWorktreesResponse {
  worktrees: RepoWorktree[]
}

export interface GitWorktreeAddRequest {
  /** Checkout key: the record's git dir. */
  gitDir: string
  /** Target directory of the new working tree; created if missing. */
  path: string
  /** Existing branch to check out; one of `branch`, `newBranch` or `detachAt` is required. */
  branch?: string
  /** New branch created for the worktree. */
  newBranch?: string
  /** Starting point of the new branch; defaults to the source repository's HEAD. */
  base?: string
  /** Detaches at this revision instead of checking out a branch. */
  detachAt?: string
}

export interface GitWorktreeAddResponse {
  /** Normalized absolute path of the created working tree. */
  path: string
}

export interface GitWorktreeTargetRequest {
  /** Checkout key: the record's git dir. */
  gitDir: string
  /** Absolute path of the worktree, as reported by the worktree list. */
  path: string
}

export interface GitWorktreeMoveRequest extends GitWorktreeTargetRequest {
  /** Directory to relocate the worktree to; missing parent directories are created. */
  target: string
}

export interface GitWorktreeMoveResponse {
  /** Normalized absolute path the worktree ended up at. */
  path: string
}

export interface GitWorktreeRemoveRequest extends GitWorktreeTargetRequest {
  /** Confirms removing a dirty worktree; a backup ref is taken first. */
  force?: boolean
  /** Also deletes the local branch checked out by the worktree. */
  deleteBranch?: boolean
  /** Confirms deleting that branch when it is not fully merged; a backup ref is taken first. */
  forceBranch?: boolean
}

export interface GitWorktreeRemoveResponse {
  /** Safety ref taken before a forced removal; `null` otherwise. */
  backup: BackupRef | null
  /** Undo affordance that recreates the worktree. */
  undo: UndoHint | null
}

export interface GitWorktreeLockRequest extends GitWorktreeTargetRequest {
  reason?: string
}

export interface GitSubmodulesResponse {
  submodules: SubmoduleInfo[]
}

export interface GitSubmoduleUpdateRequest {
  /** Checkout key: the record's git dir. */
  gitDir: string
  /** Repo-relative submodule paths; omitted updates every submodule of the repository. */
  paths?: string[]
  /** Clones uninitialized submodules. */
  init?: boolean
  /** Updates nested submodules too. */
  recursive?: boolean
}

export interface GitSubmoduleUpdateResult {
  /** Repo-relative path of the submodule. */
  path: string
  /** The submodule is checked out at the recorded commit now. */
  ok: boolean
  /** The submodule was out of sync before this update. */
  updated: boolean
  error: string | null
  /** Raw git output of this submodule's update. */
  output: string
}

export interface GitSubmoduleUpdateResponse {
  results: GitSubmoduleUpdateResult[]
}

export interface GitSubmoduleSyncRequest {
  gitDir: string
  /** Repo-relative submodule paths; omitted syncs every submodule of the repository. */
  paths?: string[]
  recursive?: boolean
}

export interface GitSubmoduleSyncResponse {
  output: string
}

export interface GitSubmoduleAddRequest {
  /** Checkout key: the record's git dir. */
  gitDir: string
  /** Repository to clone; a URL, or a local path when the file protocol is allowed. */
  url: string
  /** Folder to check it out into; git names it after the URL when omitted. */
  path?: string
  /** Branch to record. */
  branch?: string
  /** Tracks a path the repository would otherwise ignore. */
  force?: boolean
}

export interface GitSubmoduleAddResponse {
  /** The new submodule as the superproject records it; `null` when it did not appear. */
  submodule: SubmoduleInfo | null
}

export interface GitSubmoduleDeinitRequest {
  gitDir: string
  /** Repo-relative submodule paths. */
  paths: string[]
  /** Deinitializes a submodule that has its own uncommitted changes. */
  force?: boolean
}

export interface WorkspaceListFilesRequest {
  limit?: number
}

export interface WorkspaceListFilesResponse {
  /** Workspace-relative paths (forward slashes). */
  files: string[]
  truncated: boolean
}

export interface WorkspaceSearchRequest {
  /** Plain text or regular expression (when `regex` is true). */
  query: string
  /**
   * Optional caller-chosen id; when present, incremental batches of matching
   * files are pushed through `workspace:searchProgress` events while scanning.
   */
  searchId?: string
  caseSensitive?: boolean
  regex?: boolean
  /** Folder/file paths or globs restricting the search; empty searches the whole workspace. */
  include?: string[]
  /** Folder/file paths or globs skipped by the search. */
  exclude?: string[]
  /** Maximum number of matches returned. */
  limit?: number
}

export interface WorkspaceSearchMatch {
  /** 1-based line number. */
  line: number
  /** Line text shown in the result row (indentation trimmed, long lines windowed). */
  text: string
  /** Highlight ranges in `text` as [start, end) UTF-16 offsets. */
  ranges: [number, number][]
}

export interface WorkspaceSearchFileResult {
  /** Workspace-relative path with forward slashes. */
  path: string
  matches: WorkspaceSearchMatch[]
}

export interface WorkspaceSearchResponse {
  files: WorkspaceSearchFileResult[]
  totalMatches: number
  /** True when a result, file or scan budget cut the search short. */
  truncated: boolean
  /** Error message when `query` is not a valid regular expression. */
  invalidRegex?: string
}

/** Incremental search update emitted while a search with a `searchId` is running. */
export interface WorkspaceSearchProgressEvent {
  searchId: string
  root: string
  /** Newly matched files since the previous progress event. */
  files: WorkspaceSearchFileResult[]
  /** Cumulative number of result rows found so far. */
  totalMatches: number
  /** Cumulative number of candidate files examined so far. */
  scannedFiles: number
  truncated: boolean
}

export interface CopyTextRequest {
  text: string
}

export interface SettingsGetRequest {
  scope: SettingsScope
  keyPath: string[]
}

export interface SettingsGetAllRequest {
  scope: SettingsScope
}

export interface SettingsGetEffectiveRequest {
  keyPath: string[]
}

export interface SettingsSetRequest {
  scope: SettingsScope
  keyPath: string[]
  value: unknown
}

export interface SettingsRemoveRequest {
  scope: SettingsScope
  keyPath: string[]
}

export interface KeybindingsSetRequest {
  command: string
  /** Accelerator text; `null` unbinds the command. */
  keys: string | null
}

export interface KeybindingsResetRequest {
  command: string
}

export interface KeybindingsChangedEvent {
  command: string
  /** The new accelerator text; `null` means unbound; absent when the override was removed. */
  keys?: string | null
  /** True when the override entry was deleted, so the default applies again. */
  removed: boolean
}

export interface AppOpenFolderRequest {
  kind: 'logs' | 'userData'
}

export interface TrustGrantRequest {
  trusted: boolean
}

export interface UiStateGetRequest {
  key: string
}

export interface UiStateSetRequest {
  key: string
  value: unknown
}

export interface UiStateKeysRequest {
  prefix?: string
}

export interface UiStateDeleteRequest {
  key: string
}

export interface ReposChangedEvent {
  root: string
  added: RepoRecord[]
  removed: RepoRecord[]
  updated: RepoRecord[]
  /** Scan stats of the full rescan that produced the diff; absent for scoped rescans. */
  stats?: DiscoveryStats
}

export interface StatusChangedEvent {
  root: string
  updates: RepoStatusSnapshot[]
}

export interface TreeChangedEvent {
  root: string
  /** Absolute paths (forward slashes) whose subtree changed. */
  paths: string[]
}

export interface IssuesEvent {
  root: string
  issues: string[]
}

export interface WorkspaceConfigChangedEvent {
  root: string
  config: WorkspaceConfig
}

export interface WorkspaceSetRepoStatesRequest {
  archivedRepos: string[]
  ignoredRepos: string[]
}

export interface WatcherDegradedEvent {
  root: string
  kind: WatchScopeKind
  dir: string
  /** False once watching for that scope recovered. */
  degraded: boolean
}

export interface CommitOutputEvent {
  root: string
  gitDir: string
  /** stdout/stderr chunk of the running commit, including hook output. */
  chunk: string
}

export interface SubmoduleOutputEvent {
  root: string
  gitDir: string
  /** Repo-relative path of the submodule that produced this chunk. */
  path: string
  /** stdout/stderr chunk of the running submodule update. */
  chunk: string
}

export interface SettingsChangedEvent {
  scope: SettingsScope
  /** Workspace root for workspace-scope changes; `null` otherwise. */
  root: string | null
  keyPath: string[]
  removed: boolean
  /** The new value; omitted when the key was removed. */
  value?: unknown
}

/** Where a commit-message draft came from. */
export type CommitMessageSource = 'offline' | 'llm'

export interface CommitDraftRequest {
  /** Checkout key: the record's git dir. */
  gitDir: string
}

/** One generated draft; `primary` marks the generator's best guess. */
export interface CommitDraftVariant {
  message: string
  primary: boolean
}

/** The configured LLM endpoint and whether the user approved sending diffs to it. */
export interface CommitMessageLlmInfo {
  host: string
  approved: boolean
}

export interface CommitDraftResponse {
  source: CommitMessageSource
  /** Set while an LLM generation is streaming; the text arrives through events. */
  generationId: string | null
  /** Offline drafts; empty while an LLM generation is running. */
  drafts: CommitDraftVariant[]
  /** True when the draft is a guess: no convention detected or an ambiguous type. */
  weak: boolean
  /** `null` unless an LLM provider is configured. */
  llm: CommitMessageLlmInfo | null
}

export interface CommitMessageCancelRequest {
  generationId: string
}

export interface CommitMessageApproveHostRequest {
  host: string
}

export interface CommitMessageSetKeyRequest {
  key: string
}

export interface CommitMessageKeyStatusResponse {
  stored: boolean
  /** False when the OS offers no encryption and the key lives for the session only. */
  encrypted: boolean
}

export type CommitMessageDoneStatus = 'complete' | 'cancelled' | 'fallback' | 'failed'
export type CommitMessageFallbackReason = 'timeout' | 'network'

export interface CommitMessageOutputEvent {
  gitDir: string
  generationId: string
  chunk: string
}

/** Final event of a generation; the optional fields depend on `status`. */
export interface CommitMessageDoneEvent {
  gitDir: string
  generationId: string
  status: CommitMessageDoneStatus
  /** Cause of a fallback to the offline drafts. */
  reason?: CommitMessageFallbackReason
  /** Final trimmed message when `status` is `complete`. */
  message?: string
  /** Offline drafts to offer when `status` is `fallback`. */
  drafts?: CommitDraftVariant[]
  weak?: boolean
  /** Human-readable failure when `status` is `failed`. */
  error?: string
}

/** Everything an opened terminal resolves against one directory. */
export interface TerminalResolveRequest {
  dir: string
}

export interface TerminalSessionCreateRequest {
  /** Directory the terminal starts in; must be inside the workspace. */
  dir: string
  /** A profile id from the resolution for the same directory. */
  profileId: string
  cols: number
  rows: number
}

export interface TerminalQuickRunRequest {
  /** Directory the command starts in; must be inside the workspace. */
  dir: string
  /** A quick command name from the resolution for the same directory. */
  name: string
  cols: number
  rows: number
}

export interface TerminalSessionRefRequest {
  id: string
}

export interface TerminalSessionsResponse {
  /** Live and exited sessions, oldest first. */
  sessions: TerminalSessionInfo[]
}

export interface TerminalSessionCreateResponse {
  session: TerminalSessionInfo
}

export interface TerminalWriteRequest {
  id: string
  /** Keystrokes or pasted text, forwarded to the pty as-is. */
  data: string
}

export interface TerminalResizeRequest {
  id: string
  cols: number
  rows: number
}

export interface TerminalRenameRequest {
  id: string
  title: string
}

/** Raw pty output for one session; `data` frames carry the bytes. */
export interface TerminalFrameEvent {
  id: string
  frame: TerminalHostFrame
}

/** The shell behind a session ended; `code` is `null` when the terminal host died. */
export interface TerminalExitedEvent {
  id: string
  code: number | null
}

/** The shell's working directory changed after the session started. */
export interface TerminalCwdEvent {
  id: string
  cwd: string
}

/** Commands the main process asks the renderer to run (application menu, future accelerators). */
export const HOST_COMMANDS = [
  'workspace.openFolder',
  'workspace.closeFolder',
  'view.commandPalette',
  'editor.quickOpen',
  'app.about',
  'app.checkForUpdates'
] as const

export type HostCommandId = (typeof HOST_COMMANDS)[number]

export interface AppCommandEvent {
  command: HostCommandId
}

export interface InvokeMap {
  'workspace:open': { request: WorkspaceOpenRequest; response: WorkspaceDescriptor }
  'workspace:restore': { request: undefined; response: WorkspaceRestoreResponse }
  'workspace:close': { request: undefined; response: null }
  'workspace:recent': { request: undefined; response: { workspaces: RecentWorkspace[] } }
  'workspace:rescan': { request: WorkspaceRescanRequest; response: null }
  'workspace:focusRepos': { request: WorkspaceFocusReposRequest; response: null }
  'workspace:setIgnoredChanges': {
    request: WorkspaceSetIgnoredChangesRequest
    response: { config: WorkspaceConfig }
  }
  'workspace:setRepoStates': {
    request: WorkspaceSetRepoStatesRequest
    response: { config: WorkspaceConfig }
  }
  'workspace:pick': { request: undefined; response: { path: string | null } }
  'workspace:removeRecent': { request: WorkspaceRemoveRecentRequest; response: null }
  'git:status': { request: GitStatusRequest; response: { status: RepoStatus } }
  'git:untrackedFiles': { request: GitUntrackedFilesRequest; response: GitUntrackedFilesResponse }
  'git:stage': { request: GitPathsRequest; response: null }
  'git:unstage': { request: GitPathsRequest; response: null }
  'git:discard': { request: GitPathsRequest; response: null }
  'git:stageAll': { request: GitCheckoutRequest; response: null }
  'git:unstageAll': { request: GitCheckoutRequest; response: null }
  'git:ignore': { request: GitIgnoreRequest; response: { pattern: string } }
  'git:diff': { request: GitDiffRequest; response: GitDiffResponse }
  'git:applyHunk': { request: GitApplyHunkRequest; response: null }
  'git:commit': { request: GitCommitRequest; response: { sha: string } }
  'git:headCommit': { request: GitHeadCommitRequest; response: GitHeadCommitResponse }
  'git:fileHistory': { request: GitFileHistoryRequest; response: { entries: FileHistoryEntry[]; hasMore: boolean } }
  'git:refs': { request: GitRefsRequest; response: { refs: GitRef[] } }
  'git:branchCheckout': { request: GitBranchCheckoutRequest; response: BranchOpResponse }
  'git:checkoutDetach': { request: GitCheckoutDetachRequest; response: BranchOpResponse }
  'git:branchCreate': { request: GitBranchCreateRequest; response: GitBranchCreateResponse }
  'git:branchRename': { request: GitBranchRenameRequest; response: null }
  'git:branchDelete': { request: GitBranchDeleteRequest; response: GitBranchDeleteResponse }
  'git:branchSetUpstream': { request: GitBranchSetUpstreamRequest; response: null }
  'git:remotes': { request: GitRemotesRequest; response: GitRemotesResponse }
  'git:remoteAdd': { request: GitRemoteAddRequest; response: null }
  'git:remoteRemove': { request: GitRemoteRemoveRequest; response: null }
  'git:remoteSetUrl': { request: GitRemoteSetUrlRequest; response: null }
  'git:fetch': { request: GitFetchRequest; response: GitFetchResponse }
  'git:fetchMany': { request: GitFetchManyRequest; response: { results: GitBatchResult[] } }
  'git:pull': { request: GitPullRequest; response: GitPullResponse }
  'git:pullMany': { request: GitPullManyRequest; response: { results: GitBatchResult[] } }
  'git:push': { request: GitPushRequest; response: GitPushResponse }
  'git:tagCreate': { request: GitTagCreateRequest; response: GitTagCreateResponse }
  'git:tagDelete': { request: GitTagDeleteRequest; response: null }
  'git:tagPush': { request: GitTagPushRequest; response: GitTagPushResponse }
  'git:tagPushAll': { request: GitTagPushAllRequest; response: GitTagPushResponse }
  'git:tagDeleteRemote': { request: GitTagDeleteRemoteRequest; response: GitTagPushResponse }
  'git:remoteTags': { request: GitRemoteTagsRequest; response: GitRemoteTagsResponse }
  'git:diffFiles': { request: GitDiffFilesRequest; response: GitDiffFilesResponse }
  'git:merge': { request: GitMergeRequest; response: GitMergeResponse }
  'git:rebase': { request: GitRebaseRequest; response: GitOperationResponse }
  'git:rebasePlan': { request: GitRebasePlanRequest; response: GitRebasePlanResponse }
  'git:rebaseInteractive': { request: GitRebaseInteractiveRequest; response: GitOperationResponse }
  'git:opContinue': { request: GitOpRequest; response: GitOperationResponse }
  'git:opSkip': { request: GitOpRequest; response: GitOperationResponse }
  'git:opAbort': { request: GitOpRequest; response: null }
  'git:cherryPick': { request: GitCherryPickRequest; response: GitOperationResponse }
  'git:revert': { request: GitRevertRequest; response: GitOperationResponse }
  'git:reset': { request: GitResetRequest; response: GitResetResponse }
  'git:conflictResolve': { request: GitConflictResolveRequest; response: null }
  'git:openMergeTool': { request: GitOpenMergeToolRequest; response: { ok: boolean } }
  'git:stashCreate': { request: GitStashCreateRequest; response: GitStashCreateResponse }
  'git:stashList': { request: GitCheckoutRequest; response: GitStashListResponse }
  'git:stashFiles': { request: GitStashRequest; response: GitStashFilesResponse }
  'git:stashDiff': { request: GitStashDiffRequest; response: GitStashDiffResponse }
  'git:stashApply': { request: GitStashRequest; response: GitOperationResponse }
  'git:stashPop': { request: GitStashRequest; response: GitOperationResponse }
  'git:stashDrop': { request: GitStashRequest; response: GitStashDropResponse }
  'git:log': { request: GitLogRequest; response: GitLogResponse }
  'git:graph': { request: GitGraphRequest; response: GitGraphResponse }
  'git:outgoing': { request: GitOutgoingRequest; response: GitOutgoingResponse }
  'git:activity': { request: GitActivityRequest; response: GitActivityResponse }
  'git:commitDetails': { request: GitCommitDetailsRequest; response: GitCommitDetailsResponse }
  'git:editCommit': { request: GitEditCommitRequest; response: GitEditCommitResponse }
  'git:oplog': { request: GitOpLogRequest; response: GitOpLogResponse }
  'git:oplogUndo': { request: GitOpLogUndoRequest; response: null }
  'git:backups': { request: GitCheckoutRequest; response: GitBackupsResponse }
  'git:restoreBackup': { request: GitRestoreBackupRequest; response: null }
  'git:worktrees': { request: GitCheckoutRequest; response: GitWorktreesResponse }
  'git:worktreeAdd': { request: GitWorktreeAddRequest; response: GitWorktreeAddResponse }
  'git:worktreeMove': { request: GitWorktreeMoveRequest; response: GitWorktreeMoveResponse }
  'git:worktreeRemove': { request: GitWorktreeRemoveRequest; response: GitWorktreeRemoveResponse }
  'git:worktreePrune': { request: GitCheckoutRequest; response: null }
  'git:worktreeLock': { request: GitWorktreeLockRequest; response: null }
  'git:worktreeUnlock': { request: GitWorktreeTargetRequest; response: null }
  'git:submodules': { request: GitCheckoutRequest; response: GitSubmodulesResponse }
  'git:submoduleUpdate': { request: GitSubmoduleUpdateRequest; response: GitSubmoduleUpdateResponse }
  'git:submoduleSync': { request: GitSubmoduleSyncRequest; response: GitSubmoduleSyncResponse }
  'git:submoduleAdd': { request: GitSubmoduleAddRequest; response: GitSubmoduleAddResponse }
  'git:submoduleDeinit': { request: GitSubmoduleDeinitRequest; response: null }
  'commitmsg:generate': { request: CommitDraftRequest; response: CommitDraftResponse }
  'commitmsg:cancel': { request: CommitMessageCancelRequest; response: null }
  'commitmsg:approveHost': { request: CommitMessageApproveHostRequest; response: null }
  'commitmsg:setKey': {
    request: CommitMessageSetKeyRequest
    response: CommitMessageKeyStatusResponse
  }
  'commitmsg:removeKey': { request: undefined; response: CommitMessageKeyStatusResponse }
  'commitmsg:keyStatus': { request: undefined; response: CommitMessageKeyStatusResponse }
  'terminal:resolve': { request: TerminalResolveRequest; response: TerminalResolutionInfo }
  'terminal:create': { request: TerminalSessionCreateRequest; response: TerminalSessionCreateResponse }
  'terminal:quickRun': { request: TerminalQuickRunRequest; response: TerminalSessionCreateResponse }
  'terminal:sessions': { request: undefined; response: TerminalSessionsResponse }
  'terminal:attach': { request: TerminalSessionRefRequest; response: null }
  'terminal:write': { request: TerminalWriteRequest; response: null }
  'terminal:resize': { request: TerminalResizeRequest; response: null }
  'terminal:rename': { request: TerminalRenameRequest; response: null }
  'terminal:kill': { request: TerminalSessionRefRequest; response: null }
  'terminal:dispose': { request: TerminalSessionRefRequest; response: null }
  'fs:readDir': { request: FsReadDirRequest; response: { entries: FsEntry[] } }
  'fs:searchEntries': { request: FsSearchRequest; response: FsSearchResponse }
  'fs:readFile': { request: FsReadFileRequest; response: FsReadFileResponse }
  'fs:stat': { request: FsPathRequest; response: FsStatResponse }
  'fs:writeFile': { request: FsWriteFileRequest; response: FsWriteFileResponse }
  'workspace:listFiles': { request: WorkspaceListFilesRequest; response: WorkspaceListFilesResponse }
  'workspace:search': { request: WorkspaceSearchRequest; response: WorkspaceSearchResponse }
  'fs:create': { request: FsCreateRequest; response: { path: string } }
  'fs:rename': { request: FsRenameRequest; response: { path: string } }
  'fs:duplicate': { request: FsDuplicateRequest; response: { path: string } }
  'fs:trash': { request: FsPathRequest; response: null }
  'fs:reveal': { request: FsPathRequest; response: null }
  'fs:openExternal': { request: FsPathRequest; response: null }
  'fs:watch': { request: FsWatchRequest; response: null }
  'fs:unwatch': { request: FsWatchRequest; response: null }
  'editor:openInCode': { request: EditorOpenRequest; response: { ok: boolean } }
  'tools:list': { request: undefined; response: ExternalToolsListResponse }
  'tools:open': { request: ExternalToolOpenRequest; response: ExternalToolOpenResponse }
  'app:copyText': { request: CopyTextRequest; response: null }
  'settings:get': { request: SettingsGetRequest; response: { value: unknown } }
  'settings:getAll': { request: SettingsGetAllRequest; response: { value: unknown } }
  'settings:getEffective': { request: SettingsGetEffectiveRequest; response: { value: unknown } }
  'settings:set': { request: SettingsSetRequest; response: null }
  'settings:remove': { request: SettingsRemoveRequest; response: null }
  'keybindings:get': { request: undefined; response: { overrides: Record<string, string | null> } }
  'keybindings:set': { request: KeybindingsSetRequest; response: null }
  'keybindings:reset': { request: KeybindingsResetRequest; response: null }
  'app:openFolder': { request: AppOpenFolderRequest; response: null }
  'trust:query': { request: undefined; response: { trusted: boolean } }
  'trust:grant': { request: TrustGrantRequest; response: { trusted: boolean } }
  'ui-state:get': { request: UiStateGetRequest; response: { value: unknown } }
  'ui-state:set': { request: UiStateSetRequest; response: null }
  'ui-state:keys': { request: UiStateKeysRequest; response: { keys: string[] } }
  'ui-state:delete': { request: UiStateDeleteRequest; response: null }
  'app:info': { request: undefined; response: AppInfo }
  'app:perfStats': { request: undefined; response: PerfStats }
  'update:check': { request: undefined; response: UpdateSnapshot }
  'update:download': { request: undefined; response: null }
  'update:install': { request: undefined; response: null }
}

export interface EventMap {
  'workspace:reposChanged': ReposChangedEvent
  'git:statusChanged': StatusChangedEvent
  'git:commitOutput': CommitOutputEvent
  'git:submoduleOutput': SubmoduleOutputEvent
  'fs:changed': TreeChangedEvent
  'workspace:issues': IssuesEvent
  'workspace:configChanged': WorkspaceConfigChangedEvent
  'watcher:degraded': WatcherDegradedEvent
  'settings:changed': SettingsChangedEvent
  'keybindings:changed': KeybindingsChangedEvent
  'commitmsg:output': CommitMessageOutputEvent
  'commitmsg:done': CommitMessageDoneEvent
  'terminal:frame': TerminalFrameEvent
  'terminal:exited': TerminalExitedEvent
  'terminal:cwd': TerminalCwdEvent
  'app:command': AppCommandEvent
  'update:changed': UpdateSnapshot
  'workspace:searchProgress': WorkspaceSearchProgressEvent
}

export type InvokeChannel = keyof InvokeMap
export type EventChannel = keyof EventMap

export type InvokeHandler<K extends InvokeChannel> = (
  request: InvokeMap[K]['request']
) => InvokeMap[K]['response'] | Promise<InvokeMap[K]['response']>

export type InvokeHandlers = { [K in InvokeChannel]: InvokeHandler<K> }

export const INVOKE_CHANNELS = [
  'workspace:open',
  'workspace:restore',
  'workspace:close',
  'workspace:recent',
  'workspace:rescan',
  'workspace:focusRepos',
  'workspace:setIgnoredChanges',
  'workspace:setRepoStates',
  'workspace:pick',
  'workspace:removeRecent',
  'git:status',
  'git:untrackedFiles',
  'git:stage',
  'git:unstage',
  'git:discard',
  'git:stageAll',
  'git:unstageAll',
  'git:ignore',
  'git:diff',
  'git:applyHunk',
  'git:commit',
  'git:headCommit',
  'git:fileHistory',
  'git:refs',
  'git:branchCheckout',
  'git:checkoutDetach',
  'git:branchCreate',
  'git:branchRename',
  'git:branchDelete',
  'git:branchSetUpstream',
  'git:remotes',
  'git:remoteAdd',
  'git:remoteRemove',
  'git:remoteSetUrl',
  'git:fetch',
  'git:fetchMany',
  'git:pull',
  'git:pullMany',
  'git:push',
  'git:tagCreate',
  'git:tagDelete',
  'git:tagPush',
  'git:tagPushAll',
  'git:tagDeleteRemote',
  'git:remoteTags',
  'git:diffFiles',
  'git:merge',
  'git:rebase',
  'git:rebasePlan',
  'git:rebaseInteractive',
  'git:opContinue',
  'git:opSkip',
  'git:opAbort',
  'git:cherryPick',
  'git:revert',
  'git:reset',
  'git:conflictResolve',
  'git:openMergeTool',
  'git:stashCreate',
  'git:stashList',
  'git:stashFiles',
  'git:stashDiff',
  'git:stashApply',
  'git:stashPop',
  'git:stashDrop',
  'git:log',
  'git:graph',
  'git:outgoing',
  'git:activity',
  'git:commitDetails',
  'git:editCommit',
  'git:oplog',
  'git:oplogUndo',
  'git:backups',
  'git:restoreBackup',
  'git:worktrees',
  'git:worktreeAdd',
  'git:worktreeMove',
  'git:worktreeRemove',
  'git:worktreePrune',
  'git:worktreeLock',
  'git:worktreeUnlock',
  'git:submodules',
  'git:submoduleUpdate',
  'git:submoduleSync',
  'git:submoduleAdd',
  'git:submoduleDeinit',
  'commitmsg:generate',
  'commitmsg:cancel',
  'commitmsg:approveHost',
  'commitmsg:setKey',
  'commitmsg:removeKey',
  'commitmsg:keyStatus',
  'terminal:resolve',
  'terminal:create',
  'terminal:quickRun',
  'terminal:sessions',
  'terminal:attach',
  'terminal:write',
  'terminal:resize',
  'terminal:rename',
  'terminal:kill',
  'terminal:dispose',
  'fs:readDir',
  'fs:searchEntries',
  'fs:readFile',
  'fs:stat',
  'fs:writeFile',
  'workspace:listFiles',
  'workspace:search',
  'fs:create',
  'fs:rename',
  'fs:duplicate',
  'fs:trash',
  'fs:reveal',
  'fs:openExternal',
  'fs:watch',
  'fs:unwatch',
  'editor:openInCode',
  'tools:list',
  'tools:open',
  'app:copyText',
  'settings:get',
  'settings:getAll',
  'settings:getEffective',
  'settings:set',
  'settings:remove',
  'keybindings:get',
  'keybindings:set',
  'keybindings:reset',
  'app:openFolder',
  'trust:query',
  'trust:grant',
  'ui-state:get',
  'ui-state:set',
  'ui-state:keys',
  'ui-state:delete',
  'app:info',
  'app:perfStats',
  'update:check',
  'update:download',
  'update:install'
] as const satisfies readonly InvokeChannel[]

export const EVENT_CHANNELS = [
  'workspace:reposChanged',
  'git:statusChanged',
  'git:commitOutput',
  'git:submoduleOutput',
  'fs:changed',
  'workspace:issues',
  'workspace:configChanged',
  'watcher:degraded',
  'settings:changed',
  'keybindings:changed',
  'commitmsg:output',
  'commitmsg:done',
  'terminal:frame',
  'terminal:exited',
  'terminal:cwd',
  'app:command',
  'update:changed',
  'workspace:searchProgress'
] as const satisfies readonly EventChannel[]

type Covered<T extends never> = T

/** The channel lists above must stay exhaustive over their maps. */
export type InvokeCoverage = Covered<Exclude<InvokeChannel, (typeof INVOKE_CHANNELS)[number]>>
export type EventCoverage = Covered<Exclude<EventChannel, (typeof EVENT_CHANNELS)[number]>>
