import { execFileSync, spawn } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { join, win32 } from 'node:path'
import type {
  ExternalToolInfo,
  ExternalToolKind,
  ExternalToolLineStyle,
  ExternalToolTarget
} from '@gitreedesk/shared'

/** One known application; detection probes its commands and install locations in order. */
interface ToolDescriptor {
  id: string
  name: string
  kind: ExternalToolKind
  targets: readonly ExternalToolTarget[]
  lineStyle: ExternalToolLineStyle | null
  /** Commands looked up on `PATH` (bare names). */
  commands: readonly string[]
  /** Windows install paths, with `${VAR}` placeholders expanded from the environment. */
  winPaths?: readonly string[]
  /** macOS `.app` bundle names under `/Applications` or `~/Applications`. */
  macApps?: readonly string[]
  /** Directory + entry pattern probes for installs that carry a version in the folder name. */
  scans?: readonly ToolScan[]
  /** `App Paths` registry value names, e.g. `Code.exe`. */
  appPaths?: readonly string[]
}

interface ToolScan {
  /** Directory template; `${VAR}` placeholders are expanded from the environment. */
  root: string
  /** Entry names matching this pattern are considered. */
  pattern: RegExp
  /** Path inside a matched directory (or matched file itself when omitted). */
  child?: string
}

const WINDOWS_EXTS = ['.exe', '.cmd', '.bat', '']

/** GUI apps first, then CLI agents; builtins are prepended at the end of detection. */
const GUI_TOOLS: readonly ToolDescriptor[] = [
  {
    id: 'vscode',
    name: 'Visual Studio Code',
    kind: 'gui',
    targets: ['file', 'dir'],
    lineStyle: 'goto',
    commands: ['code'],
    winPaths: [
      '${LOCALAPPDATA}\\Programs\\Microsoft VS Code\\bin\\code.cmd',
      '${LOCALAPPDATA}\\Programs\\Microsoft VS Code\\Code.exe',
      '${ProgramFiles}\\Microsoft VS Code\\bin\\code.cmd',
      '${ProgramFiles}\\Microsoft VS Code\\Code.exe',
      '${ProgramFiles(x86)}\\Microsoft VS Code\\bin\\code.cmd',
      '${ProgramFiles(x86)}\\Microsoft VS Code\\Code.exe'
    ],
    macApps: ['Visual Studio Code'],
    appPaths: ['Code.exe']
  },
  {
    id: 'vscode-insiders',
    name: 'Visual Studio Code Insiders',
    kind: 'gui',
    targets: ['file', 'dir'],
    lineStyle: 'goto',
    commands: ['code-insiders'],
    winPaths: [
      '${LOCALAPPDATA}\\Programs\\Microsoft VS Code Insiders\\bin\\code-insiders.cmd',
      '${LOCALAPPDATA}\\Programs\\Microsoft VS Code Insiders\\Code - Insiders.exe',
      '${ProgramFiles}\\Microsoft VS Code Insiders\\bin\\code-insiders.cmd',
      '${ProgramFiles}\\Microsoft VS Code Insiders\\Code - Insiders.exe'
    ],
    macApps: ['Visual Studio Code - Insiders'],
    appPaths: ['Code - Insiders.exe']
  },
  {
    id: 'cursor',
    name: 'Cursor',
    kind: 'gui',
    targets: ['file', 'dir'],
    lineStyle: 'goto',
    commands: ['cursor'],
    winPaths: [
      '${LOCALAPPDATA}\\Programs\\cursor\\resources\\app\\bin\\cursor.cmd',
      '${LOCALAPPDATA}\\Programs\\Cursor\\resources\\app\\bin\\cursor.cmd',
      '${LOCALAPPDATA}\\Programs\\cursor\\Cursor.exe',
      '${ProgramFiles}\\Cursor\\Cursor.exe'
    ],
    macApps: ['Cursor'],
    appPaths: ['Cursor.exe']
  },
  {
    id: 'trae',
    name: 'Trae',
    kind: 'gui',
    targets: ['file', 'dir'],
    lineStyle: 'goto',
    commands: ['trae'],
    winPaths: [
      '${LOCALAPPDATA}\\Programs\\Trae\\bin\\trae.cmd',
      '${LOCALAPPDATA}\\Programs\\Trae\\Trae.exe',
      '${LOCALAPPDATA}\\Programs\\Trae CN\\bin\\trae.cmd',
      '${LOCALAPPDATA}\\Programs\\Trae CN\\Trae CN.exe'
    ],
    macApps: ['Trae', 'Trae CN'],
    appPaths: ['Trae.exe', 'Trae CN.exe']
  },
  {
    id: 'codebuddy',
    name: 'CodeBuddy',
    kind: 'gui',
    targets: ['file', 'dir'],
    lineStyle: 'goto',
    commands: ['codebuddy'],
    winPaths: [
      '${LOCALAPPDATA}\\Programs\\CodeBuddy\\bin\\codebuddy.cmd',
      '${LOCALAPPDATA}\\Programs\\CodeBuddy\\CodeBuddy.exe'
    ],
    macApps: ['CodeBuddy'],
    appPaths: ['CodeBuddy.exe']
  },
  {
    id: 'idea',
    name: 'IntelliJ IDEA',
    kind: 'gui',
    targets: ['file', 'dir'],
    lineStyle: 'lineFlag',
    commands: ['idea', 'idea64'],
    winPaths: ['${LOCALAPPDATA}\\JetBrains\\Toolbox\\scripts\\idea.cmd'],
    scans: [{ root: '${ProgramFiles}\\JetBrains', pattern: /^IntelliJ IDEA/i, child: 'bin/idea64.exe' }],
    macApps: ['IntelliJ IDEA', 'IntelliJ IDEA CE', 'IntelliJ IDEA Ultimate', 'IntelliJ IDEA Community Edition']
  },
  {
    id: 'webstorm',
    name: 'WebStorm',
    kind: 'gui',
    targets: ['file', 'dir'],
    lineStyle: 'lineFlag',
    commands: ['webstorm', 'webstorm64'],
    winPaths: ['${LOCALAPPDATA}\\JetBrains\\Toolbox\\scripts\\webstorm.cmd'],
    scans: [{ root: '${ProgramFiles}\\JetBrains', pattern: /^WebStorm/i, child: 'bin/webstorm64.exe' }],
    macApps: ['WebStorm']
  },
  {
    id: 'pycharm',
    name: 'PyCharm',
    kind: 'gui',
    targets: ['file', 'dir'],
    lineStyle: 'lineFlag',
    commands: ['pycharm', 'pycharm64'],
    winPaths: ['${LOCALAPPDATA}\\JetBrains\\Toolbox\\scripts\\pycharm.cmd'],
    scans: [{ root: '${ProgramFiles}\\JetBrains', pattern: /^PyCharm/i, child: 'bin/pycharm64.exe' }],
    macApps: ['PyCharm', 'PyCharm CE', 'PyCharm Professional', 'PyCharm Community Edition']
  },
  {
    id: 'goland',
    name: 'GoLand',
    kind: 'gui',
    targets: ['file', 'dir'],
    lineStyle: 'lineFlag',
    commands: ['goland', 'goland64'],
    winPaths: ['${LOCALAPPDATA}\\JetBrains\\Toolbox\\scripts\\goland.cmd'],
    scans: [{ root: '${ProgramFiles}\\JetBrains', pattern: /^GoLand/i, child: 'bin/goland64.exe' }],
    macApps: ['GoLand']
  },
  {
    id: 'android-studio',
    name: 'Android Studio',
    kind: 'gui',
    targets: ['file', 'dir'],
    lineStyle: 'lineFlag',
    commands: ['studio', 'studio64'],
    winPaths: ['${LOCALAPPDATA}\\JetBrains\\Toolbox\\scripts\\studio.cmd'],
    scans: [{ root: '${ProgramFiles}\\Android\\Android Studio', pattern: /^bin$/, child: 'studio64.exe' }],
    macApps: ['Android Studio']
  },
  {
    id: 'workbuddy',
    name: 'WorkBuddy',
    kind: 'gui',
    targets: ['file', 'dir'],
    lineStyle: null,
    commands: ['workbuddy'],
    winPaths: [
      '${LOCALAPPDATA}\\Programs\\WorkBuddy\\WorkBuddy.exe',
      '${LOCALAPPDATA}\\Programs\\workbuddy\\WorkBuddy.exe',
      '${ProgramFiles}\\WorkBuddy\\WorkBuddy.exe'
    ],
    macApps: ['WorkBuddy'],
    appPaths: ['WorkBuddy.exe']
  },
  {
    id: 'doubao',
    name: '豆包',
    kind: 'gui',
    targets: ['file', 'dir'],
    lineStyle: null,
    commands: ['doubao'],
    winPaths: [
      '${LOCALAPPDATA}\\Programs\\Doubao\\Doubao.exe',
      '${LOCALAPPDATA}\\Doubao\\Application\\Doubao.exe',
      '${LOCALAPPDATA}\\Programs\\doubao\\Doubao.exe'
    ],
    macApps: ['Doubao'],
    appPaths: ['Doubao.exe']
  }
]

const CLI_TOOLS: readonly ToolDescriptor[] = [
  {
    id: 'codex',
    name: 'Codex',
    kind: 'cli',
    targets: ['file', 'dir'],
    lineStyle: null,
    commands: ['codex']
  },
  {
    id: 'claude',
    name: 'Claude Code',
    kind: 'cli',
    targets: ['file', 'dir'],
    lineStyle: null,
    commands: ['claude']
  },
  {
    id: 'gemini',
    name: 'Gemini CLI',
    kind: 'cli',
    targets: ['file', 'dir'],
    lineStyle: null,
    commands: ['gemini']
  }
]

const BUILTIN_TOOLS: readonly ExternalToolInfo[] = [
  {
    id: 'file-manager',
    name: 'File Manager',
    kind: 'fileManager',
    executable: '',
    args: [],
    targets: ['file', 'dir'],
    lineStyle: null
  },
  {
    id: 'system-default',
    name: 'Default App',
    kind: 'defaultApp',
    executable: '',
    args: [],
    targets: ['file'],
    lineStyle: null
  }
]

export interface DetectToolsOptions {
  platform: NodeJS.Platform
  env: Readonly<Record<string, string | undefined>>
  exists?: (path: string) => boolean
  readdir?: (path: string) => string[]
  /** Windows `App Paths` lookup; injected so tests stay off the registry. */
  appPath?: (filename: string) => string | null
  /** Overrides for the macOS applications directories. */
  macDirs?: readonly string[]
}

function expandEnv(template: string, env: Readonly<Record<string, string | undefined>>): string {
  return template.replace(/\$\{([^}]+)\}/g, (match, name: string) => {
    const value = env[name]
    return value === undefined || value.length === 0 ? match : value
  })
}

function defaultExists(path: string): boolean {
  try {
    return existsSync(path) && statSync(path).isFile()
  } catch {
    return false
  }
}

function isFile(exists: (path: string) => boolean, path: string): boolean {
  return exists(path)
}

/** Looks up a bare command on PATH, trying each Windows executable suffix. */
function findOnPath(
  command: string,
  platform: NodeJS.Platform,
  env: Readonly<Record<string, string | undefined>>,
  exists: (path: string) => boolean
): string | null {
  const pathValue = env['PATH'] ?? env['Path'] ?? ''
  if (pathValue.length === 0) return null
  const separators = platform === 'win32' ? ';' : ':'
  const dirs = pathValue.split(separators).filter((entry) => entry.trim().length > 0)
  const suffixes = platform === 'win32' ? WINDOWS_EXTS : ['']
  for (const dir of dirs) {
    for (const suffix of suffixes) {
      const candidate =
        platform === 'win32' ? win32.join(dir, `${command}${suffix}`) : `${dir}/${command}${suffix}`
      if (isFile(exists, candidate)) return candidate
    }
  }
  return null
}

function findMacBundle(
  apps: readonly string[],
  exists: (path: string) => boolean,
  readdir: (path: string) => string[],
  macDirs: readonly string[]
): string | null {
  for (const dir of macDirs) {
    let entries: string[]
    try {
      entries = readdir(dir)
    } catch {
      continue
    }
    for (const app of apps) {
      const target = `${app}.app`.toLowerCase()
      const exact = entries.find((entry) => entry.toLowerCase() === target)
      if (exact !== undefined && exists(`${dir}/${exact}`)) return `${dir}/${exact}`
    }
  }
  return null
}

function findWindowsScan(
  scans: readonly ToolScan[],
  env: Readonly<Record<string, string | undefined>>,
  exists: (path: string) => boolean,
  readdir: (path: string) => string[]
): string | null {
  for (const scan of scans) {
    const root = expandEnv(scan.root, env)
    if (root.includes('${')) continue
    let entries: string[]
    try {
      entries = readdir(root)
    } catch {
      continue
    }
    for (const entry of entries) {
      if (!scan.pattern.test(entry)) continue
      const child =
        scan.child === undefined ? win32.join(root, entry) : win32.join(root, entry, scan.child)
      if (isFile(exists, child)) return child
    }
  }
  return null
}

function probeTool(
  descriptor: ToolDescriptor,
  options: DetectToolsOptions,
  exists: (path: string) => boolean,
  readdir: (path: string) => string[]
): ExternalToolInfo | null {
  const { platform, env } = options
  let executable: string | null = null
  let args: string[] = []

  // 1. Commands on PATH (the CLI shim is fastest for GUI editors too).
  for (const command of descriptor.commands) {
    executable = findOnPath(command, platform, env, exists)
    if (executable !== null) break
  }

  // 2. Platform-specific install locations.
  if (executable === null && platform === 'win32') {
    for (const template of descriptor.winPaths ?? []) {
      const candidate = win32.normalize(expandEnv(template, env))
      if (candidate.includes('${')) continue
      if (isFile(exists, candidate)) {
        executable = candidate
        break
      }
    }
    if (executable === null && descriptor.scans !== undefined) {
      executable = findWindowsScan(descriptor.scans, env, exists, readdir)
    }
    if (executable === null && descriptor.appPaths !== undefined && options.appPath !== undefined) {
      for (const filename of descriptor.appPaths) {
        const found = options.appPath(filename)
        if (found !== null && exists(found)) {
          executable = found
          break
        }
      }
    }
  }

  if (executable === null && platform === 'darwin' && descriptor.macApps !== undefined) {
    const macDirs =
      options.macDirs ?? ['/Applications', `${env['HOME'] ?? ''}/Applications`]
    const bundle = findMacBundle(descriptor.macApps, exists, readdir, macDirs)
    if (bundle !== null) {
      executable = '/usr/bin/open'
      args = ['-na', bundle, '--args']
    }
  }

  if (executable === null) return null
  return {
    id: descriptor.id,
    name: descriptor.name,
    kind: descriptor.kind,
    executable,
    args,
    targets: [...descriptor.targets],
    lineStyle: descriptor.lineStyle
  }
}

/** Detects installed external tools; builtins come first, then GUI apps and CLI agents. */
export function detectExternalTools(options: DetectToolsOptions): ExternalToolInfo[] {
  const exists = options.exists ?? defaultExists
  const readdir = options.readdir ?? ((path: string) => readdirSync(path))
  const tools: ExternalToolInfo[] = [...BUILTIN_TOOLS]
  for (const descriptor of [...GUI_TOOLS, ...CLI_TOOLS]) {
    const tool = probeTool(descriptor, options, exists, readdir)
    if (tool !== null) tools.push(tool)
  }
  return tools
}

/** Reads an `App Paths` registry default value once per filename; failures mean "not registered". */
export function readWindowsAppPath(filename: string): string | null {
  const roots = [
    `HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\${filename}`,
    `HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\${filename}`,
    `HKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\App Paths\\${filename}`
  ]
  for (const key of roots) {
    try {
      const output = execFileSync('reg', ['query', key, '/ve'], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore']
      }).toString()
      const match = output.match(/REG_SZ\s+(.+)/i)
      const exe = match?.[1]?.trim().replace(/^"|"$/g, '')
      if (exe !== undefined && exe.length > 0) return exe
    } catch {
      // Key missing or reg unavailable — try the next root.
    }
  }
  return null
}

/** Caches the detected tool list; detection is cheap but the result never changes mid-run. */
export class ExternalToolsService {
  readonly #options: DetectToolsOptions
  #tools: ExternalToolInfo[] | null = null

  constructor(options: Partial<DetectToolsOptions> = {}) {
    const platform = options.platform ?? process.platform
    this.#options = {
      platform,
      env: options.env ?? process.env,
      ...(options.exists === undefined ? {} : { exists: options.exists }),
      ...(options.readdir === undefined ? {} : { readdir: options.readdir }),
      ...(options.macDirs === undefined ? {} : { macDirs: options.macDirs }),
      ...(options.appPath !== undefined
        ? { appPath: options.appPath }
        : platform === 'win32'
          ? { appPath: readWindowsAppPath }
          : {})
    }
  }

  list(): ExternalToolInfo[] {
    this.#tools ??= detectExternalTools(this.#options)
    return this.#tools
  }

  find(toolId: string): ExternalToolInfo | undefined {
    return this.list().find((tool) => tool.id === toolId)
  }
}

/** Args for a GUI editor invocation, applying the tool's line-number convention. */
export function buildToolArgs(
  tool: ExternalToolInfo,
  targetPath: string,
  line: number | undefined
): string[] {
  const base = [...tool.args]
  if (line === undefined || tool.lineStyle === null) return [...base, targetPath]
  if (tool.lineStyle === 'goto') return [...base, '--goto', `${targetPath}:${line}`]
  return [...base, '--line', String(line), targetPath]
}

/**
 * Launches a detached GUI process from an argv array — no shell string, so spaces and
 * metacharacters in paths never need quoting. Resolves true once the process spawned.
 */
export function spawnDetached(
  executable: string,
  args: readonly string[],
  cwd: string
): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false
    let child
    try {
      child = spawn(executable, [...args], {
        cwd,
        detached: true,
        stdio: 'ignore',
        windowsHide: false
      })
    } catch {
      resolve(false)
      return
    }
    const finish = (ok: boolean): void => {
      if (settled) return
      settled = true
      resolve(ok)
    }
    child.once('error', () => finish(false))
    child.once('spawn', () => {
      child.unref()
      finish(true)
    })
  })
}