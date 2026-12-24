import { useEffect, useState, type ReactNode } from 'react'
import { useTranslate } from '../../i18n/index.js'
import type { TranslationKey } from '../../i18n/index.js'
import { FlashcardsPanel } from '../flashcards/FlashcardsPanel.js'
import { MeetingPanel } from '../meeting/MeetingPanel.js'
import { OcrPanel } from '../ocr/OcrPanel.js'
import { PlannerPanel } from '../planner/PlannerModule.js'
import { RssMorningBrief } from '../rss/RssMorningBrief.js'
import { VoiceNotesPanel } from '../voiceNotes/VoiceNotesPanel.js'
import {
  IconCalendarOutline16,
  IconCardsOutline16,
  IconMicOutline16,
  IconPlayMediaOutline16,
  IconRssOutline16,
  IconScanOutline16,
  IconSparkles16,
} from '../base/icons.js'
import { PageShell } from '../navigation/PageShell.js'
import {
  closeFeatureCenter,
  useFeatureCenter,
  type FeatureId,
} from './featureCenterState.js'
import styles from './FeatureCenter.module.css'

const features: {
  id: FeatureId
  titleKey: TranslationKey
  descriptionKey: TranslationKey
  metaKey: TranslationKey
  icon: ReactNode
}[] = [
  {
    id: 'planner',
    titleKey: 'featurePlannerTitle',
    descriptionKey: 'featurePlannerDescription',
    metaKey: 'featurePlannerMeta',
    icon: <IconCalendarOutline16 />,
  },
  {
    id: 'flashcards',
    titleKey: 'featureFlashcardsTitle',
    descriptionKey: 'featureFlashcardsDescription',
    metaKey: 'featureFlashcardsMeta',
    icon: <IconCardsOutline16 />,
  },
  {
    id: 'voice',
    titleKey: 'featureVoiceNotesTitle',
    descriptionKey: 'featureVoiceNotesDescription',
    metaKey: 'featureVoiceNotesMeta',
    icon: <IconMicOutline16 />,
  },
  {
    id: 'meeting',
    titleKey: 'featureMeetingTitle',
    descriptionKey: 'featureMeetingDescription',
    metaKey: 'featureMeetingMeta',
    icon: <IconPlayMediaOutline16 />,
  },
  {
    id: 'ocr',
    titleKey: 'featureOcrTitle',
    descriptionKey: 'featureOcrDescription',
    metaKey: 'featureOcrMeta',
    icon: <IconScanOutline16 />,
  },
  {
    id: 'rss',
    titleKey: 'featureRssTitle',
    descriptionKey: 'featureRssDescription',
    metaKey: 'featureRssMeta',
    icon: <IconRssOutline16 />,
  },
]

export const FeatureCenter = () => {
  const t = useTranslate()
  const initial = useFeatureCenter((state) => state.initial)
  const [selected, setSelected] = useState<FeatureId | null>(initial)
  const selectedFeature = features.find((feature) => feature.id === selected)
  const backToList = () => setSelected(null)

  useEffect(() => {
    setSelected(initial)
  }, [initial])

  return (
    <PageShell
      title={selectedFeature ? t(selectedFeature.titleKey) : t('featureCenter')}
      description={
        selectedFeature ? t(selectedFeature.descriptionKey) : t('featureCenterDescription')
      }
      onBack={selectedFeature ? backToList : closeFeatureCenter}
      backLabel={selectedFeature ? t('backToFeatureList') : t('backToChat')}
      contentClassName={styles.pageBody}
    >
      {selectedFeature ? (
        <div className={styles.module}>
          <div className={styles.moduleContent}>
            {selected === 'planner' ? <PlannerPanel /> : null}
            {selected === 'flashcards' ? <FlashcardsPanel /> : null}
            {selected === 'voice' ? <VoiceNotesPanel /> : null}
            {selected === 'meeting' ? <MeetingPanel /> : null}
            {selected === 'ocr' ? <OcrPanel /> : null}
            {selected === 'rss' ? <RssMorningBrief /> : null}
          </div>
        </div>
      ) : (
        <div className={styles.grid}>
          <div className={styles.intro}>
            <IconSparkles16 />
            <div>
              <strong>{t('featureIntroTitle')}</strong>
              <p>{t('featureIntroText')}</p>
            </div>
          </div>
          {features.map((feature) => (
            <button
              type="button"
              className={styles.card}
              key={feature.id}
              onClick={() => setSelected(feature.id)}
            >
              <span className={styles.icon}>{feature.icon}</span>
              <strong>{t(feature.titleKey)}</strong>
              <p>{t(feature.descriptionKey)}</p>
              <small>{t(feature.metaKey)}</small>
            </button>
          ))}
        </div>
      )}
    </PageShell>
  )
}
