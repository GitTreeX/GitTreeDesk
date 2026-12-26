import { describe, expect, it } from 'vitest'
import { Osc7Tracker, parseOsc7Payload } from '../src/osc7'

describe('parseOsc7Payload', () => {
  it('decodes local file URLs and strips the drive leading slash', () => {
    expect(parseOsc7Payload('file://localhost/E:/Project/towerta')).toBe('E:/Project/towerta')
    expect(parseOsc7Payload('file://localhost/E:/Project/my%20app')).toBe('E:/Project/my app')
  })

  it('keeps POSIX absolute paths intact', () => {
    expect(parseOsc7Payload('file://localhost/home/me/project')).toBe('/home/me/project')
  })

  it('rejects empty payloads', () => {
    expect(parseOsc7Payload('   ')).toBeNull()
  })
})

describe('Osc7Tracker', () => {
  const wrap = (payload: string): string => `\x1b]7;${payload}\x07`

  it('reports the newest directory and ignores duplicates', () => {
    const tracker = new Osc7Tracker()
    expect(tracker.feed(`prompt ${wrap('file://localhost/E:/work/repo')}`)).toBe('E:/work/repo')
    expect(tracker.feed(wrap('file://localhost/E:/work/repo'))).toBeNull()
    expect(tracker.feed(`PS> ${wrap('file://localhost/E:/work')}`)).toBe('E:/work')
  })

  it('handles sequences split across output chunks and ST terminators', () => {
    const tracker = new Osc7Tracker()
    expect(tracker.feed('noise \x1b]7;file://local')).toBeNull()
    expect(tracker.feed("host/E:/work/app\x1b\\more")).toBe('E:/work/app')
  })

  it('ignores unrelated escape sequences', () => {
    const tracker = new Osc7Tracker()
    expect(tracker.feed('\x1b]0;title\x07\x1b[32mok\x1b[0m')).toBeNull()
  })
})