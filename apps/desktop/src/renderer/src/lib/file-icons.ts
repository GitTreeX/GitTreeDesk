/** Visual family used to pick a file-type glyph in Explorer and editor tabs. */
export type FileIconKind =
  | 'default'
  | 'code'
  | 'web'
  | 'style'
  | 'data'
  | 'markdown'
  | 'image'
  | 'media'
  | 'config'
  | 'git'
  | 'docker'
  | 'env'
  | 'lock'
  | 'shell'
  | 'database'
  | 'archive'
  | 'document'
  | 'pdf'
  | 'font'
  | 'text'

const BY_EXTENSION: Readonly<Record<string, FileIconKind>> = {
  // Source code
  ts: 'code',
  tsx: 'code',
  mts: 'code',
  cts: 'code',
  js: 'code',
  jsx: 'code',
  mjs: 'code',
  cjs: 'code',
  py: 'code',
  pyi: 'code',
  go: 'code',
  rs: 'code',
  java: 'code',
  kt: 'code',
  kts: 'code',
  scala: 'code',
  c: 'code',
  h: 'code',
  cc: 'code',
  cpp: 'code',
  cxx: 'code',
  hpp: 'code',
  cs: 'code',
  rb: 'code',
  php: 'code',
  swift: 'code',
  dart: 'code',
  lua: 'code',
  r: 'code',
  vue: 'web',
  svelte: 'web',
  // Web markup and styles
  html: 'web',
  htm: 'web',
  xml: 'web',
  xhtml: 'web',
  css: 'style',
  scss: 'style',
  sass: 'style',
  less: 'style',
  styl: 'style',
  // Structured data and settings
  json: 'data',
  jsonc: 'data',
  json5: 'data',
  yaml: 'data',
  yml: 'data',
  toml: 'data',
  csv: 'data',
  tsv: 'data',
  ini: 'config',
  conf: 'config',
  cfg: 'config',
  properties: 'config',
  editorconfig: 'config',
  // Documentation
  md: 'markdown',
  mdx: 'markdown',
  rst: 'markdown',
  txt: 'text',
  log: 'text',
  license: 'text',
  // Images, audio, video, fonts
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  gif: 'image',
  svg: 'image',
  webp: 'image',
  avif: 'image',
  ico: 'image',
  bmp: 'image',
  tif: 'image',
  tiff: 'image',
  psd: 'image',
  ai: 'image',
  sketch: 'image',
  fig: 'image',
  mp4: 'media',
  mov: 'media',
  webm: 'media',
  mkv: 'media',
  avi: 'media',
  mp3: 'media',
  wav: 'media',
  flac: 'media',
  ogg: 'media',
  m4a: 'media',
  woff: 'font',
  woff2: 'font',
  ttf: 'font',
  otf: 'font',
  eot: 'font',
  // Shell scripts
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  fish: 'shell',
  ps1: 'shell',
  psm1: 'shell',
  bat: 'shell',
  cmd: 'shell',
  // Databases
  sql: 'database',
  sqlite: 'database',
  sqlite3: 'database',
  db: 'database',
  prisma: 'database',
  // Archives
  zip: 'archive',
  tar: 'archive',
  gz: 'archive',
  tgz: 'archive',
  bz2: 'archive',
  xz: 'archive',
  '7z': 'archive',
  rar: 'archive',
  // Documents
  doc: 'document',
  docx: 'document',
  odt: 'document',
  xls: 'document',
  xlsx: 'document',
  ppt: 'document',
  pptx: 'document',
  pdf: 'pdf'
}

const LOCK_FILES = new Set([
  'package-lock.json',
  'npm-shrinkwrap.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
  'cargo.lock',
  'poetry.lock',
  'uv.lock',
  'pipfile.lock',
  'composer.lock',
  'gemfile.lock',
  'go.sum',
  'flake.lock'
])

const CONFIG_FILES = new Set([
  'package.json',
  'tsconfig.json',
  'jsconfig.json',
  'deno.json',
  'deno.jsonc',
  'biome.json',
  'biome.jsonc',
  'makefile',
  'cmakelists.txt',
  'justfile',
  'procfile',
  'vagrantfile',
  'gemfile',
  'pipfile',
  'build.gradle',
  'settings.gradle',
  'pom.xml'
])

const GIT_FILES = new Set(['.gitignore', '.gitattributes', '.gitmodules', '.gitconfig', '.mailmap'])

const DOCKER_FILES = new Set(['dockerfile', 'containerfile', '.dockerignore'])

const CONFIG_DIRS = new Set([
  '.vscode',
  '.idea',
  '.github',
  '.gitlab',
  '.devcontainer',
  '.fleet',
  '.config'
])

const CODE_EXTS = new Set([
  'ts',
  'tsx',
  'mts',
  'cts',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'py',
  'pyi',
  'go',
  'rs',
  'java',
  'kt',
  'kts',
  'scala',
  'c',
  'h',
  'cc',
  'cpp',
  'cxx',
  'hpp',
  'cs',
  'rb',
  'php',
  'swift',
  'dart',
  'lua',
  'r'
])

/** Classifies a file or folder name into a small set of visual icon families. */
export function fileIconKind(name: string, isDir = false): FileIconKind {
  const base = name.split(/[/\\]/).pop() ?? name
  const lower = base.toLowerCase()

  if (isDir) {
    if (lower === '.git') return 'git'
    if (CONFIG_DIRS.has(lower)) return 'config'
    return 'default'
  }

  if (GIT_FILES.has(lower)) return 'git'
  if (DOCKER_FILES.has(lower) || lower.startsWith('docker-compose')) return 'docker'
  if (lower === '.env' || lower.startsWith('.env.')) return 'env'
  if (LOCK_FILES.has(lower) || lower.endsWith('.lock')) return 'lock'
  if (lower.startsWith('readme') || lower.startsWith('changelog')) return 'markdown'
  if (lower === 'license' || lower === 'licence' || lower === 'notice') return 'text'
  if (CONFIG_FILES.has(lower)) return 'config'
  if (lower === '.gitignore' || lower.startsWith('.git')) return 'git'
  if (lower.startsWith('.eslintrc') || lower.startsWith('.prettierrc') || lower === '.editorconfig') {
    return 'config'
  }
  if (lower.startsWith('.')) return 'config'

  const dot = lower.lastIndexOf('.')
  if (dot <= 0 || dot === lower.length - 1) return 'default'
  const ext = lower.slice(dot + 1)
  return BY_EXTENSION[ext] ?? 'default'
}

/** Whether a name is classified as source code (used by tests and grouping helpers). */
export function isCodeFile(name: string): boolean {
  const lower = name.toLowerCase()
  const dot = lower.lastIndexOf('.')
  return dot > 0 && CODE_EXTS.has(lower.slice(dot + 1))
}