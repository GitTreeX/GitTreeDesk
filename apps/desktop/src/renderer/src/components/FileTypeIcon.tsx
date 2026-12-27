import type { JSX } from 'react'
import { fileIconKind, type FileIconKind } from '../lib/file-icons'

const TONE: Record<FileIconKind, string> = {
  default: 'text-muted',
  code: 'text-sky-500',
  web: 'text-orange-500',
  style: 'text-fuchsia-400',
  data: 'text-amber-500',
  markdown: 'text-sky-400',
  image: 'text-emerald-500',
  media: 'text-rose-400',
  config: 'text-violet-400',
  git: 'text-orange-500',
  docker: 'text-sky-400',
  env: 'text-amber-500',
  lock: 'text-rose-400',
  shell: 'text-emerald-400',
  database: 'text-cyan-500',
  archive: 'text-yellow-500',
  document: 'text-blue-400',
  pdf: 'text-red-500',
  font: 'text-purple-400',
  text: 'text-muted'
}

/** Plain folder silhouettes: closed and open. */
const FOLDER_CLOSED_PATH =
  'M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z'
const FOLDER_OPEN_PATH =
  'm6 14 1.45-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.55 6a2 2 0 0 1-1.94 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.93a2 2 0 0 1 1.66.9l.82 1.2a2 2 0 0 0 1.66.9H18a2 2 0 0 1 2 2v2'

/** Folder outline with its bottom-right corner left open for the repository branch. */
const REPO_FOLDER_PATH =
  'M8.9 17H4a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2h3.5a2 2 0 0 1 1.66.9l.82 1.2a2 2 0 0 0 1.66.9h7.96a2 2 0 0 1 2 2v4.4'
const REPO_TONE = 'text-accent'

export interface FileTypeIconProps {
  name: string
  isDir?: boolean
  /** Marks a directory that is a git checkout root (repository, worktree or submodule). */
  isRepo?: boolean
  /** Draws the repository folder muted, e.g. for a repository excluded from discovery. */
  dimmed?: boolean
  expanded?: boolean
  className?: string
}

/** File/folder glyph chosen from the entry name; colors stay subdued in both themes. */
export function FileTypeIcon({
  name,
  isDir = false,
  isRepo = false,
  dimmed = false,
  expanded = false,
  className
}: FileTypeIconProps): JSX.Element {
  const kind = fileIconKind(name, isDir)
  const repoDir = isDir && isRepo
  const tone = repoDir ? (dimmed ? TONE.default : REPO_TONE) : TONE[kind]
  const size = className ?? 'size-4'
  const svgProps = {
    className: `${size} shrink-0 ${tone}`,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.75,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true
  }

  if (repoDir) {
    // A git branch seated in the folder's open bottom-right corner: the folder
    // silhouette stays readable and the branch marks it as a checkout root. The
    // silhouette is shared by both expansion states (the chevron shows expansion).
    return (
      <svg {...svgProps}>
        <path d={REPO_FOLDER_PATH} />
        <circle cx="12.3" cy="9.45" r="1.7" />
        <circle cx="12.3" cy="20.5" r="1.7" />
        <circle cx="19" cy="15.7" r="1.7" />
        <path d="M12.3 11.15v7.65" />
        <path d="M12.3 13.2c0 2.4 3.8 3.3 5.4 1.4" />
      </svg>
    )
  }

  if (isDir && kind === 'default') {
    return (
      <svg {...svgProps}>
        <path d={expanded ? FOLDER_OPEN_PATH : FOLDER_CLOSED_PATH} />
      </svg>
    )
  }

  // Special folders (.git, .vscode, ...) and every file share the symbol body below.
  return (
    <svg {...svgProps}>
      {!isDir && (
        <>
          <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
          <path d="M15 2v5h5" />
        </>
      )}
      {kind === 'default' && <path d="M9 13h4M9 16h3" />}
      {kind === 'code' && (
        <>
          <path d="m10.5 12-2 2 2 2" />
          <path d="m13.5 12 2 2-2 2" />
        </>
      )}
      {kind === 'web' && (
        <>
          <circle cx="12" cy="14" r="3" />
          <path d="M9 14h6M12 11v6" />
        </>
      )}
      {kind === 'style' && <path d="M12 11c-1.7 2.1-2.5 3.4-2.5 4.6a2.5 2.5 0 0 0 5 0c0-1.2-.8-2.5-2.5-4.6Z" />}
      {kind === 'data' && (
        <>
          <path d="M10.5 11c-1 0-1 .7-1 1.4v1.2c0 .7 0 1.4-1 1.4" />
          <path d="M13.5 11c1 0 1 .7 1 1.4v1.2c0 .7 0 1.4 1 1.4" />
        </>
      )}
      {kind === 'markdown' && (
        <>
          <path d="M8.5 16v-5.5l1.8 2 1.8-2V16" />
          <path d="M15 11v5M13.7 14.7 15 16l1.3-1.3" />
        </>
      )}
      {kind === 'image' && (
        <>
          <circle cx="10" cy="12.3" r="0.9" />
          <path d="m8.5 16.5 2-2 1.5 1.5 2.3-2.8 1.7 2" />
        </>
      )}
      {kind === 'media' && <path d="m11 12.5 3.5 2.2-3.5 2.2Z" />}
      {kind === 'config' && (
        <>
          <path d="M9 12h6M9 16h6" />
          <circle cx="10.5" cy="12" r="1" />
          <circle cx="13.5" cy="16" r="1" />
        </>
      )}
      {kind === 'git' && (
        <>
          <circle cx="10.5" cy="11.5" r="1.3" />
          <circle cx="10.5" cy="16.5" r="1.3" />
          <circle cx="14.5" cy="13.5" r="1.3" />
          <path d="M10.5 12.8v2.4" />
          <path d="M14.5 14.8c0-1.2-1.7-.8-3-1.1" />
        </>
      )}
      {kind === 'docker' && (
        <>
          <rect x="8.5" y="11.5" width="3" height="2.5" rx="0.5" />
          <rect x="12" y="11.5" width="3" height="2.5" rx="0.5" />
          <rect x="10.2" y="14.2" width="3" height="2.5" rx="0.5" />
        </>
      )}
      {kind === 'env' && (
        <>
          <circle cx="10.5" cy="13.5" r="2" />
          <path d="m12 14.5 4 3.5M14.5 16l1.3-1.3" />
        </>
      )}
      {kind === 'lock' && (
        <>
          <rect x="9" y="12" width="6" height="5" rx="1" />
          <path d="M10.3 12v-1.2a1.7 1.7 0 0 1 3.4 0V12" />
        </>
      )}
      {kind === 'shell' && <path d="m9.5 11.5 2.2 2.2-2.2 2.2M13 16h2.5" />}
      {kind === 'database' && (
        <>
          <ellipse cx="12" cy="11.5" rx="3.2" ry="1.2" />
          <path d="M8.8 11.5v3.5c0 .7 1.4 1.3 3.2 1.3s3.2-.6 3.2-1.3v-3.5" />
          <path d="M8.8 13.2c0 .7 1.4 1.3 3.2 1.3s3.2-.6 3.2-1.3" />
        </>
      )}
      {kind === 'archive' && (
        <>
          <rect x="8.5" y="11.5" width="7" height="5.5" rx="1" />
          <path d="M12 11.5v2M12 14.5v1" />
        </>
      )}
      {kind === 'document' && <path d="M9 12h6M9 15h4" />}
      {kind === 'pdf' && <path d="M9 16v-4.5h2a1.5 1.5 0 0 1 0 3H9M14 11.5V16" />}
      {kind === 'font' && <path d="m10 16 2-5.5 2 5.5M10.7 14.2h2.6" />}
      {kind === 'text' && <path d="M9 12h6M9 15h6" />}
    </svg>
  )
}