import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { useIsMobile } from '../../app/viewport.js'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import { useSettings } from '../../services/settings.js'
import {
  getDueFlashcards,
  getFlashcardsServerSnapshot,
  getFlashcardsSnapshot,
  subscribeFlashcards,
} from '../../services/flashcards/index.js'
import { CompanionChatInput } from '../chatInput/CompanionChatInput.js'
import { IconCardsOutline16, IconPhoneFill16, IconPlayMediaOutline16 } from '../base/icons.js'
import { openFeatureCenter } from '../features/featureCenterState.js'
import { startVoiceCall } from '../voiceCall/VoiceCallButton.js'
import { ModelSelector } from '../chatInput/ModelSelector.js'
import { SkillButton } from '../chatInput/SkillButton.js'
import { McpButton } from '../chatInput/McpButton.js'
import { MobileHeader } from './MobileHeader.js'
import { AutoReadToggle } from './AutoReadToggle.js'
import { SessionWorkspaceButton } from './SessionWorkspaceButton.js'
import styles from './Welcome.module.css'

type DayPeriod = 'dawn' | 'morning' | 'afternoon' | 'dusk' | 'evening' | 'night'

const DAY_PERIOD_KEY: Record<DayPeriod, TranslationKey> = {
  dawn: 'welcomeTimeDawn',
  morning: 'welcomeTimeMorning',
  afternoon: 'welcomeTimeAfternoon',
  dusk: 'welcomeTimeDusk',
  evening: 'welcomeTimeEvening',
  night: 'welcomeTimeNight',
}

const GREETING_KEY: Record<DayPeriod, TranslationKey> = {
  dawn: 'welcomeGreetingDawn',
  morning: 'welcomeGreetingMorning',
  afternoon: 'welcomeGreetingAfternoon',
  dusk: 'welcomeGreetingDusk',
  evening: 'welcomeGreetingEvening',
  night: 'welcomeGreetingNight',
}

const dayPeriodOf = (hour: number): DayPeriod => {
  if (hour >= 5 && hour < 8) {
    return 'dawn'
  }
  if (hour >= 8 && hour < 11) {
    return 'morning'
  }
  if (hour >= 11 && hour < 17) {
    return 'afternoon'
  }
  if (hour >= 17 && hour < 19) {
    return 'dusk'
  }
  if (hour >= 19 && hour < 23) {
    return 'evening'
  }
  return 'night'
}

const useCurrentTime = () => {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000)
    return () => window.clearInterval(timer)
  }, [])
  return now
}

/** 新对话首页：简洁问候、输入框和三个常用场景入口。 */
export const Welcome = () => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const locale = useSettings((state) => state.locale)
  const now = useCurrentTime()
  const flashcards = useSyncExternalStore(
    subscribeFlashcards,
    getFlashcardsSnapshot,
    getFlashcardsServerSnapshot
  )
  const dueCount = useMemo(
    () => getDueFlashcards(flashcards.cards, now).length,
    [flashcards.cards, now]
  )
  const period = dayPeriodOf(now.getHours())
  const dateLine = useMemo(() => {
    const format = (options: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat(locale, options).format(now)
    const date = format({ month: locale === 'zh-CN' ? 'long' : 'short', day: 'numeric' })
    const weekday = format({ weekday: 'short' })
    return `${date} · ${weekday} · ${t(DAY_PERIOD_KEY[period])}`
  }, [locale, now, period, t])

  return (
    <div className={styles.container}>
      {isMobile ? <MobileHeader sessionId={null} /> : null}
      {!isMobile ? (
        <div className={styles.topbar}>
          <span className={styles.topbarTitle}>{t('untitledChat')}</span>
          <div className={styles.modelTopbar}>
            <ModelSelector compact />
          </div>
          <div className={styles.topbarActions}>
            <AutoReadToggle />
            <SessionWorkspaceButton sessionId={null} />
            <SkillButton sessionId={null} />
            <McpButton />
          </div>
        </div>
      ) : null}
      <div className={styles.welcome} data-period={period}>
        <div className={styles.hero}>
          <div className={styles.eyebrow}>{dateLine}</div>
          <div className={styles.greeting}>{t(GREETING_KEY[period])}</div>
        </div>
        <div className={styles.composer}>
          <CompanionChatInput sessionId={null} />
        </div>
        <div className={styles.scenes} aria-label={t('welcomeQuickEntries')}>
          <button
            type="button"
            className={styles.sceneCard}
            onClick={() => {
              startVoiceCall()
            }}
          >
            <span className={styles.sceneIcon}>
              <IconPhoneFill16 />
            </span>
            <span className={styles.sceneText}>
              <strong>{t('welcomeSceneVoiceCall')}</strong>
              <small>{t('welcomeSceneVoiceHint')}</small>
            </span>
          </button>
          <button
            type="button"
            className={styles.sceneCard}
            data-due={dueCount > 0 ? 'true' : undefined}
            onClick={() => openFeatureCenter('flashcards')}
          >
            <span className={styles.sceneIcon}>
              <IconCardsOutline16 />
            </span>
            <span className={styles.sceneText}>
              <strong>{t('welcomeSceneFlashcards')}</strong>
              <small>
                {dueCount > 0
                  ? t('welcomeDueCards', { count: dueCount })
                  : t('welcomeDueCardsEmpty')}
              </small>
            </span>
          </button>
          <button
            type="button"
            className={styles.sceneCard}
            onClick={() => openFeatureCenter('meeting')}
          >
            <span className={styles.sceneIcon}>
              <IconPlayMediaOutline16 />
            </span>
            <span className={styles.sceneText}>
              <strong>{t('welcomeSceneMeeting')}</strong>
              <small>{t('welcomeSceneMeetingHint')}</small>
            </span>
          </button>
        </div>
        <div className={styles.caveat}>{t('contentCaveat')}</div>
      </div>
    </div>
  )
}
