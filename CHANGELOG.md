# Changelog

English is canonical; [简体中文](CHANGELOG.zh-CN.md) is the synced mirror.
Archives for every version are published on the [releases page](https://github.com/GitTreeX/GitTreeDesk/releases).

## 0.5.0-alpha.1

**Workspace and session restore**

- Restore the last opened workspace after a reload or restart.
- Restore editor tabs and workbench view state, along with terminal tabs bound to the workspace.
- Opening from cache no longer waits on background validation or watcher startup.

**Source Control**

- Quick filters show live counts, and folders can be staged from their tree rows with the same hover actions as files.
- Ignored changes now appear as a repository tree that distinguishes folders, files and rules; ignored folders start collapsed and ignored files are listed once.
- Ignored file previews open in the italic preview tab.
- Untracked folders show their nested files; locating a clean file or a nested repository no longer fails when filters hide it or moves focus to another view.

**Explorer and repositories**

- Ignore the clicked repository or folder from its context menu; ignored ordinary folders keep a normal muted folder icon, and repository folders get a dedicated folder-branch icon.
- Copy a repository, file or folder name from context menus.
- Repository filters now also apply to nested checkouts below a matched folder.

**Worktrees**

- Remove a worktree and delete its branch in one action, with confirmations for dirty worktrees and unmerged branches.
- Removing a worktree deletes the whole folder as one unit — on Windows it goes to the Recycle Bin as a single folder — including ignored content and pnpm-style junctioned `node_modules`, without touching the main checkout's dependencies. Large folders use the system progress dialog; cancelling stops the removal and reports an error without pruning the worktree registration.

## 0.5.0-alpha.0

**Source Control**

- Explicit scope filters and a search box in Source Control, along with a folder tree / flat list switch for changed files.
- Ignore selected changes for now, stored per repository in `workspace.json` without touching the working tree.
- Scroll to a repository section in Source Control from the left views, and reveal entries in Explorer, Source Control and Repositories from context menus.
- Push split buttons list unpushed commits and let you choose the destination remotes.

**Editor and files**

- File and diff tabs are unified with a file / changes / staged switcher.
- Search boxes in the Explorer and repository lists, plus hover tooltips on toolbar and filter buttons.
- File icons by extension and special file name in editor tabs and across the sidebar; redrawn commit graph icon.

**Terminal**

- Terminal sessions are grouped in a folder tree, numbered and renamable.
- New shells open at the workspace root, track shell cwd changes and refresh the folder tree accordingly.

**Tools and workspace**

- Detect locally installed apps and open files through an **Open with…** menu.
- Archive or ignore repositories from `workspace.json`.

**Fixes**

- Restore persisted appearance after hot reload remounts.
- Keep already absolute paths unchanged in the Explorer.
- Degraded watcher polls now see working-tree edits.

## 0.4.0

**In-app updates**

- GitTreeDesk checks GitHub Releases shortly after launch and on demand from **Help → Check for Updates…**, the About dialog, or the command palette.
- An available update shows its release notes and downloads in the background with a progress bar; **Restart and Update** installs it.
- Windows installs and the Linux AppImage update in place. macOS builds, the Linux deb and development builds report updates as unsupported and link to the release page.

**Layout and editor**

- Explorer and Source Control now dock side by side; each column can be collapsed and resized, and the layout is remembered between sessions (the legacy sidebar width and collapse settings migrate automatically).
- Selecting files stays in sync between the Explorer and Source Control columns.
- New tab layout setting: arrange editor, diff and commit graph tabs horizontally along the top or vertically down the left side. The tab context menu also offers a quick toggle.
- The terminal panel toggle sits above Settings in the activity bar, and the commit graph button moves to the status bar.
- The diff layout toggle stays in sync when the editor is narrow: the inline chip reflects the automatic fallback and side-by-side is disabled while the diff cannot show it.

**Source Control**

- Each group header carries a batch action: **Stage all in group** for unstaged and untracked files, **Unstage all in group** for staged files.
- Each repository section puts the commit box above its changed file list.

**Repositories**

- Repository checkboxes are hidden by default; click **Choose visible repositories** in the toolbar to reveal them, with select all / none and **Done selecting** on the right. Leaving selection restores the previous filter state.
- A scope filter switches the list between all, active (checked) and disabled (unchecked) repositories.

**Packaging**

- macOS releases ship the Apple Silicon disk image only; no Intel (x64) installer is published.
- Package builds on every platform work again: electron-builder rejected the updater dependency while its version came from the pnpm catalog and aborted before writing any artifact.
- Release uploads include the update channel manifests and blockmaps the updater reads.
- The release page leads with the download links, followed by the notes in English and then in Chinese.

## 0.4.0-alpha.2

**Packaging**

- macOS releases ship the Apple Silicon disk image only; no Intel (x64) installer is published.
- Package builds on every platform work again: electron-builder rejected the updater dependency while its version came from the pnpm catalog and aborted before writing any artifact.
- The release page leads with the download links, followed by the notes in English and then in Chinese.

## 0.4.0-alpha.1

**In-app updates**

- GitTreeDesk checks GitHub Releases shortly after launch and on demand from **Help → Check for Updates…**, the About dialog, or the command palette.
- An available update shows its release notes and downloads in the background with a progress bar; **Restart and Update** installs it.
- Windows installs and the Linux AppImage update in place. macOS builds, the Linux deb and development builds report updates as unsupported and link to the release page.
- Release uploads include the update channel manifests and blockmaps the updater reads.

## 0.3.0

**Explorer and tabs**

- Duplicate any file or folder from the explorer. The copy is named after the original with a localized suffix (`notes-copy.md`, then `notes-copy2.md` when that name is taken).
- Rename entries from the explorer context menu, with the platform shortcut shown next to the action: F2 on Windows and Linux, Return on macOS.
- Rename the open file from its tab. Pending changes are written first, and the tab follows the file to its new path. The tab menu also closes tabs to the left or right.

**Source Control**

- Group visibility and the repository scope now live in a display options menu (sliders icon) in the panel header, and whatever is still restricted appears as a removable chip under the title.
- A button in the same header folds every repository section at once; once everything is folded it expands it again.

**Recent workspaces**

- A workspace can be dropped from the welcome list with the × on its row, without opening it first.
- Opening a workspace whose folder no longer exists is reported, removes that entry and returns to the welcome list instead of surfacing a filesystem error.

**Packaging**

- Tags with a hyphen suffix, such as `v0.3.0-alpha.1`, publish as GitHub pre-releases.
- Release download links include a gh-proxy mirror.
- The app version is tracked only in the root `package.json`; packaging injects it into the desktop manifest, and a pre-flight job rejects a tag that disagrees with it.
- Typecheck, tests and the app build run in `ci.yml` on `main` and pull requests; `release.yml` keeps only the tag-triggered packaging and publishing.

## 0.2.0

The first release packaged for all three platforms — everything below ships in it.

**Workspace and repositories**

- Open any folder as a workspace. Repositories and worktrees are discovered as folders expand, cached in SQLite, and shown in one tree with per-repository status.
- Worktrees are managed from the tree: create one on a new or existing branch, remove a dirty one with a backup first, prune stale records, lock and unlock, or move the folder — uncommitted changes come along.
- Repositories view with branch, upstream, ahead/behind and dirty-state badges; push to one of several remotes.
- Submodules: status for each one in the tree, one-click recursive update with streamed output, URL sync, and add or deinitialize a submodule.
- Per-workspace trust prompt: untrusted roots suppress Git hooks and workspace-defined terminal commands.
- Workspace activity timeline in the graph pane: recent commits from the checked repositories, grouped by day, each row jumping into that repository's commit graph.

**Changes, commits, history**

- Multi-repository Source Control view: stage per file, hunk or single line, discard, amend, hook output surfaced in the Output panel.
- Merge, rebase (interactive rebase has a list editor where you drag a row to reorder it), cherry-pick, revert (one commit or a Ctrl/Cmd-selected batch), reset, stash, and conflict resolution in the editor and the diff view.
- Commit graph: lanes, ref chips, incoming/outgoing markers, paged and streamed history with a configurable window size, combinable filters, resizable lane column, commit details with per-file stats, history rewrite with backup refs and undo.
- Commit message drafts generated offline from the staged diff, or through a configured LLM provider.

**Editing and terminals**

- Monaco editor with syntax highlighting, TypeScript hints, and a split diff view with per-file history that follows the file across renames. Any two workspace files can be marked (Select for Compare / Compare with Selected) and opened side by side in that same diff viewer; image diffs switch between 2-up and an onion mode whose divider wipes across both versions. A folder — or the whole repository — can instead be compared with INDEX, HEAD or any ref (Compare Folder with…): its changed files are listed and each row opens that file's diff.
- Integrated terminals bound to a repository or worktree, with profiles, quick commands, and scrollback.

**Shell and settings**

- Command palette covering every action, keyboard shortcuts, an editable `keybindings.json`, and a keyboard reference page that detects conflicts and records key presses.
- Settings for theme, accent color, UI and graph density, Git binary path, LLM provider, and log verbosity.
- English and Simplified Chinese interfaces; the About dialog links to the project homepage and the release page.

**Packaging**

- Windows: NSIS installer and portable zip. macOS: dmg and zip for arm64 and x64, unsigned while notarization is deferred. Linux: AppImage and deb.
- Three-platform CI that packages, boots the packaged build headlessly, and reports performance budgets.
