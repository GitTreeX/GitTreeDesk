import { memo, useCallback, useEffect, useRef, type JSX, type KeyboardEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { WorkspaceSearchFileResult, WorkspaceSearchMatch } from '@gitreedesk/shared'
import { useEditor } from '../contexts/editor'
import { useSearch } from '../contexts/search'
import { useWorkspace } from '../contexts/workspace'
import {
  ChevronRightIcon,
  CollapseAllIcon,
  ExpandAllIcon,
  RestoreIcon,
  SearchIcon,
  XIcon
} from './icons'

function FlagToggle({
  label,
  title,
  active,
  onClick
}: {
  label: string
  title: string
  active: boolean
  onClick: () => void
}): JSX.Element {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      onClick={onClick}
      className={`flex h-5 min-w-5 items-center justify-center rounded px-1 font-mono text-[10px] leading-none ${
        active ? 'bg-accent text-white' : 'text-muted hover:bg-ink/10 hover:text-ink'
      }`}
    >
      {label}
    </button>
  )
}

/** Renders one result line, marking every matched range. */
function MatchText({ text, ranges }: { text: string; ranges: [number, number][] }): JSX.Element {
  if (ranges.length === 0) return <>{text}</>
  const parts: ReactNode[] = []
  let cursor = 0
  for (const [order, [from, to]] of ranges.entries()) {
    const start = Math.max(cursor, Math.min(from, text.length))
    const end = Math.max(start, Math.min(to, text.length))
    if (end <= start) continue
    if (start > cursor) parts.push(text.slice(cursor, start))
    parts.push(
      <mark key={`hit-${order}`} className="rounded-sm bg-accent/25 text-ink">
        {text.slice(start, end)}
      </mark>
    )
    cursor = end
  }
  if (cursor < text.length) parts.push(text.slice(cursor))
  return <>{parts}</>
}

function splitPath(path: string): { name: string; dir: string } {
  const slash = path.lastIndexOf('/')
  if (slash < 0) return { name: path, dir: '' }
  return { name: path.slice(slash + 1), dir: path.slice(0, slash) }
}

export function SearchSidebar(): JSX.Element {
  const { t } = useTranslation()
  const search = useSearch()
  const { descriptor } = useWorkspace()
  const editor = useEditor()
  const inputRef = useRef<HTMLInputElement | null>(null)
  const root = descriptor?.root ?? ''

  // Focus (and select the current query) when the panel is opened via shortcut or command.
  useEffect(() => {
    if (search.focusTicket === 0) return
    const input = inputRef.current
    if (input === null) return
    input.focus()
    input.select()
  }, [search.focusTicket])

  const openMatch = useCallback(
    (file: string, line: number | undefined): void => {
      if (root === '') return
      editor.openFile(`${root}/${file}`, line === undefined ? undefined : { line })
    },
    [editor, root]
  )
  const toggleFile = search.toggleFileCollapsed
  const onTogglePath = useCallback(
    (path: string): void => {
      toggleFile(path)
    },
    [toggleFile]
  )

  const onQueryKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== 'Escape' || search.query === '') return
    event.preventDefault()
    event.stopPropagation()
    search.setQuery('')
  }

  const results = search.results
  const files = results?.files ?? []
  const hasResults = files.length > 0
  const allCollapsed = hasResults && files.every((file) => search.collapsedFiles.has(file.path))
  const blank = search.query.trim().length === 0

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-9 shrink-0 items-center gap-1.5 border-b border-line px-2">
        <SearchIcon className="size-3.5 shrink-0 text-accent" />
        <span className="text-xs font-medium text-ink">{t('search.title')}</span>
        <span className="min-w-0 flex-1" />
        {hasResults && (
          <button
            type="button"
            title={allCollapsed ? t('search.expandAll') : t('search.collapseAll')}
            aria-label={allCollapsed ? t('search.expandAll') : t('search.collapseAll')}
            className="rounded p-1 text-muted hover:bg-ink/5 hover:text-ink"
            onClick={() => (allCollapsed ? search.expandAll() : search.collapseAll())}
          >
            {allCollapsed ? (
              <ExpandAllIcon className="size-4" />
            ) : (
              <CollapseAllIcon className="size-4" />
            )}
          </button>
        )}
        <button
          type="button"
          title={t('search.refresh')}
          aria-label={t('search.refresh')}
          disabled={blank}
          className="rounded p-1 text-muted hover:bg-ink/5 hover:text-ink disabled:opacity-40 disabled:hover:bg-transparent"
          onClick={search.refresh}
        >
          <RestoreIcon className="size-3.5" />
        </button>
      </header>

      <div className="shrink-0 space-y-1.5 border-b border-line p-2">
        <div className="relative">
          <input
            ref={inputRef}
            type="text"
            value={search.query}
            onChange={(event) => search.setQuery(event.target.value)}
            onKeyDown={onQueryKeyDown}
            placeholder={t('search.placeholder')}
            aria-label={t('search.placeholder')}
            spellCheck={false}
            autoComplete="off"
            className="h-7 w-full rounded border border-line bg-canvas pr-14 pl-2 text-xs text-ink outline-none placeholder:text-muted focus:border-accent"
          />
          <div className="absolute inset-y-0 right-1 flex items-center gap-0.5">
            <FlagToggle
              label="Aa"
              title={t('search.matchCase')}
              active={search.caseSensitive}
              onClick={() => search.setCaseSensitive(!search.caseSensitive)}
            />
            <FlagToggle
              label=".*"
              title={t('search.useRegex')}
              active={search.regex}
              onClick={() => search.setRegex(!search.regex)}
            />
          </div>
          {search.query !== '' && (
            <button
              type="button"
              title={t('search.clear')}
              aria-label={t('search.clear')}
              className="absolute top-1/2 right-14 -translate-y-1/2 rounded p-0.5 text-muted hover:text-ink"
              onClick={() => {
                search.setQuery('')
                inputRef.current?.focus()
              }}
            >
              <XIcon className="size-3" />
            </button>
          )}
        </div>
        <input
          type="text"
          value={search.include}
          onChange={(event) => search.setInclude(event.target.value)}
          placeholder={t('search.includePlaceholder')}
          aria-label={t('search.includeLabel')}
          title={t('search.includeLabel')}
          spellCheck={false}
          autoComplete="off"
          className="h-6 w-full rounded border border-line bg-canvas px-2 text-[11px] text-ink outline-none placeholder:text-muted focus:border-accent"
        />
        <input
          type="text"
          value={search.exclude}
          onChange={(event) => search.setExclude(event.target.value)}
          placeholder={t('search.excludePlaceholder')}
          aria-label={t('search.excludeLabel')}
          title={t('search.excludeLabel')}
          spellCheck={false}
          autoComplete="off"
          className="h-6 w-full rounded border border-line bg-canvas px-2 text-[11px] text-ink outline-none placeholder:text-muted focus:border-accent"
        />
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        {blank ? (
          <p className="px-3 py-4 text-xs leading-relaxed text-muted">{t('search.hint')}</p>
        ) : search.error !== null ? (
          <p className="px-3 py-4 text-xs text-danger">{t('search.failed', { message: search.error })}</p>
        ) : results?.invalidRegex !== undefined ? (
          <p className="px-3 py-4 text-xs break-words text-danger">
            {t('search.invalidRegex', { message: results.invalidRegex })}
          </p>
        ) : (
          <>
            {results !== null && !hasResults && search.status !== 'searching' && (
              <p className="px-3 py-4 text-xs text-muted">{t('search.noResults')}</p>
            )}
            {search.status === 'searching' && results === null && (
              <p className="px-3 py-4 text-xs text-muted">
                {search.scannedFiles > 0
                  ? t('search.searchingScanned', { scanned: search.scannedFiles })
                  : t('search.searching')}
              </p>
            )}
            {results !== null && (hasResults || search.status === 'searching') && (
              <p className="border-b border-line px-2.5 py-1.5 text-[11px] text-muted">
                {search.status === 'searching'
                  ? t('search.searchingProgress', {
                      scanned: search.scannedFiles,
                      matches: results.totalMatches,
                      files: results.files.length
                    })
                  : t('search.summary', {
                      matches: results.totalMatches,
                      files: results.files.length
                    })}
                {search.status !== 'searching' && results.truncated && (
                  <span> · {t('search.truncated')}</span>
                )}
              </p>
            )}
            {files.map((file) => (
              <FileGroup
                key={file.path}
                file={file}
                collapsed={search.collapsedFiles.has(file.path)}
                onTogglePath={onTogglePath}
                onOpenPath={openMatch}
              />
            ))}
          </>
        )}
      </div>
    </div>
  )
}

const FileGroup = memo(function FileGroup({
  file,
  collapsed,
  onTogglePath,
  onOpenPath
}: {
  file: WorkspaceSearchFileResult
  collapsed: boolean
  onTogglePath: (path: string) => void
  onOpenPath: (file: string, line: number | undefined) => void
}): JSX.Element {
  const { t } = useTranslation()
  const { name, dir } = splitPath(file.path)
  return (
    <section>
      <div className="flex items-center gap-0.5 pr-2 hover:bg-ink/5">
        <button
          type="button"
          aria-expanded={!collapsed}
          aria-label={collapsed ? t('search.expandFile') : t('search.collapseFile')}
          className="shrink-0 rounded p-1 text-muted hover:text-ink"
          onClick={() => onTogglePath(file.path)}
        >
          <ChevronRightIcon
            className={`size-3.5 transition-transform ${collapsed ? '' : 'rotate-90'}`}
          />
        </button>
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-1.5 py-1 text-left"
          title={file.path}
          onClick={() => onOpenPath(file.path, file.matches[0]?.line)}
        >
          <span className="shrink-0 max-w-[60%] truncate text-xs font-medium text-ink">
            {name}
          </span>
          {dir !== '' && <span className="min-w-0 flex-1 truncate text-[11px] text-muted">{dir}</span>}
          <span className="ml-auto shrink-0 rounded bg-ink/5 px-1 text-[10px] tabular-nums text-muted">
            {file.matches.length}
          </span>
        </button>
      </div>
      {!collapsed && (
        <ul>
          {file.matches.map((match: WorkspaceSearchMatch, index: number) => (
            <li key={`${match.line}-${index}`}>
              <button
                type="button"
                title={`${file.path}:${match.line}`}
                onClick={() => onOpenPath(file.path, match.line)}
                className="flex w-full items-start gap-2 py-0.5 pr-2 pl-7 text-left hover:bg-ink/5"
              >
                <span className="w-8 shrink-0 text-right font-mono text-[10px] leading-4 tabular-nums text-muted">
                  {match.line}
                </span>
                <span className="min-w-0 flex-1 truncate font-mono text-[11px] leading-4 text-ink">
                  <MatchText text={match.text} ranges={match.ranges} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
})