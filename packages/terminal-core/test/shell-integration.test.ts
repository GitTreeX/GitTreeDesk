import { describe, expect, it } from 'vitest'
import { withShellIntegrationArgs } from '../src/shell-integration'

describe('withShellIntegrationArgs', () => {
  it('appends the OSC 7 prompt bootstrap to detected PowerShell profiles', () => {
    const args = withShellIntegrationArgs('C:\\Program Files\\PowerShell\\7\\pwsh.exe', ['-NoLogo'])
    expect(args.slice(0, 1)).toEqual(['-NoLogo'])
    expect(args.slice(1, 3)).toEqual(['-NoExit', '-Command'])
    expect(args[3]).toContain('function global:prompt')
    expect(args[3]).toContain(']7;file://localhost/')
  })

  it('handles Windows PowerShell and bare pwsh names', () => {
    for (const shell of ['powershell.exe', 'pwsh', '/usr/bin/pwsh']) {
      const args = withShellIntegrationArgs(shell, [])
      expect(args).toContain('-NoExit')
      expect(args).toContain('-Command')
    }
  })

  it('leaves non-PowerShell shells and explicit commands untouched', () => {
    expect(withShellIntegrationArgs('/bin/zsh', ['-l'])).toEqual(['-l'])
    expect(withShellIntegrationArgs('cmd.exe', [])).toEqual([])
    const explicit = ['-NoLogo', '-Command', 'echo hi']
    expect(withShellIntegrationArgs('pwsh.exe', explicit)).toEqual(explicit)
    const script = ['-NoLogo', '-File', 'run.ps1']
    expect(withShellIntegrationArgs('pwsh.exe', script)).toEqual(script)
  })
})