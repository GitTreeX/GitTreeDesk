/** Decodes one OSC 7 payload (`file://host/path`) into a filesystem path. */
export function parseOsc7Payload(payload: string): string | null {
  const trimmed = payload.trim()
  if (trimmed.length === 0) return null
  let path: string
  if (/^file:\/\//i.test(trimmed)) {
    try {
      path = decodeURIComponent(new URL(trimmed).pathname)
    } catch {
      path = trimmed.replace(/^file:\/\/[^/]*/i, '')
      try {
        path = decodeURIComponent(path)
      } catch {
        return null
      }
    }
  } else {
    try {
      path = decodeURIComponent(trimmed)
    } catch {
      return null
    }
  }
  if (/^\/[A-Za-z]:\//.test(path)) path = path.slice(1)
  if (path.length === 0) return null
  return path.replace(/\\/g, '/')
}

/**
 * Incremental OSC 7 scanner for chunks of pty output. Escape sequences may be split across
 * chunks, so an incomplete trailing prefix is retained until the next chunk arrives.
 */
export class Osc7Tracker {
  #pending = ''
  #lastPath: string | null = null

  /** Feeds output text and returns the newest reported cwd when it changed, else `null`. */
  feed(text: string): string | null {
    this.#pending += text
    let latest: string | null = null
    while (true) {
      const start = this.#pending.indexOf('\x1b]7;')
      if (start < 0) {
        this.#pending = this.#pending.slice(-8)
        break
      }
      if (start > 0) this.#pending = this.#pending.slice(start)
      const bel = this.#pending.indexOf('\x07', 4)
      const st = this.#pending.indexOf('\x1b\\', 4)
      let end = -1
      let skip = 1
      if (bel >= 0 && (st < 0 || bel < st)) {
        end = bel
        skip = 1
      } else if (st >= 0) {
        end = st
        skip = 2
      }
      if (end < 0) {
        if (this.#pending.length > 4096) this.#pending = this.#pending.slice(-8)
        break
      }
      const parsed = parseOsc7Payload(this.#pending.slice(4, end))
      if (parsed !== null) latest = parsed
      this.#pending = this.#pending.slice(end + skip)
    }
    if (latest === null || latest === this.#lastPath) return null
    this.#lastPath = latest
    return latest
  }
}