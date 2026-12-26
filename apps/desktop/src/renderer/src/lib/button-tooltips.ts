const MAX_LABEL = 120

function labelFor(button: HTMLButtonElement): string {
  const aria = button.getAttribute('aria-label')?.trim() ?? ''
  if (aria !== '') return aria
  const text = (button.textContent ?? '').replace(/\s+/g, ' ').trim()
  return text.length > MAX_LABEL ? `${text.slice(0, MAX_LABEL - 1)}…` : text
}

/**
 * Gives every button without an explicit tooltip a native hover title derived from its
 * aria-label or visible text. Buttons that need a fuller explanation set `title` themselves
 * and are left untouched.
 */
export function installButtonTooltips(): () => void {
  const onOver = (event: MouseEvent): void => {
    const target = event.target
    if (!(target instanceof Element)) return
    const button = target.closest('button')
    if (button === null || button.hasAttribute('title')) return
    const label = labelFor(button)
    if (label !== '') button.title = label
  }
  document.addEventListener('mouseover', onOver, true)
  return () => document.removeEventListener('mouseover', onOver, true)
}