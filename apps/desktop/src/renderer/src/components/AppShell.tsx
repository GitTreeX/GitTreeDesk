import { useRef, type JSX, type PointerEvent as ReactPointerEvent } from 'react'
import { useShellLayout } from '../contexts/layout'
import { DOCK_PANELS } from '../shell/panels'
import type { DockColumnState, DockSide } from '../shell/layout-model'
import { ActivityBar } from './ActivityBar'
import { EditorArea } from './EditorArea'

export function AppShell(): JSX.Element {
  const layout = useShellLayout()

  return (
    <div className="flex min-h-0 flex-1">
      <ActivityBar />
      {layout.layout.left.map((column) => (
        <DockColumn key={column.id} column={column} side="left" />
      ))}
      <main className="flex min-w-0 flex-1 flex-col">
        <EditorArea />
      </main>
      {layout.layout.right.map((column) => (
        <DockColumn key={column.id} column={column} side="right" />
      ))}
    </div>
  )
}

function DockColumn({
  column,
  side
}: {
  column: DockColumnState
  side: DockSide
}): JSX.Element | null {
  const layout = useShellLayout()
  const widthRef = useRef(column.width)
  widthRef.current = column.width

  if (column.collapsed) return null
  const panel = DOCK_PANELS[column.id]

  const onHandlePointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    event.preventDefault()
    const startX = event.clientX
    const startWidth = widthRef.current
    const onMove = (moveEvent: PointerEvent): void => {
      const delta = side === 'left' ? moveEvent.clientX - startX : startX - moveEvent.clientX
      layout.setPanelWidth(column.id, startWidth + delta)
    }
    const onUp = (): void => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      layout.commitPanelWidth()
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const handle = (
    <div
      role="separator"
      aria-orientation="vertical"
      className="w-1 shrink-0 cursor-col-resize bg-transparent hover:bg-accent/40"
      onPointerDown={onHandlePointerDown}
    />
  )
  const aside = (
    <aside
      className={`flex min-h-0 shrink-0 flex-col bg-panel ${
        side === 'left' ? 'border-r border-line' : 'border-l border-line'
      }`}
      style={{ width: column.width }}
    >
      {panel.render()}
    </aside>
  )

  return side === 'left' ? (
    <>
      {aside}
      {handle}
    </>
  ) : (
    <>
      {handle}
      {aside}
    </>
  )
}
