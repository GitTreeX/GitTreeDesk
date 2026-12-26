import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type JSX,
  type ReactNode
} from 'react'
import { useTranslation } from 'react-i18next'
import type { ExternalToolInfo } from '@gitreedesk/shared'
import { api } from '../api'
import { notifyError } from '../notify'
import { notifyServiceError } from '../lib/reporting'
import { useTerminal } from './terminal'

export type OpenWithKind = 'file' | 'dir'

export interface OpenWithTarget {
  /** Absolute path, forward slashes. */
  path: string
  kind: OpenWithKind
  /** Line to reveal when the chosen tool is an editor that supports it. */
  line?: number
}

interface ExternalToolsContextValue {
  tools: readonly ExternalToolInfo[]
  loading: boolean
  /** Target the "Open with…" picker is showing, if any. */
  picker: OpenWithTarget | null
  openWith: (target: OpenWithTarget) => void
  closePicker: () => void
  /** Launches a detected tool on a target; CLI agents open in the embedded terminal. */
  openTool: (toolId: string, target: OpenWithTarget) => Promise<void>
}

const ExternalToolsContext = createContext<ExternalToolsContextValue | null>(null)

export function ExternalToolsProvider({ children }: { children: ReactNode }): JSX.Element {
  const { t } = useTranslation()
  const terminal = useTerminal()
  const [tools, setTools] = useState<readonly ExternalToolInfo[]>([])
  const [loading, setLoading] = useState(true)
  const [picker, setPicker] = useState<OpenWithTarget | null>(null)

  // Tools belong to the machine, not the workspace: detect once per app run.
  useEffect(() => {
    let live = true
    void api.invoke('tools:list').then(
      ({ tools: found }) => {
        if (!live) return
        setTools(found)
        setLoading(false)
      },
      () => {
        if (live) setLoading(false)
      }
    )
    return () => {
      live = false
    }
  }, [])

  const openWith = useCallback((target: OpenWithTarget) => setPicker(target), [])
  const closePicker = useCallback(() => setPicker(null), [])

  const openTool = useCallback(
    async (toolId: string, target: OpenWithTarget): Promise<void> => {
      try {
        const result = await api.invoke('tools:open', {
          toolId,
          path: target.path,
          ...(target.line === undefined ? {} : { line: target.line })
        })
        if (result.session !== undefined) {
          terminal.adopt(result.session)
        } else if (!result.ok) {
          notifyError(t('tools.launchFailed'))
        }
      } catch (error) {
        notifyServiceError(error, t)
      }
    },
    [t, terminal]
  )

  const value = useMemo(
    () => ({ tools, loading, picker, openWith, closePicker, openTool }),
    [tools, loading, picker, openWith, closePicker, openTool]
  )

  return <ExternalToolsContext.Provider value={value}>{children}</ExternalToolsContext.Provider>
}

export function useExternalTools(): ExternalToolsContextValue {
  const value = useContext(ExternalToolsContext)
  if (value === null) throw new Error('useExternalTools requires an ExternalToolsProvider')
  return value
}