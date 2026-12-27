import { useCallback, useMemo, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { RepoRecord, RepoStatus } from '@gitreedesk/shared'
import { isRepoArchived } from '@gitreedesk/shared'
import { repoInfoOf, scmDiffSpec, useEditor } from '../contexts/editor'
import { useWorkspace } from '../contexts/workspace'
import { notify } from '../notify'
import { useUntrackedChildren } from '../use-untracked-children'
import { buildIgnoredModel, type IgnoredChangeEntry, type ScmRow } from '../tree/scm-model'
import { IgnoreIcon, RepoIcon, RestoreIcon } from './icons'

const NO_RECORDS: readonly RepoRecord[] = []
const NO_PATTERNS: readonly string[] = []
const LETTER_TONE: Record<string, string> = {
  M: 'text-warn',
  T: 'text-warn',
  A: 'text-success',
  U: 'text-success',
  D: 'text-danger',
  R: 'text-accent',
  C: 'text-accent'
}

/**
 * The "Ignored for now" tab: local-only patterns from `workspace.json` and whatever
 * changes they currently hide. Rows open a read-only diff preview.
 */
export function IgnoredView(): JSX.Element {
  const { t } = useTranslation()
  const { descriptor, statuses, setIgnoredChanges } = useWorkspace()
  const editor = useEditor()
  const records = descriptor?.records ?? NO_RECORDS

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
    (record: RepoRecord, row: ScmRow): void => {
      const spec = scmDiffSpec(row)
      if (spec === null) return
      editor.openDiff(repoInfoOf(record), spec, { readOnly: true })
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
        {sections.map((section) => (
          <section key={section.key} aria-label={section.record.name}>
            <div className="sticky top-0 z-10 flex h-7 items-center gap-1.5 border-b border-line bg-panel px-2 text-xs">
              <RepoIcon className="size-3.5 shrink-0 text-muted" />
              <span className="min-w-0 truncate font-semibold text-ink">{section.record.name}</span>
              {section.record.relPath !== '' && (
                <span className="min-w-0 truncate font-mono text-[11px] text-muted">
                  {section.record.relPath}
                </span>
              )}
            </div>
            {section.entries.map((entry) => (
              <IgnoredEntry
                key={entry.pattern}
                entry={entry}
                onRestore={() => restore(section.record, entry.pattern)}
                onPreview={(row) => preview(section.record, row)}
              />
            ))}
          </section>
        ))}
      </div>
    </div>
  )
}

function IgnoredEntry({
  entry,
  onRestore,
  onPreview
}: {
  entry: IgnoredChangeEntry
  onRestore: () => void
  onPreview: (row: ScmRow) => void
}): JSX.Element {
  const { t } = useTranslation()
  return (
    <div className="border-b border-line/60">
      <div className="group/ignored flex h-7 items-center gap-1.5 pr-1 pl-2 text-xs hover:bg-ink/5">
        <IgnoreIcon className="size-3.5 shrink-0 text-muted" />
        <span className="min-w-0 truncate font-mono text-ink" title={entry.pattern}>
          {entry.pattern}
        </span>
        {entry.stale && (
          <span className="shrink-0 text-[11px] text-muted" title={t('scm.ignoredStaleHint')}>
            · {t('scm.ignoredStale')}
          </span>
        )}
        <span className="min-w-0 flex-1" />
        <button
          type="button"
          title={t('scm.ignoredRestore')}
          className={`shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-xs text-accent hover:bg-accent/10 ${
            entry.stale ? 'flex' : 'hidden group-hover/ignored:flex'
          }`}
          onClick={onRestore}
        >
          <RestoreIcon className="size-3.5" />
          {t('scm.ignoredRestore')}
        </button>
      </div>
      {entry.rows.length > 0 && (
        <div className="ml-1.5 border-l-2 border-ink/10">
          {entry.rows.map((row) => (
            <button
              key={row.id}
              type="button"
              title={`${row.dir}${row.dir === '' ? '' : '/'}${row.name}`}
              className="flex w-full cursor-default items-center gap-1.5 px-2 py-1 text-left text-sm hover:bg-ink/5"
              onClick={() => onPreview(row)}
            >
              <span className={`w-3 shrink-0 text-center font-mono text-xs ${LETTER_TONE[row.letter] ?? 'text-muted'}`}>
                {row.letter}
              </span>
              <span className="max-w-[45%] min-w-0 shrink-0 truncate text-ink">{row.name}</span>
              {row.dir !== '' && (
                <span className="min-w-0 truncate font-mono text-xs text-muted">{row.dir}</span>
              )}
              <span className="min-w-0 flex-1" />
              <span className="shrink-0 text-[11px] text-muted">{t(`scm.groups.${row.group}`)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}