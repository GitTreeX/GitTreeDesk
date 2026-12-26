import { describe, expect, it } from 'vitest'
import {
  buildToolArgs,
  detectExternalTools,
  type DetectToolsOptions
} from '../src/main/services/external-tools'

const NONE = (): boolean => false

function files(paths: readonly string[]) {
  const set = new Set(paths)
  return (path: string): boolean => set.has(path)
}

function dirs(entries: Record<string, readonly string[]>) {
  return (path: string): string[] => {
    const found = entries[path]
    if (found === undefined) throw new Error(`ENOENT: ${path}`)
    return [...found]
  }
}

function options(overrides: Partial<DetectToolsOptions>): DetectToolsOptions {
  return {
    platform: 'win32',
    env: {},
    exists: NONE,
    readdir: dirs({}),
    ...overrides
  }
}

describe('detectExternalTools', () => {
  it('always includes the built-in file manager and default app first', () => {
    const tools = detectExternalTools(options({}))
    expect(tools.map((tool) => tool.id)).toEqual(['file-manager', 'system-default'])
    expect(tools[0]?.kind).toBe('fileManager')
    expect(tools[1]?.targets).toEqual(['file'])
  })

  it('finds a GUI editor on PATH on Windows', () => {
    const tools = detectExternalTools(
      options({
        env: { PATH: 'C:\\Windows\\System32;C:\\Tools\\bin' },
        exists: files(['C:\\Tools\\bin\\code.cmd'])
      })
    )
    const code = tools.find((tool) => tool.id === 'vscode')
    expect(code).toMatchObject({
      kind: 'gui',
      executable: 'C:\\Tools\\bin\\code.cmd',
      lineStyle: 'goto',
      targets: ['file', 'dir']
    })
  })

  it('falls back to standard Windows install locations', () => {
    const tools = detectExternalTools(
      options({
        env: { LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local', PATH: 'C:\\Windows' },
        exists: files(['C:\\Users\\me\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe'])
      })
    )
    expect(tools.find((tool) => tool.id === 'vscode')?.executable).toBe(
      'C:\\Users\\me\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe'
    )
  })

  it('finds JetBrains Toolbox scripts and installed IDE directories', () => {
    const tools = detectExternalTools(
      options({
        env: {
          LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local',
          ProgramFiles: 'C:\\Program Files',
          PATH: ''
        },
        exists: files([
          'C:\\Users\\me\\AppData\\Local\\JetBrains\\Toolbox\\scripts\\idea.cmd',
          'C:\\Program Files\\JetBrains\\WebStorm 2026.1\\bin\\webstorm64.exe'
        ]),
        readdir: dirs({
          'C:\\Program Files\\JetBrains': ['WebStorm 2026.1', 'PyCharm Helper']
        })
      })
    )
    expect(tools.find((tool) => tool.id === 'idea')).toMatchObject({
      executable: 'C:\\Users\\me\\AppData\\Local\\JetBrains\\Toolbox\\scripts\\idea.cmd',
      lineStyle: 'lineFlag'
    })
    expect(tools.find((tool) => tool.id === 'webstorm')?.executable).toBe(
      'C:\\Program Files\\JetBrains\\WebStorm 2026.1\\bin\\webstorm64.exe'
    )
    expect(tools.find((tool) => tool.id === 'pycharm')).toBeUndefined()
  })

  it('uses the Windows App Paths registration when locations do not match', () => {
    const tools = detectExternalTools(
      options({
        env: { PATH: '' },
        exists: files(['D:\\Apps\\Doubao\\Doubao.exe']),
        appPath: (filename) => (filename === 'Doubao.exe' ? 'D:\\Apps\\Doubao\\Doubao.exe' : null)
      })
    )
    expect(tools.find((tool) => tool.id === 'doubao')?.executable).toBe('D:\\Apps\\Doubao\\Doubao.exe')
  })

  it('detects macOS application bundles through open -na … --args', () => {
    const tools = detectExternalTools(
      options({
        platform: 'darwin',
        env: { PATH: '', HOME: '/Users/me' },
        exists: files(['/Applications/Cursor.app']),
        readdir: dirs({ '/Applications': ['Cursor.app', 'Safari.app'], '/Users/me/Applications': [] })
      })
    )
    expect(tools.find((tool) => tool.id === 'cursor')).toMatchObject({
      executable: '/usr/bin/open',
      args: ['-na', '/Applications/Cursor.app', '--args'],
      kind: 'gui'
    })
  })

  it('lists CLI agents after GUI editors and keeps them as cli tools', () => {
    const tools = detectExternalTools(
      options({
        platform: 'linux',
        env: { PATH: '/usr/local/bin:/usr/bin' },
        exists: files(['/usr/local/bin/code', '/usr/local/bin/codex', '/usr/local/bin/claude'])
      })
    )
    expect(tools.map((tool) => tool.id)).toEqual([
      'file-manager',
      'system-default',
      'vscode',
      'codex',
      'claude'
    ])
    expect(tools.find((tool) => tool.id === 'codex')).toMatchObject({
      kind: 'cli',
      executable: '/usr/local/bin/codex'
    })
  })
})

describe('buildToolArgs', () => {
  const base = {
    id: 'vscode',
    name: 'Visual Studio Code',
    kind: 'gui' as const,
    executable: '/usr/bin/code',
    targets: ['file' as const, 'dir' as const]
  }

  it('passes just the path when there is no line or the tool has no line style', () => {
    expect(buildToolArgs({ ...base, args: [], lineStyle: 'goto' }, '/w/a.ts', undefined)).toEqual([
      '/w/a.ts'
    ])
    expect(
      buildToolArgs({ ...base, id: 'doubao', args: [], lineStyle: null }, '/w/a.ts', 10)
    ).toEqual(['/w/a.ts'])
  })

  it('uses --goto for editors with the VS Code line convention and keeps leading args', () => {
    expect(
      buildToolArgs(
        { ...base, args: ['-na', '/Applications/Cursor.app', '--args'], lineStyle: 'goto' },
        '/w/a.ts',
        12
      )
    ).toEqual(['-na', '/Applications/Cursor.app', '--args', '--goto', '/w/a.ts:12'])
  })

  it('uses --line for JetBrains style tools', () => {
    expect(
      buildToolArgs(
        { ...base, id: 'idea', args: [], lineStyle: 'lineFlag' },
        '/w/a.ts',
        12
      )
    ).toEqual(['--line', '12', '/w/a.ts'])
  })
})