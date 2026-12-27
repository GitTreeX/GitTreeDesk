import { useCallback, useMemo, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import {
  isRepoArchived,
  normalizeIgnoredPattern,
  type RepoRecord,
  type RepoStatus
} from '@gitreedesk/shared'
import { repoInfoOf, scmDiffSpec, useEditor } from '../contexts/editor'
import { useWorkspace } from '../contexts/workspace'
import { notify } from '../notify'
import { useUntrackedChildren } from '../use-untracked-children'
import {
  buildIgnoredModel,
  type IgnoredChangeEntry,
  type ScmGroup,
  type ScmRow
} from '../tree/scm-model'
import { buildScmFileNodes, type ScmFileNode } from '../tree/scm-tree'
import { FileTypeIcon } from './FileTypeIcon'
import { ChevronRightIcon, IgnoreIcon, RepoIcon, RestoreIcon } from './icons'

const NO_RECORDS: readonly RepoRecord[] = []
const NO_PATTERNS: readonly string[] = []
const LETTER_TONE: Record<string, string> = {
  M: 'text-warn',
  T: 'text-warn',
  A: 'text-success',
  U: 'text-success',
  D: 'text-danger',
  '!': 'text-danger',
  R: 'text-accent',
  C: 'text-accent'
}

type IgnoredTarget =
  | { kind: 'file'; name: string; dir: string; normalized: string }
  | { kind: 'dir'; name: string; dir: string; normalized: string }
  | { kind: 'rule'; name: string; normalized: string }

function splitPath(path: string): { name: string; dir: string } {
  const slash = path.lastIndexOf('/')
  if (slash === -1) return { name: path, dir: '' }
  return { name: path.slice(slash + 1), dir: path.slice(0, slash) }
}

/** What an ignored pattern points at: one file, a folder, or a wildcard rule. */
function targetOf(entry: IgnoredChangeEntry): IgnoredTarget {
  const raw = entry.pattern.trim().replace(/\\/g, '/')
  const normalized = normalizeIgnoredPattern(entry.pattern) ?? raw.replace(/^\/+|\/+$/g, '')
  const { name, dir } = splitPath(normalized)
  if (/[*?]/.test(normalized)) return { kind: 'rule', name: entry.pattern, normalized }

  const rows = entry.rows
  const allSameFile =
    rows.length > 0 &&
    rows.every(
      (row) => !row.path.endsWith('/') && row.path.replace(/\/+$/, '') === normalized
    )
  if (allSameFile) return { kind: 'file', name, dir, normalized }

  const trimmed = raw.replace(/\/+$/, '')
  const inside = (path: string): boolean => {
    const clean = path.replace(/\/+$/, '')
    return clean === trimmed || clean.startsWith(`${trimmed}/`)
  }
  const hasContents = rows.some((row) => row.path.replace(/\/+$/, '').startsWith(`${trimmed}/`))
  const isDirRow = rows.some(
    (row) => row.path.endsWith('/') && row.path.replace(/\/+$/, '') === trimmed
  )
  if (raw.endsWith('/') || (rows.length > 0 && rows.every((row) => inside(row.path)) && (hasContents || isDirRow))) {
    return { kind: 'dir', name, dir, normalized }
  }
  return { kind: 'rule', name: entry.pattern, normalized }
}

function ignoredEntryKey(sectionKey: string, pattern: string): string {
  return `ignored-entry:${sectionKey}\u0000${pattern}`
}

function GroupTag({ group }: { group: ScmGroup }): JSX.Element {
  const { t } = useTranslation()
  return (
    <span className="shrink-0 rounded bg-ink/5 px-1 text-[10px] leading-4 text-muted">
      {t(`scm.groups.${group}`)}
    </span>
  )
}

/**
 * The "Ignored for now" tab: local-only patterns from `workspace.json` grouped by
 * repository. Each pattern is shown as the folder, file or rule it targets, with
 * its hidden changes underneath as a tree; files open a read-only diff preview.
 */
export function IgnoredView(): JSX.Element {
  const { t } = useTranslation()
  const { descriptor, statuses, setIgnoredChanges } = useWorkspace()
  const editor = useEditor()
  const records = descriptor?.records ?? NO_RECORDS
  const [collapsedKeys, setCollapsedKeys] = useState<ReadonlySet<string>>(new Set())
  // Ignored folders and rules start collapsed; the set records which ones were opened.
  const [expandedEntries, setExpandedEntries] = useState<ReadonlySet<string>>(new Set())

  const statusFor = useCallback(
    (record: RepoRecord): RepoStatus | null => statuses.get(record.gitDir)?.status ?? null,
    [statuses]
  )
  const ignoredFor = useCallback(
    (record: RepoRecord): readonly string[] =>
      descriptor?.config.ignoredChanges[record.relPath] ?? NO_PATTERNS,
    [descriptor]
  )

  const isArchived = useCallback(
    (record: RepoRecord): boolean => isRepoArchived(descriptor?.config, record.relPath),
    [descriptor]
  )

  const untrackedChildren = useUntrackedChildren(records, statuses)
  const untrackedChildrenFor = useCallback(
    (record: RepoRecord, dirPath: string): readonly string[] | undefined =>
      untrackedChildren.get(`${record.gitDir}\0${dirPath}`),
    [untrackedChildren]
  )

  const sections = useMemo(
    () =>
      buildIgnoredModel({
        records,
        statusFor,
        ignoredFor,
        isArchived,
        untrackedChildrenFor
      }),
    [records, statusFor, ignoredFor, isArchived, untrackedChildrenFor]
  )

  const toggleCollapsed = useCallback((key: string): void => {
    setCollapsedKeys((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }, [])

  const toggleExpanded = useCallback((key: string): void => {
    setExpandedEntries((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }, [])

  const restore = useCallback(
    (record: RepoRecord, pattern: string): void => {
      const current = descriptor?.config.ignoredChanges[record.relPath] ?? []
      const next = current.filter((entry) => entry !== pattern)
      void setIgnoredChanges(record.relPath, next).then(() => {
        notify({ message: t('scm.ignoredRestored', { pattern }) })
      })
    },
    [descriptor, setIgnoredChanges, t]
  )

  const preview = useCallback(
    (record: RepoRecord, row: ScmRow, previewTab: boolean): void => {
      const spec = scmDiffSpec(row)
      if (spec === null) return
      // Click opens the shared italic preview tab; double-click pins a regular tab,
      // matching the Source Control change list.
      editor.openDiff(repoInfoOf(record), spec, { readOnly: true, preview: previewTab })
    },
    [editor]
  )

  const hasEntries = sections.length > 0

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {hasEntries && (
        <p className="shrink-0 border-b border-line px-3 py-1.5 text-xs text-muted">
          {t('scm.ignoredHint')}
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-auto" role="list" aria-label={t('scm.tabIgnored')}>
        {!hasEntries && <p className="px-3 py-4 text-sm text-muted">{t('scm.ignoredEmpty')}</p>}
        {sections.map((section) => {
          const totalRows = section.entries.reduce((sum, entry) => sum + entry.rows.length, 0)
          return (
            <section
              key={section.key}
              aria-label={section.record.name}
              className="border-b border-line/80 last:border-b-0"
            >
              <div className="sticky top-0 z-10 flex h-8 items-center gap-1.5 border-b border-line bg-canvas px-2">
                <RepoIcon className="size-3.5 shrink-0 text-accent" />
                <span className="min-w-0 shrink truncate text-[13px] font-semibold text-ink">
                  {section.record.name}
                </span>
                {section.record.relPath !== '' ? (
                  <span
                    title={section.record.path}
                    className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted"
                  >
                    {section.record.relPath}
                  </span>
                ) : (
                  <span className="min-w-0 flex-1" />
                )}
                {totalRows > 0 && (
                  <span
                    title={t('scm.changedFiles', { count: totalRows })}
                    className="shrink-0 rounded-full bg-ink/10 px-1.5 text-[11px] leading-4 font-medium text-muted tabular-nums"
                  >
                    {totalRows}
                  </span>
                )}
              </div>
              <div className="my-1 ml-1.5 border-l-2 border-ink/10">
                {section.entries.map((entry) => {
                  const entryKey = ignoredEntryKey(section.key, entry.pattern)
                  return (
                    <IgnoredEntry
                      key={entry.pattern}
                      sectionKey={section.key}
                      entry={entry}
                      expanded={expandedEntries.has(entryKey)}
                      collapsedKeys={collapsedKeys}
                      onToggleExpanded={() => toggleExpanded(entryKey)}
                      onToggleDir={toggleCollapsed}
                      onRestore={() => restore(section.record, entry.pattern)}
                      onPreview={(row, previewTab) => preview(section.record, row, previewTab)}
                    />
                  )
                })}
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}

function IgnoredEntry({
  sectionKey,
  entry,
  expanded,
  collapsedKeys,
  onToggleExpanded,
  onToggleDir,
  onRestore,
  onPreview
}: {
  sectionKey: string
  entry: IgnoredChangeEntry
  expanded: boolean
  collapsedKeys: ReadonlySet<string>
  onToggleExpanded: () => void
  onToggleDir: (key: string) => void
  onRestore: () => void
  onPreview: (row: ScmRow, previewTab: boolean) => void
}): JSX.Element {
  const { t } = useTranslation()
  const target = targetOf(entry)

  // A folder entry already names the folder; list its contents relative to it.
  const contentRows =
    target.kind === 'dir'
      ? entry.rows.filter((row) => row.path.replace(/\/+$/, '') !== target.normalized)
      : entry.rows
  const nodes = buildScmFileNodes(contentRows, {
    sectionKey: `${sectionKey}\u0000${entry.pattern}`,
    group: 'ignored',
    isCollapsed: (key) => collapsedKeys.has(key),
    ...(target.kind === 'dir' ? { rootDir: target.normalized } : {})
  })
  const collapsible = target.kind !== 'file' && nodes.length > 0
  const collapsed = collapsible && !expanded
  const fileRow = target.kind === 'file' ? entry.rows[0] : undefined
  const showChildren = target.kind !== 'file' && !collapsed && nodes.length > 0
  const count = entry.rows.length

  const restoreButton = (always: boolean): JSX.Element => (
    <button
      type="button"
      title={t('scm.ignoredRestore')}
      className={`shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-accent hover:bg-accent/10 ${
        always || entry.stale ? 'flex' : 'hidden group-hover/ignored:flex group-focus-within/ignored:flex'
      }`}
      onMouseDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation()
        onRestore()
      }}
    >
      <RestoreIcon className="size-3.5" />
      {t('scm.ignoredRestore')}
    </button>
  )

  const header =
    target.kind === 'file' && fileRow !== undefined ? (
      <div
        title={entry.pattern}
        className="group/ignored flex h-7 cursor-default items-center gap-1.5 pr-1.5 pl-2 text-sm select-none hover:bg-ink/5"
        onMouseDown={(event) => event.stopPropagation()}
        onClick={() => onPreview(fileRow, true)}
        onDoubleClick={() => onPreview(fileRow, false)}
      >
        <span
          className={`w-3 shrink-0 text-center font-mono text-xs ${LETTER_TONE[fileRow.letter] ?? 'text-muted'}`}
        >
          {fileRow.letter}
        </span>
        <FileTypeIcon name={target.name} className="size-3.5" />
        <span className="min-w-0 max-w-[50%] shrink-0 truncate text-ink">{target.name}</span>
        {target.dir !== '' ? (
          <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted">{target.dir}</span>
        ) : (
          <span className="min-w-0 flex-1" />
        )}
        <GroupTag group={fileRow.group} />
        {restoreButton(false)}
      </div>
    ) : (
      <div
        title={entry.pattern}
        className={`group/ignored flex h-7 cursor-default items-center gap-1.5 pr-1.5 pl-1 text-sm select-none hover:bg-ink/5 ${
          collapsible ? '' : 'pl-2'
        }`}
        onClick={() => {
          if (collapsible) onToggleExpanded()
        }}
      >
        {collapsible && (
          <span className="flex w-4 shrink-0 justify-center text-muted">
            <ChevronRightIcon className={`size-3 ${collapsed ? '' : 'rotate-90'}`} />
          </span>
        )}
        {target.kind === 'dir' ? (
          <FileTypeIcon name={target.name} isDir expanded={!collapsed} className="size-3.5" />
        ) : (
          <IgnoreIcon className="size-3.5 shrink-0 text-muted" />
        )}
        {target.kind === 'dir' ? (
          <>
            <span className="min-w-0 max-w-[45%] shrink-0 truncate font-medium text-ink">
              {target.name}
            </span>
            {target.dir !== '' ? (
              <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted">
                {target.dir}
              </span>
            ) : (
              <span className="min-w-0 flex-1" />
            )}
          </>
        ) : (
          <>
            <span className="min-w-0 flex-1 truncate font-mono text-xs text-ink">{target.name}</span>
            <span className="shrink-0 rounded border border-line px-1 text-[10px] leading-4 text-muted">
              {t('scm.ignoredRule')}
            </span>
          </>
        )}
        {entry.stale && (
          <span className="shrink-0 text-[11px] text-muted" title={t('scm.ignoredStaleHint')}>
            · {t('scm.ignoredStale')}
          </span>
        )}
        {count > 0 && (
          <span className="shrink-0 rounded-full bg-ink/10 px-1.5 text-[11px] leading-4 font-medium text-muted tabular-nums">
            {count}
          </span>
        )}
        {restoreButton(false)}
      </div>
    )

  return (
    <div className="border-b border-line/50 last:border-b-0">
      {header}
      {showChildren && (
        <div className="ml-3 border-l border-line/70">
          {nodes.map((node) =>
            node.kind === 'dir' ? (
              <IgnoredDirNode
                key={node.key}
                node={node}
                collapsedKeys={collapsedKeys}
                onToggle={onToggleDir}
              />
            ) : (
              <IgnoredFileRow
                key={node.row.id}
                row={node.row}
                depth={node.depth}
                onPreview={onPreview}
              />
            )
          )}
        </div>
      )}
    </div>
  )
}

function IgnoredDirNode({
  node,
  collapsedKeys,
  onToggle
}: {
  node: Extract<ScmFileNode, { kind: 'dir' }>
  collapsedKeys: ReadonlySet<string>
  onToggle: (key: string) => void
}): JSX.Element {
  const collapsed = collapsedKeys.has(node.key)
  return (
    <div
      className="flex h-7 cursor-default items-center gap-1.5 pr-1.5 text-sm text-muted select-none hover:bg-ink/5"
      style={{ paddingLeft: 6 + node.depth * 14 }}
      onClick={() => onToggle(node.key)}
    >
      <ChevronRightIcon className={`size-3 shrink-0 ${collapsed ? '' : 'rotate-90'}`} />
      <FileTypeIcon name={node.name} isDir expanded={!collapsed} className="size-3.5" />
      <span className="min-w-0 truncate text-ink">{node.name}</span>
      <span className="shrink-0 rounded-full bg-ink/10 px-1.5 text-[11px] leading-4 text-muted tabular-nums">
        {node.count}
      </span>
    </div>
  )
}

function IgnoredFileRow({
  row,
  depth,
  onPreview
}: {
  row: ScmRow
  depth: number
  onPreview: (row: ScmRow, previewTab: boolean) => void
}): JSX.Element {
  return (
    <div
      title={`${row.dir}${row.dir === '' ? '' : '/'}${row.name}`}
      className="flex h-7 cursor-default items-center gap-1.5 pr-1.5 text-sm select-none hover:bg-ink/5"
      style={{ paddingLeft: 6 + depth * 14 }}
      onClick={() => onPreview(row, true)}
      onDoubleClick={() => onPreview(row, false)}
    >
      <span
        className={`w-3 shrink-0 text-center font-mono text-xs ${LETTER_TONE[row.letter] ?? 'text-muted'}`}
      >
        {row.letter}
      </span>
      <FileTypeIcon name={row.name} className="size-3.5" />
      <span className="min-w-0 truncate text-ink">{row.name}</span>
      <span className="min-w-0 flex-1" />
      <GroupTag group={row.group} />
    </div>
  )
}