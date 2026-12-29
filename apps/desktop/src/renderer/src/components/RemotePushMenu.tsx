import { useCallback, useState, type JSX, type MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { api } from '../api'
import { errorText } from '../lib/reporting'
import { notify } from '../notify'
import { ContextMenu, type ContextMenuItem } from './ContextMenu'
import { ChevronRightIcon } from './icons'

export interface RemotePushMenuProps {
  gitDir: string
  /** Main button contents: text, an icon, or both. */
  mainContent: JSX.Element | string
  mainTitle: string
  mainAriaLabel?: string
  mainClassName: string
  caretClassName: string
  wrapperClassName?: string
  disabled?: boolean
  /** Runs the regular push flow (dialog with remote checkboxes). */
  onMain: () => void
  /** Runs a direct push to the chosen remotes: one remote or every configured remote. */
  onPush: (remotes: readonly string[]) => void
}

/**
 * Push button with a caret that lists every configured remote plus "push to all remotes".
 * Remotes are loaded lazily the first time the caret menu opens.
 */
export function RemotePushMenu({
  gitDir,
  mainContent,
  mainTitle,
  mainAriaLabel,
  mainClassName,
  caretClassName,
  wrapperClassName,
  disabled = false,
  onMain,
  onPush
}: RemotePushMenuProps): JSX.Element {
  const { t } = useTranslation()
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const [remotes, setRemotes] = useState<readonly string[] | null>(null)

  const openMenu = useCallback(
    (event: MouseEvent<HTMLButtonElement>): void => {
      event.stopPropagation()
      const rect = event.currentTarget.getBoundingClientRect()
      setMenu({ x: rect.left, y: rect.bottom + 2 })
      if (remotes !== null) return
      void api.invoke('git:remotes', { gitDir }).then(
        (result) => {
          setRemotes(result.remotes.map((remote) => remote.name))
        },
        (failure: unknown) => {
          setMenu(null)
          notify({ message: errorText(failure, t), tone: 'error' })
        }
      )
    },
    [gitDir, remotes, t]
  )

  const items: ContextMenuItem[] =
    remotes === null
      ? [{ label: t('sync.loadingRemotes'), disabled: true }]
      : remotes.length === 0
        ? [{ label: t('sync.noRemote'), disabled: true }]
        : [
            ...remotes.map((remote) => ({
              label: t('sync.pushToRemote', { remote }),
              onSelect: () => onPush([remote])
            })),
            ...(remotes.length > 1
              ? [
                  { separator: true, label: '' },
                  {
                    label: t('sync.pushToAll', { count: remotes.length }),
                    onSelect: () => onPush(remotes)
                  }
                ]
              : [])
          ]

  return (
    <span className={`inline-flex items-stretch ${wrapperClassName ?? ''}`}>
      <button
        type="button"
        title={mainTitle}
        aria-label={mainAriaLabel ?? mainTitle}
        disabled={disabled}
        className={mainClassName}
        onClick={(event) => {
          event.stopPropagation()
          onMain()
        }}
      >
        {mainContent}
      </button>
      <button
        type="button"
        title={t('sync.choosePushTarget')}
        aria-label={t('sync.choosePushTarget')}
        aria-haspopup="menu"
        disabled={disabled}
        className={`inline-flex items-center justify-center ${caretClassName}`}
        onClick={openMenu}
      >
        <ChevronRightIcon className="size-3 shrink-0 rotate-90" />
      </button>
      {menu !== null && (
        <ContextMenu x={menu.x} y={menu.y} items={items} onClose={() => setMenu(null)} />
      )}
    </span>
  )
}