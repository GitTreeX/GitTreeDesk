import type { JSX, ReactNode } from 'react'

/** Marks every occurrence of the filter text inside a label (case-insensitive). */
export function HighlightText({ text, query }: { text: string; query: string }): JSX.Element {
  const needle = query.trim().toLowerCase()
  if (needle.length === 0 || needle.includes('/')) return <>{text}</>
  const lower = text.toLowerCase()
  const parts: ReactNode[] = []
  let from = 0
  for (;;) {
    const at = lower.indexOf(needle, from)
    if (at < 0) break
    if (at > from) parts.push(text.slice(from, at))
    parts.push(
      <mark key={at} className="rounded-sm bg-accent/25 text-ink">
        {text.slice(at, at + needle.length)}
      </mark>
    )
    from = at + needle.length
  }
  if (from === 0) return <>{text}</>
  if (from < text.length) parts.push(text.slice(from))
  return <>{parts}</>
}