import { readFileSync } from 'node:fs'

// The version lives only in the repo root package.json and is injected into app
// metadata at packaging time (installers, artifact names, "About this app").
const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))

// pnpm installs every platform's prebuilt native binaries and the packages ship
// their C++ sources too; only the host's prebuild and runtime files are needed.
// Targets follow the host architecture (Windows is pinned to x64 below).
const host = `${process.platform}-${process.arch}`
const sqlitePrebuilds = ['darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64', 'linuxmusl-arm64', 'linuxmusl-x64', 'win32-arm64', 'win32-x64']
const nodePtyPrebuilds = ['darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64', 'win32-arm64', 'win32-x64']
const keptSqlitePrebuilds = new Set(
  process.platform === 'linux' ? [`linux-${process.arch}`, `linuxmusl-${process.arch}`] : [host]
)
const nativeExcludes = [
  '!**/node_modules/better-sqlite3/{deps,src}/**',
  '!**/node_modules/node-pty/{deps,src,third_party}/**',
  '!**/node_modules/node-pty/build/**/obj.target/**',
  // Linux compiles node-pty into build/Release; the prebuilt platforms keep theirs under prebuilds.
  ...(process.platform === 'linux' ? [] : ['!**/node_modules/node-pty/build/**']),
  ...sqlitePrebuilds
    .filter((name) => !keptSqlitePrebuilds.has(name))
    .map((name) => `!**/node_modules/better-sqlite3/prebuilds/${name}.node`),
  ...nodePtyPrebuilds
    .filter((name) => name !== host)
    .map((name) => `!**/node_modules/node-pty/prebuilds/${name}/**`)
]

export default {
  appId: 'com.gitreedesk.app',
  productName: 'GitTreeDesk',
  directories: {
    buildResources: 'build',
    output: '../../release',
  },
  // electron-updater resolves releases through the packaged app-update.yml;
  // electron-builder writes latest.yml / latest-linux.yml next to the installers
  // and release.yml uploads them as release assets.
  publish: {
    provider: 'github',
    owner: 'GitTreeX',
    repo: 'GitTreeDesk',
  },
  files: ['out/**', 'package.json', '!**/*.map', ...nativeExcludes],
  extraMetadata: { version },
  // Native modules are N-API, so they load under Electron without a rebuild.
  // better-sqlite3 and node-pty ship prebuilds for macOS/Windows; on Linux
  // node-pty has none and its install script compiles build/Release/pty.node.
  npmRebuild: false,
  asarUnpack: [
    'node_modules/better-sqlite3/**',
    'node_modules/node-pty/**',
    'node_modules/@parcel/watcher/**',
    'node_modules/@parcel/watcher-*/**',
  ],
  win: {
    icon: 'build/icon.ico',
    target: [
      { target: 'nsis', arch: ['x64'] },
      { target: 'zip', arch: ['x64'] },
    ],
  },
  nsis: {
    oneClick: false,
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true,
    artifactName: '${productName}-${version}-setup.${ext}',
  },
  // v1 ships unsigned (notarization is deferred), so never look for a signing
  // identity: CI runners and contributors without certificates still produce
  // complete artifacts. Which architectures are built follows the host.
  // The two macOS architectures are built on separate hosts, so the arch has to be
  // in the file name or the release would receive two identical names.
  mac: {
    icon: 'build/icon.icns',
    category: 'public.app-category.developer-tools',
    artifactName: '${productName}-${version}-${arch}.${ext}',
    target: ['dmg', 'zip'],
    identity: null,
  },
  linux: {
    icon: 'build/icon.png',
    category: 'Development',
    // electron-builder falls back to the package name for the binary, and a scoped
    // name (`@gitreedesk/desktop`) cannot appear in a Linux file path.
    executableName: 'GitTreeDesk',
    // Window/desktop-association: `desktopName` lives in package.json (Electron
    // reads it as app_id / WM_CLASS); this flag makes the installed .desktop file
    // use the same name so DEs link running windows to the entry.
    syncDesktopName: true,
    target: ['AppImage', 'deb'],
  },
  // The default deb artifact name is `${name}_${version}_${arch}.${ext}`, where
  // `${name}` is the scoped package name (`@gitreedesk/desktop`). That expands to
  // a path under a `@gitreedesk/` parent directory, but fpm will not create the
  // parent and aborts. Pin a flat name under `release/`.
  deb: {
    artifactName: '${productName}_${version}_${arch}.${ext}',
  },
}
