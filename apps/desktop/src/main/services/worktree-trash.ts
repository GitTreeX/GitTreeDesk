import { spawn } from 'node:child_process'
import { lstat, readdir, rm, rmdir, unlink } from 'node:fs/promises'
import { join, normalize } from 'node:path'
import { ServiceError } from './errors'

/**
 * Moves a folder as a single entry to the Windows Recycle Bin. SHFileOperation is
 * what Explorer uses: it recycles the folder itself instead of flattening every
 * file into the Recycle Bin, removes ignored content such as node_modules too, and
 * shows the system progress dialog while a large folder is being moved.
 */
const RECYCLE_SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class GitTreeDeskRecycle {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  private struct SHFILEOPSTRUCT {
    public IntPtr hwnd;
    public uint wFunc;
    public string pFrom;
    public string pTo;
    public ushort fFlags;
    [MarshalAs(UnmanagedType.Bool)]
    public bool fAnyOperationsAborted;
    public IntPtr hNameMappings;
    public string lpszProgressTitle;
  }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
  private static extern int SHFileOperation(ref SHFILEOPSTRUCT lpFileOp);
  private const uint FO_DELETE = 3;
  private const ushort FOF_ALLOWUNDO = 0x0040;
  private const ushort FOF_NOCONFIRMATION = 0x0010;
  private const ushort FOF_NOERRORUI = 0x0400;
  private const ushort FOF_SIMPLEPROGRESS = 0x0100;
  public static int Delete(string path) {
    SHFILEOPSTRUCT op = new SHFILEOPSTRUCT();
    op.wFunc = FO_DELETE;
    op.pFrom = path + "\\0\\0";
    op.pTo = null;
    op.fFlags = (ushort)(FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_NOERRORUI | FOF_SIMPLEPROGRESS);
    int result = SHFileOperation(ref op);
    if (result != 0) return result;
    return op.fAnyOperationsAborted ? 1223 : 0;
  }
}
'@
$code = [GitTreeDeskRecycle]::Delete($env:GTD_WORKTREE_PATH)
if ($code -eq 1223) {
  [Console]::Error.WriteLine('cancelled')
  exit 1223
}
if ($code -ne 0) {
  [Console]::Error.WriteLine("SHFileOperation failed with code $code")
  exit 1
}
`

/**
 * Removes symlinks and directory junctions (such as a worktree's pnpm-linked
 * node_modules) without following them, so the target in the main checkout is
 * untouched. The shell's recycle operation leaves these reparse points behind.
 */
async function removeReparseLinks(dir: string): Promise<void> {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
    throw error
  }
  for (const entry of entries) {
    const full = join(dir, entry.name)
    let stats
    try {
      stats = await lstat(full)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue
      throw error
    }
    if (stats.isSymbolicLink()) {
      try {
        await unlink(full)
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code
        if (code === 'EPERM' || code === 'EISDIR') await rmdir(full)
        else throw error
      }
    } else if (stats.isDirectory()) {
      await removeReparseLinks(full)
    }
  }
}

async function recycleFolderOnWindows(path: string): Promise<void> {
  const target = normalize(path)
  try {
    await removeReparseLinks(target)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new ServiceError('fs-failed', `Could not detach linked folders in the worktree: ${message}`)
  }
  const encoded = Buffer.from(RECYCLE_SCRIPT, 'utf16le').toString('base64')
  await new Promise<void>((resolve, reject) => {
    const child = spawn(
      'powershell.exe',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
      {
        windowsHide: true,
        stdio: ['ignore', 'ignore', 'pipe'],
        env: { ...process.env, GTD_WORKTREE_PATH: target }
      }
    )
    let stderr = ''
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8')
    })
    child.once('error', (error) => {
      reject(new ServiceError('fs-failed', `Could not move the worktree folder to the Recycle Bin: ${error.message}`))
    })
    child.once('close', (code) => {
      if (code === 0) {
        resolve()
        return
      }
      const detail = stderr.trim()
      const message =
        detail === 'cancelled'
          ? 'Removing the worktree folder was cancelled'
          : `Could not move the worktree folder to the Recycle Bin${detail.length > 0 ? `: ${detail}` : ''}`
      reject(new ServiceError(detail === 'cancelled' ? 'invalid-request' : 'fs-failed', message))
    })
  })
}

/**
 * Deletes a worktree directory as one unit. On Windows the folder goes to the
 * Recycle Bin through the shell; elsewhere the whole folder is removed recursively.
 */
export async function trashWorktreeDirectory(path: string): Promise<void> {
  if (process.platform === 'win32') {
    await recycleFolderOnWindows(path)
    return
  }
  try {
    await rm(path, { recursive: true, force: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new ServiceError('fs-failed', `Could not remove the worktree folder: ${message}`)
  }
}