import { describe, expect, it } from 'vitest'
import { fileIconKind, isCodeFile } from '../src/renderer/src/lib/file-icons'

describe('fileIconKind', () => {
  it('recognises well-known configuration and tool files by name', () => {
    expect(fileIconKind('.gitignore')).toBe('git')
    expect(fileIconKind('.gitattributes')).toBe('git')
    expect(fileIconKind('Dockerfile')).toBe('docker')
    expect(fileIconKind('docker-compose.yml')).toBe('docker')
    expect(fileIconKind('.env')).toBe('env')
    expect(fileIconKind('.env.local')).toBe('env')
    expect(fileIconKind('package-lock.json')).toBe('lock')
    expect(fileIconKind('pnpm-lock.yaml')).toBe('lock')
    expect(fileIconKind('package.json')).toBe('config')
    expect(fileIconKind('tsconfig.json')).toBe('config')
    expect(fileIconKind('.prettierrc')).toBe('config')
    expect(fileIconKind('README.md')).toBe('markdown')
    expect(fileIconKind('LICENSE')).toBe('text')
  })

  it('classifies folders, including tool folders such as .vscode', () => {
    expect(fileIconKind('.vscode', true)).toBe('config')
    expect(fileIconKind('.git', true)).toBe('git')
    expect(fileIconKind('.github', true)).toBe('config')
    expect(fileIconKind('src', true)).toBe('default')
  })

  it('maps common extensions into visual families', () => {
    expect(fileIconKind('App.tsx')).toBe('code')
    expect(fileIconKind('main.py')).toBe('code')
    expect(fileIconKind('index.html')).toBe('web')
    expect(fileIconKind('theme.scss')).toBe('style')
    expect(fileIconKind('data.json')).toBe('data')
    expect(fileIconKind('logo.png')).toBe('image')
    expect(fileIconKind('clip.mp4')).toBe('media')
    expect(fileIconKind('deploy.sh')).toBe('shell')
    expect(fileIconKind('schema.sql')).toBe('database')
    expect(fileIconKind('bundle.zip')).toBe('archive')
    expect(fileIconKind('report.pdf')).toBe('pdf')
    expect(fileIconKind('Inter.woff2')).toBe('font')
    expect(fileIconKind('notes.txt')).toBe('text')
    expect(fileIconKind('unknown.binary')).toBe('default')
    expect(fileIconKind('Makefile')).toBe('config')
  })

  it('reports source files for code helpers', () => {
    expect(isCodeFile('App.tsx')).toBe(true)
    expect(isCodeFile('README.md')).toBe(false)
  })
})