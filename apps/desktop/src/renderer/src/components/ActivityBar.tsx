import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { useEditor } from '../contexts/editor'
import { useShellLayout } from '../contexts/layout'
import { useTerminal } from '../contexts/terminal'
import { useTreeUi } from '../contexts/tree'
import { allColumns } from '../shell/layout-model'
import { DOCK_PANELS } from '../shell/panels'
import { SettingsIcon, TerminalIcon } from './icons'

export function ActivityBar(): JSX.Element {
  const { t } = useTranslation()
  const layout = useShellLayout()
  const tree = useTreeUi()
  const editor = useEditor()
  const terminal = useTerminal()

  const settingsActive = editor.activeTab?.kind === 'settings'

  return (
    <nav className="flex w-12 shrink-0 flex-col items-center gap-1 border-r border-line bg-panel py-2">
      {allColumns(layout.layout).map((column) => {
        const panel = DOCK_PANELS[column.id]
        const label = t(panel.labelKey)
        const active = !column.collapsed
        return (
          <button
            key={column.id}
            type="button"
            aria-pressed={active}
            title={label}
            aria-label={label}
            onClick={() => {
              if (column.id === 'scm' && column.collapsed) tree.requestScmFocus()
              layout.togglePanel(column.id)
            }}
            className={`flex size-9 items-center justify-center rounded-md ${
              active ? 'bg-ink/5 text-ink' : 'text-muted hover:bg-ink/5 hover:text-ink'
            }`}
          >
            {panel.icon}
          </button>
        )
      })}
      <div className="mt-auto" />
      <button
        type="button"
        aria-pressed={terminal.visible}
        title={t('commands.toggleTerminal')}
        aria-label={t('commands.toggleTerminal')}
        onClick={() => terminal.toggle()}
        className={`flex size-9 items-center justify-center rounded-md ${
          terminal.visible ? 'bg-ink/5 text-ink' : 'text-muted hover:bg-ink/5 hover:text-ink'
        }`}
      >
        <TerminalIcon className="size-5" />
      </button>
      <button
        type="button"
        aria-pressed={settingsActive}
        title={t('activity.settings')}
        aria-label={t('activity.settings')}
        onClick={() => editor.openSettings()}
        className={`flex size-9 items-center justify-center rounded-md ${
          settingsActive ? 'bg-ink/5 text-ink' : 'text-muted hover:bg-ink/5 hover:text-ink'
        }`}
      >
        <SettingsIcon className="size-5" />
      </button>
    </nav>
  )
}
