import { useEffect, useMemo, useRef, useState, type JSX, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import {
  isRepoArchived,
  type RepoRecord,
  type RepoStatusSnapshot,
  type WorkspaceConfig
} from '@gitreedesk/shared'
import { branchLabel } from './RepoBadges'
import { SearchIcon } from './icons'

const MAX_RESULTS = 80

export interface RepoPickerDialogProps {
  title?: string
  records: readonly RepoRecord[]
  config?: WorkspaceConfig
  statuses: ReadonlyMap<string, RepoStatusSnapshot>
  filter?: (record: RepoRecord) => boolean
  onChoose: (record: RepoRecord) => void
  onCancel: () => void
}

/** Searchable single-choice repository list used by repo-less global commands. */
export function RepoPickerDialog({
  title,
  records,
  config,
  statuses,
  filter,
  onChoose,
  onCancel
}: RepoPickerDialogProps): JSX.Element {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const listRef = useRef<HTMLUListElement | null>(null)

  const candidates = useMemo(() => {
    return records.filter(
      (record) =>
        record.gitDir.length > 0 &&
        !isRepoArchived(config, record.relPath) &&
        (filter === undefined || filter(record))
    )
  }, [records, config, filter])

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const list =
      needle === ''
        ? candidates
        : candidates.filter(
            (record) =>
              record.name.toLowerCase().includes(needle) ||
              record.relPath.toLowerCase().includes(needle)
          )
    return list.slice(0, MAX_RESULTS)
  }, [candidates, query])

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  useEffect(() => {
    setSelected(0)
  }, [query])

  useEffect(() => {
    const row = listRef.current?.children[selected]
    if (row instanceof HTMLElement) row.scrollIntoView({ block: 'nearest' })
  }, [selected, matches])

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setSelected((current) => Math.min(current + 1, Math.max(0, matches.length - 1)))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setSelected((current) => Math.max(current - 1, 0))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const choice = matches[selected]
      if (choice !== undefined) onChoose(choice)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      onCancel()
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-center bg-black/40 pt-24"
      onMouseDown={onCancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title ?? t('repoPicker.title')}
        className="h-fit w-full max-w-lg overflow-hidden rounded-lg border border-line bg-panel shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="border-b border-line px-3 py-2 text-sm font-medium text-ink">
          {title ?? t('repoPicker.title')}
        </div>
        <div className="flex items-center gap-2 border-b border-line px-3 py-2">
          <SearchIcon className="size-4 shrink-0 text-muted" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder={t('repoPicker.placeholder')}
            aria-label={t('repoPicker.placeholder')}
            className="w-full bg-transparent text-sm text-ink outline-none placeholder:text-muted"
          />
        </div>
        {matches.length === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-muted">{t('repoPicker.noResults')}</p>
        ) : (
          <ul ref={listRef} role="listbox" className="max-h-80 overflow-y-auto py-1">
            {matches.map((record, index) => {
              const status = statuses.get(record.gitDir)?.status ?? null
              const label = branchLabel(record, status)
              return (
                <li key={record.path} role="option" aria-selected={index === selected}>
                  <button
                    type="button"
                    onMouseMove={() => setSelected(index)}
                    onClick={() => onChoose(record)}
                    className={`flex w-full items-baseline gap-3 px-3 py-1.5 text-left text-sm ${
                      index === selected ? 'bg-ink/5 text-ink' : 'text-ink'
                    }`}
                  >
                    <span className="shrink-0 font-medium">{record.name}</span>
                    <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted">
                      {record.relPath === '' ? '.' : record.relPath}
                    </span>
                    {label !== '' && (
                      <span className="max-w-[30%] shrink-0 truncate font-mono text-xs text-muted">
                        {label}
                      </span>
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}