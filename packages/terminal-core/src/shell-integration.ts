import { basename } from 'node:path'

const POWERSHELL_SHELLS = new Set(['pwsh', 'pwsh.exe', 'powershell', 'powershell.exe'])
const POWERSHELL_COMMAND_ARGS = new Set([
  '-command',
  '-c',
  '-encodedcommand',
  '-e',
  '-ec',
  '-file',
  '-f'
])

/**
 * Wraps the current PowerShell prompt so every prompt reports its working directory through
 * OSC 7. Invisible to the user; the original prompt function keeps producing the prompt text.
 */
const POWERSHELL_PROMPT_SCRIPT = [
  '$esc=[char]27;$bel=[char]7',
  '$global:__gtdOrigPrompt=$function:prompt',
  'function global:prompt{$p=(Get-Location).ProviderPath;if($p){$u=$p.Replace([char]92,[char]47);[Console]::Write("$esc]7;file://localhost/$([System.Uri]::EscapeUriString($u))$bel")};if($global:__gtdOrigPrompt){& $global:__gtdOrigPrompt}}'
].join(';')

/**
 * Adds the cwd-reporting bootstrap to a detected PowerShell profile when the profile does not
 * already start with an explicit command. Other shells are returned unchanged.
 */
export function withShellIntegrationArgs(
  shell: string,
  args: readonly string[]
): string[] {
  // `basename` only splits on the host separator; normalize Windows paths so
  // backslash-separated PowerShell paths resolve on any runner.
  const name = basename(shell.replace(/\\/g, '/')).toLowerCase()
  if (!POWERSHELL_SHELLS.has(name)) return [...args]
  if (args.some((arg) => POWERSHELL_COMMAND_ARGS.has(arg.toLowerCase()))) return [...args]
  return [...args, '-NoExit', '-Command', POWERSHELL_PROMPT_SCRIPT]
}

export const SHELL_INTEGRATION_SCRIPT = POWERSHELL_PROMPT_SCRIPT