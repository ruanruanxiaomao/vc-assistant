import clsx from 'clsx'
import { IconDarkOutline16, IconLightOutline16 } from '../base/icons.js'
import { setThemePreference, useSettings, type ThemePreference } from '../../services/settings.js'
import styles from './ThemeSwitcher.module.css'

const themes: { value: ThemePreference; label: string; icon: React.ReactNode }[] = [
  { value: 'light', label: '日间', icon: <IconLightOutline16 /> },
  { value: 'dark', label: '深色', icon: <IconDarkOutline16 /> },
]

export const ThemeSwitcher = () => {
  const preference = useSettings((state) => state.themePreference)
  return (
    <div className={styles.switcher} role="radiogroup" aria-label="主题">
      {themes.map((theme) => (
        <button
          key={theme.value}
          type="button"
          role="radio"
          aria-checked={preference === theme.value}
          aria-label={theme.label}
          title={theme.label}
          className={clsx(styles.option, preference === theme.value && styles.active)}
          onClick={() => setThemePreference(theme.value)}
        >
          {theme.icon}
          <span>{theme.label}</span>
        </button>
      ))}
    </div>
  )
}
