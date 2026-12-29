import { useEffect, useRef, useState, type JSX } from 'react'
import { createPortal } from 'react-dom'
import { useCommands } from '../contexts/commands'
import { ChevronRightIcon } from './icons'

export interface ContextMenuItem {
  label: string
  /** Omitted for separator-only entries. */
  onSelect?: () => void
  disabled?: boolean
  /**
   * Command id this item runs. When `shortcut` is omitted, the command's current
   * keybinding (default or user override) is shown as the accelerator hint.
   */
  command?: string
  /** Right-aligned accelerator hint, e.g. `F2`; overrides `command` lookup. */
  shortcut?: string
  /** Draws a divider above this item. */
  divider?: boolean
  /** Renders as a divider only, with no clickable item. */
  separator?: boolean
  /** Nested items revealed by hovering this item or clicking its right arrow. */
  submenu?: readonly ContextMenuItem[]
}

export function ContextMenu({
  x,
  y,
  items,
  onClose
}: {
  x: number
  y: number
  items: readonly ContextMenuItem[]
  onClose: () => void
}): JSX.Element {
  const { keybindings } = useCommands()
  const ref = useRef<HTMLDivElement | null>(null)
  const [position, setPosition] = useState({ x, y })
  const [submenu, setSubmenu] = useState<{ index: number; side: 'left' | 'right' } | null>(null)

  const shortcutOf = (item: ContextMenuItem): string | null =>
    item.shortcut ?? (item.command === undefined ? null : keybindings.formatFor(item.command))

  useEffect(() => {
    setSubmenu(null)
  }, [items, x, y])

  useEffect(() => {
    const onPointerDown = (event: MouseEvent): void => {
      if (ref.current !== null && !ref.current.contains(event.target as Node)) onClose()
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    const onBlur = (): void => onClose()
    window.addEventListener('mousedown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('mousedown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('blur', onBlur)
    }
  }, [onClose])

  useEffect(() => {
    const element = ref.current
    if (element === null) return
    const rect = element.getBoundingClientRect()
    const margin = 6
    setPosition({
      x: Math.min(x, window.innerWidth - rect.width - margin),
      y: Math.min(y, window.innerHeight - rect.height - margin)
    })
  }, [x, y])

  const submenuSideFor = (): 'left' | 'right' => {
    const rect = ref.current?.getBoundingClientRect()
    return rect !== undefined && rect.right + 184 > window.innerWidth ? 'left' : 'right'
  }

  const openSubmenu = (index: number): void => {
    setSubmenu((current) =>
      current?.index === index ? current : { index, side: submenuSideFor() }
    )
  }

  const toggleSubmenu = (index: number): void => {
    setSubmenu((current) =>
      current?.index === index ? null : { index, side: submenuSideFor() }
    )
  }

  return createPortal(
    <div
      ref={ref}
      role="menu"
      className="fixed z-50 min-w-44 rounded-md border border-line bg-panel py-1 text-sm font-normal text-ink shadow-lg"
      style={{ left: position.x, top: position.y }}
    >
      {items.map((item, index) => {
        const shortcut = shortcutOf(item)
        const hasSubmenu = item.submenu !== undefined && item.submenu.length > 0
        const submenuOpen = submenu?.index === index
        return (
          <div key={index}>
            {(item.divider === true || item.separator === true) && (
              <div className="my-1 border-t border-line" />
            )}
            {item.separator !== true &&
              (hasSubmenu ? (
                <div
                  className="relative"
                  onMouseEnter={() => openSubmenu(index)}
                  onMouseLeave={() => setSubmenu(null)}
                >
                  <div className={`flex items-stretch ${submenuOpen ? 'bg-ink/5' : ''}`}>
                    <button
                      role="menuitem"
                      type="button"
                      aria-haspopup="menu"
                      aria-expanded={submenuOpen}
                      disabled={item.disabled === true}
                      className="flex min-w-0 flex-1 items-center justify-between gap-6 py-1.5 pr-2 pl-3 text-left text-sm text-ink hover:bg-ink/5 disabled:opacity-40"
                      onClick={() => {
                        if (item.onSelect !== undefined) {
                          onClose()
                          item.onSelect()
                        } else {
                          toggleSubmenu(index)
                        }
                      }}
                    >
                      <span className="min-w-0 truncate">{item.label}</span>
                      {shortcut !== null && (
                        <span className="shrink-0 text-xs text-muted tabular-nums">{shortcut}</span>
                      )}
                    </button>
                    <button
                      type="button"
                      aria-label={item.label}
                      aria-haspopup="menu"
                      aria-expanded={submenuOpen}
                      disabled={item.disabled === true}
                      className="shrink-0 px-2 text-muted hover:bg-ink/5 hover:text-ink disabled:opacity-40"
                      onClick={(event) => {
                        event.stopPropagation()
                        toggleSubmenu(index)
                      }}
                    >
                      <ChevronRightIcon className="size-3.5" />
                    </button>
                  </div>
                  {submenuOpen && (
                    <div
                      role="menu"
                      className={`absolute top-0 z-50 min-w-44 rounded-md border border-line bg-panel py-1 text-sm font-normal text-ink shadow-lg ${
                        submenu?.side === 'right' ? 'left-full' : 'right-full'
                      }`}
                    >
                      {item.submenu?.map((sub, subIndex) => {
                        const subShortcut = shortcutOf(sub)
                        return (
                          <div key={subIndex}>
                            {(sub.divider === true || sub.separator === true) && (
                              <div className="my-1 border-t border-line" />
                            )}
                            {sub.separator !== true && (
                              <button
                                role="menuitem"
                                type="button"
                                disabled={sub.disabled === true}
                                className="flex w-full items-center justify-between gap-6 px-3 py-1.5 text-left text-sm text-ink hover:bg-ink/5 disabled:opacity-40"
                                onClick={() => {
                                  onClose()
                                  sub.onSelect?.()
                                }}
                              >
                                <span className="min-w-0 truncate">{sub.label}</span>
                                {subShortcut !== null && (
                                  <span className="shrink-0 text-xs text-muted tabular-nums">
                                    {subShortcut}
                                  </span>
                                )}
                              </button>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <button
                  role="menuitem"
                  type="button"
                  disabled={item.disabled === true}
                  className="flex w-full items-center justify-between gap-6 px-3 py-1.5 text-left text-sm text-ink hover:bg-ink/5 disabled:opacity-40"
                  onClick={() => {
                    onClose()
                    item.onSelect?.()
                  }}
                >
                  <span className="min-w-0 truncate">{item.label}</span>
                  {shortcut !== null && (
                    <span className="shrink-0 text-xs text-muted tabular-nums">{shortcut}</span>
                  )}
                </button>
              ))}
          </div>
        )
      })}
    </div>,
    document.body
  )
}