import { useTranslation } from 'react-i18next'
import type { ConflictSide } from '@gitreedesk/shared'
import type { JSX } from 'react'
import type { ScmGroup } from '../tree/scm-model'
import {
  CheckSquareIcon,
  IgnoreIcon,
  MinusIcon,
  PlusIcon,
  UndoIcon
} from './icons'

export interface ScmRowActionsProps {
  group: ScmGroup
  /** File rows and folder rows share these actions; only their tooltips differ. */
  subject?: 'file' | 'dir'
  onStage?: () => void
  onUnstage?: () => void
  onDiscard?: () => void
  onIgnore?: () => void
  onResolveConflict?: () => void
  onConflictSide?: (side: ConflictSide) => void
}

/**
 * Hover actions shown at the end of a Source Control row. File rows and folder rows
 * both render this component, so a new action only needs to be added here.
 */
export function ScmRowActions({
  group,
  subject = 'file',
  onStage,
  onUnstage,
  onDiscard,
  onIgnore,
  onResolveConflict,
  onConflictSide
}: ScmRowActionsProps): JSX.Element {
  const { t } = useTranslation()
  const key = (action: 'stage' | 'unstage' | 'discard' | 'ignore'): string =>
    subject === 'dir' ? `scm.${action}Dir` : `scm.${action}`
  return (
    <span className="hidden shrink-0 items-center gap-0.5 group-hover/row:flex group-focus-within/row:flex">
      {group === 'conflicts' && onConflictSide !== undefined && (
        <>
          <ConflictChip
            label={t('conflict.ours')}
            title={t('conflict.oursHint')}
            onClick={() => onConflictSide('ours')}
          />
          <ConflictChip
            label={t('conflict.theirs')}
            title={t('conflict.theirsHint')}
            onClick={() => onConflictSide('theirs')}
          />
          <ConflictChip
            label={t('conflict.both')}
            title={t('conflict.bothHint')}
            onClick={() => onConflictSide('both')}
          />
        </>
      )}
      {group === 'conflicts' && onResolveConflict !== undefined && (
        <RowButton
          label={t('scm.resolve')}
          onClick={onResolveConflict}
          icon={<CheckSquareIcon className="size-3.5" />}
        />
      )}
      {group === 'staged' && onUnstage !== undefined && (
        <RowButton
          label={t(key('unstage'))}
          onClick={onUnstage}
          icon={<MinusIcon className="size-3.5" />}
        />
      )}
      {group !== 'staged' && group !== 'conflicts' && onStage !== undefined && (
        <RowButton
          label={t(key('stage'))}
          onClick={onStage}
          icon={<PlusIcon className="size-3.5" />}
        />
      )}
      {(group === 'unstaged' || group === 'untracked') && onDiscard !== undefined && (
        <RowButton
          label={t(key('discard'))}
          onClick={onDiscard}
          icon={<UndoIcon className="size-3.5" />}
        />
      )}
      {group === 'untracked' && onIgnore !== undefined && (
        <RowButton
          label={t(key('ignore'))}
          onClick={onIgnore}
          icon={<IgnoreIcon className="size-3.5" />}
        />
      )}
    </span>
  )
}

function ConflictChip({
  label,
  title,
  onClick
}: {
  label: string
  title: string
  onClick: () => void
}): JSX.Element {
  return (
    <button
      type="button"
      tabIndex={-1}
      title={title}
      className="rounded border border-line px-1 py-px text-[10px] text-muted hover:bg-ink/10 hover:text-ink"
      onMouseDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation()
        onClick()
      }}
    >
      {label}
    </button>
  )
}

export function RowButton({
  label,
  icon,
  onClick
}: {
  label: string
  icon: JSX.Element
  onClick: () => void
}): JSX.Element {
  return (
    <button
      type="button"
      tabIndex={-1}
      title={label}
      aria-label={label}
      className="rounded p-0.5 text-muted hover:bg-ink/10 hover:text-ink"
      onMouseDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation()
        onClick()
      }}
    >
      {icon}
    </button>
  )
}