import { describe, expect, it } from 'vitest'
import { createScopeMatcher } from '@gitreedesk/workspace-core'

describe('createScopeMatcher', () => {
  it('matches a plain folder or file path and everything below it', () => {
    const inSrc = createScopeMatcher(['src'])
    expect(inSrc('src')).toBe(true)
    expect(inSrc('src/app.ts')).toBe(true)
    expect(inSrc('src/nested/deep/file.ts')).toBe(true)
    expect(inSrc('src2/app.ts')).toBe(false)
    expect(inSrc('docs/src/app.ts')).toBe(false)

    const fileOnly = createScopeMatcher(['package.json'])
    expect(fileOnly('package.json')).toBe(true)
    expect(fileOnly('package.json.bak')).toBe(false)
    expect(fileOnly('apps/package.json')).toBe(false)
  })

  it('normalizes leading ./ and trailing slashes', () => {
    const match = createScopeMatcher(['./src/', 'docs\\guide\\'])
    expect(match('src/a.ts')).toBe(true)
    expect(match('docs/guide/page.md')).toBe(true)
  })

  it('treats globs as selecting any directory they match and its contents', () => {
    const packages = createScopeMatcher(['packages/*'])
    expect(packages('packages/git-core')).toBe(true)
    expect(packages('packages/git-core/src/index.ts')).toBe(true)
    expect(packages('packages')).toBe(false)
    expect(packages('packages2/a.ts')).toBe(false)

    const markdown = createScopeMatcher(['**/*.md'])
    expect(markdown('README.md')).toBe(true)
    expect(markdown('docs/guide/page.md')).toBe(true)
    expect(markdown('docs/guide/page.mdx')).toBe(false)
  })

  it('combines multiple patterns and ignores empty ones', () => {
    const match = createScopeMatcher(['', '  ', 'src', '**/*.md'])
    expect(match('src/a.ts')).toBe(true)
    expect(match('docs/page.md')).toBe(true)
    expect(match('docs/page.txt')).toBe(false)
    expect(createScopeMatcher([])('src/a.ts')).toBe(false)
    expect(createScopeMatcher(['  '])('src/a.ts')).toBe(false)
  })

  it('matches plain paths without regard to case on Windows only', () => {
    const match = createScopeMatcher(['SRC'])
    expect(match('src/a.ts')).toBe(process.platform === 'win32')
  })
})