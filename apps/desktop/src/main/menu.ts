import { Menu, app, type MenuItemConstructorOptions } from 'electron'
import { parseAccelerator, toElectronAccelerator, type HostCommandId } from '@gitreedesk/shared'

export type ShellLocale = 'en' | 'zh-Hans'

export interface MenuAccelerators {
  commandPalette: string | null
  quickOpen: string | null
}

const MENU_BINDING_DEFAULTS = {
  commandPalette: { command: 'view.commandPalette', keys: 'Mod+Shift+P' },
  quickOpen: { command: 'editor.quickOpen', keys: 'Mod+P' }
} as const

function menuAcceleratorFor(
  overrides: Readonly<Record<string, string | null>>,
  command: string,
  fallbackKeys: string
): string | null {
  const keys = Object.prototype.hasOwnProperty.call(overrides, command)
    ? overrides[command]
    : fallbackKeys
  if (typeof keys !== 'string') return null
  const parsed = parseAccelerator(keys)
  return parsed === null ? null : toElectronAccelerator(parsed, process.platform)
}

/**
 * Electron menu accelerators for the commands that also appear in the menu,
 * resolved from the same defaults and user overrides the renderer uses.
 */
export function resolveMenuAccelerators(
  overrides: Readonly<Record<string, string | null>> = {}
): MenuAccelerators {
  return {
    commandPalette: menuAcceleratorFor(
      overrides,
      MENU_BINDING_DEFAULTS.commandPalette.command,
      MENU_BINDING_DEFAULTS.commandPalette.keys
    ),
    quickOpen: menuAcceleratorFor(
      overrides,
      MENU_BINDING_DEFAULTS.quickOpen.command,
      MENU_BINDING_DEFAULTS.quickOpen.keys
    )
  }
}

export function resolveShellLocale(value: unknown): ShellLocale {
  if (typeof value === 'string' && value.toLowerCase().startsWith('zh')) return 'zh-Hans'
  return 'en'
}

interface MenuLabels {
  file: string
  openFolder: string
  closeFolder: string
  quit: string
  closeWindow: string
  edit: string
  undo: string
  redo: string
  cut: string
  copy: string
  paste: string
  selectAll: string
  view: string
  commandPalette: string
  quickOpen: string
  reload: string
  toggleDevTools: string
  window: string
  minimize: string
  zoom: string
  help: string
  about: string
  checkForUpdates: string
  services: string
  hide: string
  hideOthers: string
  unhide: string
}

const LABELS: Record<ShellLocale, MenuLabels> = {
  en: {
    file: 'File',
    openFolder: 'Open Folder…',
    closeFolder: 'Close Folder',
    quit: 'Exit',
    closeWindow: 'Close Window',
    edit: 'Edit',
    undo: 'Undo',
    redo: 'Redo',
    cut: 'Cut',
    copy: 'Copy',
    paste: 'Paste',
    selectAll: 'Select All',
    view: 'View',
    commandPalette: 'Command Palette',
    quickOpen: 'Go to File…',
    reload: 'Reload',
    toggleDevTools: 'Toggle Developer Tools',
    window: 'Window',
    minimize: 'Minimize',
    zoom: 'Zoom',
    help: 'Help',
    about: 'About GitTreeDesk',
    checkForUpdates: 'Check for Updates…',
    services: 'Services',
    hide: 'Hide GitTreeDesk',
    hideOthers: 'Hide Others',
    unhide: 'Show All'
  },
  'zh-Hans': {
    file: '文件',
    openFolder: '打开文件夹…',
    closeFolder: '关闭文件夹',
    quit: '退出',
    closeWindow: '关闭窗口',
    edit: '编辑',
    undo: '撤销',
    redo: '重做',
    cut: '剪切',
    copy: '复制',
    paste: '粘贴',
    selectAll: '全选',
    view: '视图',
    commandPalette: '命令面板',
    quickOpen: '转到文件…',
    reload: '重新加载',
    toggleDevTools: '切换开发者工具',
    window: '窗口',
    minimize: '最小化',
    zoom: '缩放',
    help: '帮助',
    about: '关于 GitTreeDesk',
    checkForUpdates: '检查更新…',
    services: '服务',
    hide: '隐藏 GitTreeDesk',
    hideOthers: '隐藏其他',
    unhide: '显示全部'
  }
}

/**
 * Builds the application menu. Renderer-owned shortcuts are shown on the two
 * commands that also live in the menu, but on Windows/Linux they are display-only
 * so the renderer keeps handling (and remapping) the key itself; on macOS the
 * accelerator is registered and triggers the same host command.
 */
export function installApplicationMenu(
  locale: ShellLocale,
  sendCommand: (command: HostCommandId) => void,
  accelerators: MenuAccelerators = resolveMenuAccelerators()
): void {
  const labels = LABELS[locale]
  const isMac = process.platform === 'darwin'
  const shortcut = (
    accelerator: string | null
  ): Pick<MenuItemConstructorOptions, 'accelerator' | 'registerAccelerator'> =>
    accelerator === null
      ? {}
      : isMac
        ? { accelerator }
        : { accelerator, registerAccelerator: false }

  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? ([
          {
            label: app.name,
            submenu: [
              { label: labels.about, click: () => sendCommand('app.about') },
              {
                label: labels.checkForUpdates,
                click: () => sendCommand('app.checkForUpdates')
              },
              { type: 'separator' },
              { role: 'services', label: labels.services },
              { type: 'separator' },
              { role: 'hide', label: labels.hide },
              { role: 'hideOthers', label: labels.hideOthers },
              { role: 'unhide', label: labels.unhide },
              { type: 'separator' },
              { role: 'quit', label: labels.quit }
            ]
          }
        ] satisfies MenuItemConstructorOptions[])
      : []),
    {
      label: labels.file,
      submenu: [
        { label: labels.openFolder, click: () => sendCommand('workspace.openFolder') },
        { label: labels.closeFolder, click: () => sendCommand('workspace.closeFolder') },
        { type: 'separator' },
        isMac
          ? { role: 'close', label: labels.closeWindow }
          : { role: 'quit', label: labels.quit }
      ]
    },
    {
      label: labels.edit,
      submenu: [
        { role: 'undo', label: labels.undo },
        { role: 'redo', label: labels.redo },
        { type: 'separator' },
        { role: 'cut', label: labels.cut },
        { role: 'copy', label: labels.copy },
        { role: 'paste', label: labels.paste },
        { role: 'selectAll', label: labels.selectAll }
      ]
    },
    {
      label: labels.view,
      submenu: [
        {
          label: labels.commandPalette,
          ...shortcut(accelerators.commandPalette),
          click: () => sendCommand('view.commandPalette')
        },
        {
          label: labels.quickOpen,
          ...shortcut(accelerators.quickOpen),
          click: () => sendCommand('editor.quickOpen')
        },
        ...(app.isPackaged
          ? []
          : ([
              { type: 'separator' },
              { role: 'reload', label: labels.reload, accelerator: 'F5' },
              { role: 'toggleDevTools', label: labels.toggleDevTools, accelerator: 'F12' }
            ] satisfies MenuItemConstructorOptions[]))
      ]
    },
    {
      label: labels.window,
      submenu: [
        { role: 'minimize', label: labels.minimize },
        ...(isMac ? [{ role: 'zoom', label: labels.zoom } as MenuItemConstructorOptions] : []),
        { role: 'close', label: labels.closeWindow }
      ]
    },
    ...(isMac
      ? []
      : ([
          {
            label: labels.help,
            submenu: [
              { label: labels.checkForUpdates, click: () => sendCommand('app.checkForUpdates') },
              { type: 'separator' },
              { label: labels.about, click: () => sendCommand('app.about') }
            ]
          }
        ] satisfies MenuItemConstructorOptions[]))
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
