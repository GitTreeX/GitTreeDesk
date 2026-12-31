import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { FsReadFileResponse } from '@gitreedesk/shared'
import { api } from '../api'
import { useCommands } from '../contexts/commands'
import { baseName, useEditor, type CompareTab } from '../contexts/editor'
import { compareViewFor } from '../editor/compare'
import { ensureLanguage, languageIdForPath } from '../editor/languages'
import {
  DIFF_INLINE_BREAKPOINT,
  LIGHT_DOM_POPUPS,
  loadMonaco,
  type DiffEditor,
  type TextModel
} from '../editor/monaco'
import { EmptyPanel, ImagePairView, SideLabel, ToolbarAction, ToolbarChip, formatSize } from './DiffParts'

const DEFAULT_FONT_FAMILY = "Menlo, Monaco, 'Courier New', monospace"

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; paths: readonly [string, string]; sides: readonly [FsReadFileResponse, FsReadFileResponse] }

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function CompareFilesView({ tab }: { tab: CompareTab }): JSX.Element {
  const { t } = useTranslation()
  const { keybindings } = useCommands()
  const editorCtx = useEditor()
  const settings = editorCtx.settings

  const [load, setLoad] = useState<LoadState>({ status: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)
  const [allowLarge, setAllowLarge] = useState(false)
  const [sideBySide, setSideBySide] = useState(true)
  const [narrow, setNarrow] = useState(false)
  const [diffCount, setDiffCount] = useState(0)
  const [ignoreWhitespace, setIgnoreWhitespace] = useState(true)

  const containerRef = useRef<HTMLDivElement | null>(null)
  const diffRef = useRef<DiffEditor | null>(null)
  const modelsRef = useRef<{ original: TextModel; modified: TextModel } | null>(null)
  const readyRef = useRef<Promise<void> | null>(null)
  /** Landing on the first difference is owed until the view is visible and its text has arrived. */
  const pendingRevealRef = useRef(true)
  /** Whether the current read has been pushed into the models. */
  const contentAppliedRef = useRef(false)
  const paths = useMemo((): readonly [string, string] => [tab.leftPath, tab.rightPath], [tab.leftPath, tab.rightPath])

  useEffect(() => {
    let live = true
    // Refetching keeps the text already on screen; only switching files blanks the view.
    setLoad((current) =>
      current.status === 'ready' && current.paths[0] === tab.leftPath && current.paths[1] === tab.rightPath
        ? current
        : { status: 'loading' }
    )
    const options = allowLarge ? { allowLarge: true } : {}
    void (async () => {
      try {
        const [left, right] = await Promise.all([
          api.invoke('fs:readFile', { path: tab.leftPath, ...options }),
          api.invoke('fs:readFile', { path: tab.rightPath, ...options })
        ])
        if (!live) return
        setLoad({ status: 'ready', paths: [tab.leftPath, tab.rightPath], sides: [left, right] })
      } catch (error) {
        if (live) setLoad({ status: 'error', message: errorText(error) })
      }
    })()
    return () => {
      live = false
    }
  }, [tab.leftPath, tab.rightPath, allowLarge, reloadKey])

  /** Sides are only usable while they still belong to the pair this tab compares. */
  const sides =
    load.status === 'ready' && load.paths[0] === tab.leftPath && load.paths[1] === tab.rightPath ? load.sides : null
  const view = sides === null ? null : compareViewFor(paths, sides)
  const textReady = view !== null && view.kind === 'text'
  const showingSideBySide = sideBySide && !narrow

  /**
   * Lands on the first difference once. It reads the diff Monaco has actually
   * computed — waiting for `onDidUpdateDiff`, because a freshly created editor
   * briefly reports an empty diff for the blank models it was born with. The
   * request stays pending while the view is hidden or still loading, so a tab
   * restored in the background lands on its first change the moment it is shown.
   */
  const revealFirstDiff = useCallback((): void => {
    if (!pendingRevealRef.current || !contentAppliedRef.current) return
    const instance = diffRef.current
    const container = containerRef.current
    if (instance === null || container === null) return
    // An inactive tab is display:none and has no viewport to scroll in.
    if (container.clientWidth === 0 || container.clientHeight === 0) return
    const first = instance.getLineChanges()?.[0]
    if (first === undefined) return
    pendingRevealRef.current = false
    const modified = instance.getModifiedEditor()
    const line = Math.max(1, first.modifiedStartLineNumber)
    modified.setPosition({ lineNumber: line, column: 1 })
    // modified.revealLineInCenter(line)
    // Sit in the upper fifth of the viewport rather than its middle, so a long hunk has room below.
    const top = modified.getTopForLineNumber(line)
    modified.setScrollTop(Math.max(0, top - modified.getLayoutInfo().height * 0.2))
  }, [])

  // The Monaco instance lives as long as the pair it shows: reloading only refills the two models.
  useEffect(() => {
    if (!textReady || containerRef.current === null) return
    let cancelled = false
    let diffListener: { dispose: () => void } | null = null
    pendingRevealRef.current = true
    contentAppliedRef.current = false
    readyRef.current = (async () => {
      const monaco = await loadMonaco()
      if (cancelled || containerRef.current === null) return
      const languages = [languageIdForPath(tab.leftPath), languageIdForPath(tab.rightPath)]
      await Promise.all(languages.map((language) => ensureLanguage(monaco, language)))
      if (cancelled || containerRef.current === null) return
      const original = monaco.editor.createModel('', languages[0] ?? 'plaintext')
      const modified = monaco.editor.createModel('', languages[1] ?? 'plaintext')
      const instance = monaco.editor.createDiffEditor(containerRef.current, {
        readOnly: true,
        originalEditable: false,
        automaticLayout: true,
        renderSideBySide: showingSideBySide,
        renderSideBySideInlineBreakpoint: DIFF_INLINE_BREAKPOINT,
        ignoreTrimWhitespace: ignoreWhitespace,
        wordWrap: settings.wordWrap ? 'on' : 'off',
        fontSize: settings.fontSize,
        fontFamily: settings.fontFamily !== '' ? settings.fontFamily : DEFAULT_FONT_FAMILY,
        minimap: { enabled: false },
        scrollBeyondLastLine: false,
        fixedOverflowWidgets: true,
        ...LIGHT_DOM_POPUPS
      })
      instance.setModel({ original, modified })
      const syncDiffCount = (): void => setDiffCount(instance.getLineChanges()?.length ?? 0)
      diffListener = instance.onDidUpdateDiff(() => {
        syncDiffCount()
        revealFirstDiff()
      })
      syncDiffCount()
      modelsRef.current = { original, modified }
      diffRef.current = instance
    })()
    return () => {
      cancelled = true
      diffListener?.dispose()
      diffListener = null
      const instance = diffRef.current
      const models = modelsRef.current
      modelsRef.current = null
      diffRef.current = null
      readyRef.current = null
      // Detaching the pair first keeps Monaco's diff gutters from reading the editor it is tearing down.
      instance?.setModel(null)
      instance?.dispose()
      models?.original.dispose()
      models?.modified.dispose()
    }
  }, [textReady, tab.leftPath, tab.rightPath, revealFirstDiff])

  // A fresh read of the same pair lands in the editors that are already on screen.
  useEffect(() => {
    if (sides === null || !textReady) return
    void (async () => {
      await readyRef.current
      const models = modelsRef.current
      if (models === null) return
      const [left, right] = sides
      const before = left.text ?? ''
      const after = right.text ?? ''
      if (models.original.getValue() !== before) models.original.setValue(before)
      if (models.modified.getValue() !== after) models.modified.setValue(after)
      contentAppliedRef.current = true
      // Entering a comparison lands on the first change instead of the top of the file.
      // The computed diff for this text arrives asynchronously; `onDidUpdateDiff` reveals it.
    })()
  }, [sides, textReady])

  useEffect(() => {
    if (!textReady) return
    const container = containerRef.current
    if (container === null) return
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (entry === undefined) return
      const { width, height } = entry.contentRect
      // A hidden tab has no box; only a laid-out view can be scrolled into place.
      if (width === 0 || height === 0) return
      setNarrow(width <= DIFF_INLINE_BREAKPOINT)
      if (!pendingRevealRef.current) return
      // One frame later Monaco's automatic layout has settled on the newly visible box.
      requestAnimationFrame(revealFirstDiff)
    })
    observer.observe(container)
    return () => observer.disconnect()
  }, [textReady, revealFirstDiff])

  useEffect(() => {
    diffRef.current?.updateOptions({
      renderSideBySide: showingSideBySide,
      renderSideBySideInlineBreakpoint: DIFF_INLINE_BREAKPOINT,
      ignoreTrimWhitespace: ignoreWhitespace
    })
  }, [showingSideBySide, ignoreWhitespace])

  useEffect(() => {
    diffRef.current?.updateOptions({
      fontSize: settings.fontSize,
      fontFamily: settings.fontFamily !== '' ? settings.fontFamily : DEFAULT_FONT_FAMILY,
      wordWrap: settings.wordWrap ? 'on' : 'off'
    })
  }, [settings])

  const openFile = useCallback(
    (path: string): void => {
      editorCtx.openFile(path, { preview: false })
    },
    [editorCtx]
  )

  const canJumpDiff = textReady && diffCount > 0

  const jumpToDiff = useCallback((direction: 'next' | 'previous'): void => {
    const instance = diffRef.current
    if (instance === null) return
    if (direction === 'next' && pendingRevealRef.current) {
      revealFirstDiff()
      if (!pendingRevealRef.current) return
    }
    pendingRevealRef.current = false
    instance.goToDiff(direction)
  }, [revealFirstDiff])

  // The active tab's diff commands route through this entry while a text diff with changes is shown.
  useEffect(() => {
    if (!canJumpDiff) return
    editorCtx.diffActions.current.set(tab.id, { goToDiff: jumpToDiff })
    return () => {
      editorCtx.diffActions.current.delete(tab.id)
    }
  }, [canJumpDiff, editorCtx.diffActions, jumpToDiff, tab.id])

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-8 shrink-0 flex-wrap items-center gap-1 border-b border-line px-2 py-1">
        <span className="min-w-0 max-w-[30%] truncate font-mono text-xs text-ink" title={tab.leftPath}>
          {baseName(tab.leftPath)}
        </span>
        <span className="shrink-0 text-xs text-muted">⇄</span>
        <span className="min-w-0 max-w-[30%] truncate font-mono text-xs text-ink" title={tab.rightPath}>
          {baseName(tab.rightPath)}
        </span>
        <span className="min-w-0 flex-1" />
        <ToolbarAction
          label={t('diff.previousDiff')}
          shortcut={keybindings.formatFor('diff.previous')}
          disabled={!canJumpDiff}
          onClick={() => jumpToDiff('previous')}
        />
        <ToolbarAction
          label={t('diff.nextDiff')}
          shortcut={keybindings.formatFor('diff.next')}
          disabled={!canJumpDiff}
          onClick={() => jumpToDiff('next')}
        />
        <ToolbarChip
          active={showingSideBySide}
          disabled={narrow}
          label={t('diff.sideBySide')}
          onClick={() => setSideBySide(true)}
        />
        <ToolbarChip active={!showingSideBySide} label={t('diff.inline')} onClick={() => setSideBySide(false)} />
        <ToolbarChip
          active={ignoreWhitespace}
          label={t('diff.ignoreWhitespace')}
          onClick={() => setIgnoreWhitespace((current) => !current)}
        />
        <button
          type="button"
          className="rounded border border-line px-1.5 py-0.5 text-xs text-muted hover:bg-ink/5 hover:text-ink"
          onClick={() => openFile(tab.leftPath)}
        >
          {t('diff.openLeft')}
        </button>
        <button
          type="button"
          className="rounded border border-line px-1.5 py-0.5 text-xs text-muted hover:bg-ink/5 hover:text-ink"
          onClick={() => openFile(tab.rightPath)}
        >
          {t('diff.openRight')}
        </button>
        <button
          type="button"
          className="rounded border border-line px-1.5 py-0.5 text-xs text-muted hover:bg-ink/5 hover:text-ink"
          onClick={() => {
            setAllowLarge(false)
            setReloadKey((current) => current + 1)
          }}
        >
          {t('diff.reload')}
        </button>
      </div>

      {load.status === 'loading' && <p className="px-4 py-3 text-sm text-muted">{t('diff.loading')}</p>}
      {load.status === 'error' && <p className="max-w-lg px-4 py-3 text-sm text-muted">{load.message}</p>}

      {view !== null && view.kind === 'missing' && (
        <EmptyPanel message={t('diff.compareMissing', { names: view.paths.map((path) => baseName(path)).join(', ') })} />
      )}
      {view !== null && view.kind === 'tooLarge' && (
        <EmptyPanel
          message={t('diff.compareTooLarge', {
            left: formatSize(sides?.[0].size ?? 0),
            right: formatSize(sides?.[1].size ?? 0)
          })}
          action={{ label: t('diff.loadFull'), onClick: () => setAllowLarge(true) }}
        />
      )}
      {view !== null && view.kind === 'other' && (
        <EmptyPanel message={t('diff.compareNotText')} />
      )}

      {sides !== null && view?.kind === 'text' && (
        <div className="flex min-h-0 flex-1 flex-col">
          {showingSideBySide && (
            <div className="flex shrink-0 border-b border-line">
              <SideLabel
                label={baseName(tab.leftPath)}
                exists
                size={sides[0].size}
                title={tab.leftPath}
              />
              <SideLabel label={baseName(tab.rightPath)} exists size={sides[1].size} border title={tab.rightPath} />
            </div>
          )}
          <div ref={containerRef} className="min-h-0 flex-1" />
        </div>
      )}

      {view !== null && view.kind === 'images' && sides !== null && (
        <ImagePairView
          left={{ label: baseName(tab.leftPath), dataUrl: sides[0].dataUrl, size: sides[0].size }}
          right={{ label: baseName(tab.rightPath), dataUrl: sides[1].dataUrl, size: sides[1].size }}
          missing={t('diff.missingSide')}
          twoUpLabel={t('diff.image.twoUp')}
          onionLabel={t('diff.image.onion')}
          revealLabel={t('diff.image.reveal')}
        />
      )}
    </div>
  )
}
