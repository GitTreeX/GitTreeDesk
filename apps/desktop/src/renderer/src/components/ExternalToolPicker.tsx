import { useEffect, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { ExternalToolInfo } from '@gitreedesk/shared'
import { api } from '../api'
import { useExternalTools } from '../contexts/external-tools'

interface ToolGroup {
  key: string
  label: string
  tools: ExternalToolInfo[]
}

/** Modal list of the tools detected on this machine, filtered by what the target accepts. */
export function ExternalToolPicker(): JSX.Element | null {
  const { t } = useTranslation()
  const ext = useExternalTools()
  const target = ext.picker

  useEffect(() => {
    if (target === null) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        ext.closePicker()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [target, ext])

  if (target === null) return null

  const applicable = ext.tools.filter((tool) => tool.targets.includes(target.kind))
  const groups: ToolGroup[] = [
    {
      key: 'editors',
      label: t('tools.groups.editors'),
      tools: applicable.filter((tool) => tool.kind === 'gui')
    },
    {
      key: 'agents',
      label: t('tools.groups.agents'),
      tools: applicable.filter((tool) => tool.kind === 'cli')
    },
    {
      key: 'system',
      label: t('tools.groups.system'),
      tools: applicable.filter((tool) => tool.kind === 'fileManager' || tool.kind === 'defaultApp')
    }
  ].filter((group) => group.tools.length > 0)

  const toolName = (tool: ExternalToolInfo): string => {
    if (tool.id === 'file-manager') {
      if (api.platform === 'darwin') return t('tools.builtin.finder')
      if (api.platform === 'win32') return t('tools.builtin.explorer')
      return t('tools.builtin.fileManager')
    }
    if (tool.id === 'system-default') return t('tools.builtin.defaultApp')
    return tool.name
  }

  const pick = (tool: ExternalToolInfo): void => {
    void ext.openTool(tool.id, target)
    ext.closePicker()
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-center bg-black/40 pt-24"
      onMouseDown={ext.closePicker}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('tools.pickerTitle')}
        className="flex max-h-[70vh] w-full max-w-md flex-col rounded-lg border border-line bg-panel shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-start gap-2 border-b border-line px-4 py-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-ink">{t('tools.pickerTitle')}</h2>
            <p className="mt-0.5 truncate font-mono text-xs text-muted" title={target.path}>
              {target.path}
            </p>
          </div>
          <button
            type="button"
            aria-label={t('dialogs.close')}
            className="shrink-0 rounded px-1.5 py-0.5 text-sm text-muted hover:bg-ink/5 hover:text-ink"
            onClick={ext.closePicker}
          >
            ✕
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto py-1">
          {ext.loading && (
            <p className="px-4 py-3 text-sm text-muted">{t('tools.detecting')}</p>
          )}
          {!ext.loading &&
            groups.map((group) => (
              <div key={group.key}>
                <p className="px-4 pt-2 pb-1 text-xs font-semibold tracking-wide text-muted">
                  {group.label}
                </p>
                {group.tools.map((tool) => (
                  <button
                    key={tool.id}
                    type="button"
                    title={tool.executable}
                    className="flex w-full items-center gap-2 px-4 py-1.5 text-left text-sm text-ink hover:bg-ink/5"
                    onClick={() => pick(tool)}
                  >
                    <span className="min-w-0 flex-1 truncate">{toolName(tool)}</span>
                    {tool.kind === 'cli' && (
                      <span className="shrink-0 text-xs text-muted">
                        {t('tools.runsInTerminal')}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            ))}
          {!ext.loading && groups.length === 0 && (
            <p className="px-4 py-4 text-sm text-muted">{t('tools.none')}</p>
          )}
        </div>

        <p className="border-t border-line px-4 py-2 text-xs text-muted">{t('tools.hint')}</p>
      </div>
    </div>
  )
}