import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type JSX,
  type ReactNode
} from 'react'
import type { RepoRecord } from '@gitreedesk/shared'
import { useWorkspace } from './workspace'
import { RepoPickerDialog } from '../components/RepoPickerDialog'

export interface RepoPickerOptions {
  /** Dialog heading; already translated by the caller. Defaults to "Choose a repository". */
  title?: string
  /** Narrows the offered repositories (e.g. worktree-capable checkouts only). */
  filter?: (record: RepoRecord) => boolean
}

interface PendingRequest {
  options: RepoPickerOptions
  resolve: (record: RepoRecord | null) => void
}

interface RepoPickerContextValue {
  /** Asks the user to choose one repository; resolves null when dismissed. */
  pickRepository: (options?: RepoPickerOptions) => Promise<RepoRecord | null>
}

const RepoPickerContext = createContext<RepoPickerContextValue | null>(null)

interface PendingState {
  options: RepoPickerOptions
  finish: (record: RepoRecord | null) => void
}

/**
 * Hosts a one-off repository chooser for actions that need a target checkout.
 * There is no workspace-wide "current repository"; every action either carries
 * its own row/tab or asks here.
 */
export function RepoPickerProvider({ children }: { children: ReactNode }): JSX.Element {
  const { descriptor, statuses } = useWorkspace()
  const pendingRef = useRef<PendingState | null>(null)
  const [pending, setPending] = useState<PendingState | null>(null)

  const pickRepository = useCallback((options: RepoPickerOptions = {}): Promise<RepoRecord | null> => {
    return new Promise<RepoRecord | null>((resolve) => {
      // A second request supersedes an open dialog instead of stacking pickers.
      pendingRef.current?.finish(null)
      const finish = (record: RepoRecord | null): void => {
        if (pendingRef.current?.finish !== finish) return
        pendingRef.current = null
        setPending(null)
        resolve(record)
      }
      const next: PendingState = { options, finish }
      pendingRef.current = next
      setPending(next)
    })
  }, [])

  const value = useMemo(() => ({ pickRepository }), [pickRepository])
  const records: readonly RepoRecord[] = descriptor?.records ?? []

  return (
    <RepoPickerContext.Provider value={value}>
      {children}
      {pending !== null && (
        <RepoPickerDialog
          title={pending.options.title}
          records={records}
          config={descriptor?.config}
          statuses={statuses}
          filter={pending.options.filter}
          onChoose={(record) => pending.finish(record)}
          onCancel={() => pending.finish(null)}
        />
      )}
    </RepoPickerContext.Provider>
  )
}

export function useRepoPicker(): RepoPickerContextValue {
  const value = useContext(RepoPickerContext)
  if (value === null) throw new Error('useRepoPicker requires a RepoPickerProvider')
  return value
}