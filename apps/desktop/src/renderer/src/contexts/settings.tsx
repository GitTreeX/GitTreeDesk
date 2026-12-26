import { createContext, useCallback, useContext, useEffect, useMemo, useState, type JSX, type ReactNode } from 'react'
import type { AccentValue, DensityValue } from '@gitreedesk/shared'
import { api } from '../api'
import { i18n, normalizeLocale } from '../i18n'
import { normalizeAccent, normalizeDensity, normalizeTheme, type ThemePreference } from '../theme'
import { applyAccentPreference, applyThemePreference, watchSystemTheme } from '../theme-dom'

export interface InitialSettings {
  theme: ThemePreference
  locale: string
  density: DensityValue
  accent: AccentValue
}

interface SettingsContextValue {
  theme: ThemePreference
  locale: string
  density: DensityValue
  accent: AccentValue
  setTheme: (theme: ThemePreference) => Promise<void>
  setLocale: (locale: string) => Promise<void>
}

const SettingsContext = createContext<SettingsContextValue | null>(null)

const THEME_KEY = ['appearance', 'theme']
const LOCALE_KEY = ['locale']
const DENSITY_KEY = ['appearance', 'density']
const ACCENT_KEY = ['appearance', 'accent']

export function SettingsProvider({
  initial,
  children
}: {
  initial: InitialSettings
  children: ReactNode
}): JSX.Element {
  const [theme, setThemeState] = useState<ThemePreference>(initial.theme)
  const [locale, setLocaleState] = useState<string>(initial.locale)
  const [density, setDensityState] = useState<DensityValue>(initial.density)
  const [accent, setAccentState] = useState<AccentValue>(initial.accent)

  // The `initial` prop is captured once at bootstrap. During dev hot reloads React can remount
// this provider with that stale prop, which would roll the UI back to the startup theme
// (often "system" / light) even though the user has since saved another theme. Re-read the
// persisted effective values on every mount so a remount restores the current settings.
  useEffect(() => {
    let live = true
    void Promise.all([
      api.invoke('settings:getEffective', { keyPath: THEME_KEY }),
      api.invoke('settings:getEffective', { keyPath: LOCALE_KEY }),
      api.invoke('settings:getEffective', { keyPath: DENSITY_KEY }),
      api.invoke('settings:getEffective', { keyPath: ACCENT_KEY })
    ]).then(
      ([themeValue, localeValue, densityValue, accentValue]) => {
        if (!live) return
        setThemeState(normalizeTheme(themeValue.value))
        setLocaleState(normalizeLocale(localeValue.value))
        setDensityState(normalizeDensity(densityValue.value))
        setAccentState(normalizeAccent(accentValue.value))
      },
      () => undefined
    )
    return () => {
      live = false
    }
  }, [])

  useEffect(() => {
    applyThemePreference(theme)
    return watchSystemTheme(theme, () => applyThemePreference(theme))
  }, [theme])

  useEffect(() => {
    applyAccentPreference(accent)
  }, [accent])

  useEffect(() => {
    void i18n.changeLanguage(locale)
    document.documentElement.lang = locale
  }, [locale])

  // External edits (settings.json on disk) re-resolve the effective values.
  useEffect(() => {
    return api.on('settings:changed', (change) => {
      const key = change.keyPath.join('.')
      if (key === THEME_KEY.join('.')) {
        void api.invoke('settings:getEffective', { keyPath: THEME_KEY }).then(
          ({ value }) => setThemeState(normalizeTheme(value)),
          () => undefined
        )
      } else if (key === LOCALE_KEY.join('.')) {
        void api.invoke('settings:getEffective', { keyPath: LOCALE_KEY }).then(
          ({ value }) => setLocaleState(normalizeLocale(value)),
          () => undefined
        )
      } else if (key === DENSITY_KEY.join('.')) {
        void api.invoke('settings:getEffective', { keyPath: DENSITY_KEY }).then(
          ({ value }) => setDensityState(normalizeDensity(value)),
          () => undefined
        )
      } else if (key === ACCENT_KEY.join('.')) {
        void api.invoke('settings:getEffective', { keyPath: ACCENT_KEY }).then(
          ({ value }) => setAccentState(normalizeAccent(value)),
          () => undefined
        )
      }
    })
  }, [])

  const setTheme = useCallback(async (next: ThemePreference) => {
    setThemeState(next)
    await api.invoke('settings:set', { scope: 'user', keyPath: THEME_KEY, value: next })
  }, [])

  const setLocale = useCallback(async (next: string) => {
    setLocaleState(next)
    await api.invoke('settings:set', { scope: 'user', keyPath: LOCALE_KEY, value: next })
  }, [])

  const value = useMemo(
    () => ({ theme, locale, density, accent, setTheme, setLocale }),
    [theme, locale, density, accent, setTheme, setLocale]
  )

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
}

export function useSettings(): SettingsContextValue {
  const value = useContext(SettingsContext)
  if (value === null) throw new Error('useSettings requires a SettingsProvider')
  return value
}
