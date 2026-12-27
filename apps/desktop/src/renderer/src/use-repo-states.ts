import { useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import {
  isRepoArchived,
  matchesRepoPattern,
  matchesRepoPatternExactly,
  type RepoRecord
} from '@gitreedesk/shared'
import { useWorkspace } from './contexts/workspace'
import { notify } from './notify'

export interface RepoStatesApi {
  isArchived: (record: RepoRecord) => boolean
  isIgnored: (record: RepoRecord) => boolean
  isIgnoredPath: (relPath: string) => boolean
  archivedPatterns: readonly string[]
  ignoredPatterns: readonly string[]
  archive: (record: RepoRecord) => Promise<void>
  unarchive: (record: RepoRecord) => Promise<void>
  ignore: (record: RepoRecord) => Promise<void>
  ignorePath: (relPath: string, name: string) => Promise<void>
  unignore: (record: RepoRecord) => Promise<void>
  unignorePath: (relPath: string, name: string) => Promise<void>
  restoreArchived: (pattern: string) => Promise<void>
  restoreIgnored: (pattern: string) => Promise<void>
}

const patternFor = (record: RepoRecord): string => (record.relPath === '' ? '.' : record.relPath)

/**
 * Repository membership in the workspace: archiving keeps a checkout listed but
 * idle, ignoring removes it from discovery. Both live in `.gitreedesk/workspace.json`
 * and apply immediately without reopening the workspace.
 */
export function useRepoStates(): RepoStatesApi {
  const { t } = useTranslation()
  const { descriptor, setRepoStates } = useWorkspace()
  const config = descriptor?.config
  const records = descriptor?.records
  const archivedPatterns = useMemo(() => config?.archivedRepos ?? [], [config])
  const ignoredPatterns = useMemo(() => config?.ignoredRepos ?? [], [config])
  const isArchived = useCallback(
    (record: RepoRecord): boolean => isRepoArchived(config, record.relPath),
    [config]
  )
  // Only the ignored folder itself is marked; its children are not ignored repositories.
  const isIgnoredPath = useCallback(
    (relPath: string): boolean => matchesRepoPatternExactly(ignoredPatterns, relPath),
    [ignoredPatterns]
  )
  const isIgnored = useCallback(
    (record: RepoRecord): boolean => matchesRepoPattern(ignoredPatterns, record.relPath),
    [ignoredPatterns]
  )

  /**
   * Archived patterns after taking `except` out. A glob covering several checkouts
   * is replaced by explicit entries for the other archived ones, so they stay archived.
   */
  const archivedWithout = useCallback(
    (except: RepoRecord): string[] => {
      const kept = archivedPatterns.filter(
        (pattern) => !matchesRepoPattern([pattern], except.relPath)
      )
      const others = (records ?? [])
        .filter(
          (record) => record.relPath !== except.relPath && isRepoArchived(config, record.relPath)
        )
        .map(patternFor)
      const result = [...kept]
      for (const relPath of others) {
        if (!matchesRepoPattern(result, relPath === '.' ? '' : relPath) && !result.includes(relPath)) {
          result.push(relPath)
        }
      }
      return result
    },
    [archivedPatterns, records, config]
  )

  const archive = useCallback(
    async (record: RepoRecord): Promise<void> => {
      if (isRepoArchived(config, record.relPath)) return
      const next = [...archivedPatterns, patternFor(record)]
      try {
        await setRepoStates(next, [...ignoredPatterns])
        notify({ message: t('repoStates.archived', { name: record.name }) })
      } catch {
        // The workspace context records the failure.
      }
    },
    [config, archivedPatterns, ignoredPatterns, setRepoStates, t]
  )

  const unarchive = useCallback(
    async (record: RepoRecord): Promise<void> => {
      if (!isRepoArchived(config, record.relPath)) return
      try {
        await setRepoStates(archivedWithout(record), [...ignoredPatterns])
        notify({ message: t('repoStates.restored', { name: record.name }) })
      } catch {
        // The workspace context records the failure.
      }
    },
    [config, archivedWithout, ignoredPatterns, setRepoStates, t]
  )

  const ignore = useCallback(
    async (record: RepoRecord): Promise<void> => {
      const nextArchived = archivedWithout(record)
      const nextIgnored = [...ignoredPatterns]
      if (!matchesRepoPattern(nextIgnored, record.relPath)) nextIgnored.push(patternFor(record))
      try {
        await setRepoStates(nextArchived, nextIgnored)
        notify({ message: t('repoStates.ignored', { name: record.name }) })
      } catch {
        // The workspace context records the failure.
      }
    },
    [archivedWithout, ignoredPatterns, setRepoStates, t]
  )

  const ignorePath = useCallback(
    async (relPath: string, name: string): Promise<void> => {
      if (matchesRepoPatternExactly(ignoredPatterns, relPath)) return
      const nextIgnored = [...ignoredPatterns, relPath]
      try {
        await setRepoStates([...archivedPatterns], nextIgnored)
        notify({ message: t('repoStates.ignored', { name }) })
      } catch {
        // The workspace context records the failure.
      }
    },
    [archivedPatterns, ignoredPatterns, setRepoStates, t]
  )

  const unignorePath = useCallback(
    async (relPath: string, name: string): Promise<void> => {
      const nextIgnored = ignoredPatterns.filter(
        (pattern) => !matchesRepoPatternExactly([pattern], relPath)
      )
      if (nextIgnored.length === ignoredPatterns.length) return
      try {
        await setRepoStates([...archivedPatterns], nextIgnored)
        notify({ message: t('repoStates.restored', { name }) })
      } catch {
        // The workspace context records the failure.
      }
    },
    [archivedPatterns, ignoredPatterns, setRepoStates, t]
  )

  const unignore = useCallback(
    async (record: RepoRecord): Promise<void> => {
      await unignorePath(record.relPath, record.name)
    },
    [unignorePath]
  )

  const restoreArchived = useCallback(
    async (pattern: string): Promise<void> => {
      try {
        await setRepoStates(
          archivedPatterns.filter((entry) => entry !== pattern),
          [...ignoredPatterns]
        )
        notify({ message: t('repoStates.patternRestored', { pattern }) })
      } catch {
        // The workspace context records the failure.
      }
    },
    [archivedPatterns, ignoredPatterns, setRepoStates, t]
  )

  const restoreIgnored = useCallback(
    async (pattern: string): Promise<void> => {
      try {
        await setRepoStates(
          [...archivedPatterns],
          ignoredPatterns.filter((entry) => entry !== pattern)
        )
        notify({ message: t('repoStates.patternRestored', { pattern }) })
      } catch {
        // The workspace context records the failure.
      }
    },
    [archivedPatterns, ignoredPatterns, setRepoStates, t]
  )

  return useMemo(
    () => ({
      isArchived,
      isIgnored,
      isIgnoredPath,
      archivedPatterns,
      ignoredPatterns,
      archive,
      unarchive,
      ignore,
      ignorePath,
      unignore,
      unignorePath,
      restoreArchived,
      restoreIgnored
    }),
    [
      isArchived,
      isIgnored,
      isIgnoredPath,
      archivedPatterns,
      ignoredPatterns,
      archive,
      unarchive,
      ignore,
      ignorePath,
      unignore,
      unignorePath,
      restoreArchived,
      restoreIgnored
    ]
  )
}