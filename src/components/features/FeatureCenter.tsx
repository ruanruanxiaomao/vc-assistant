import { useState, type ReactNode } from 'react'
import { FlashcardsPanel } from '../flashcards/FlashcardsPanel.js'
import { MeetingPanel } from '../meeting/MeetingPanel.js'
import { OcrPanel } from '../ocr/OcrPanel.js'
import { PlannerPanel } from '../planner/PlannerModule.js'
import { RssMorningBrief } from '../rss/RssMorningBrief.js'
import { VoiceNotesPanel } from '../voiceNotes/VoiceNotesPanel.js'
import {
  IconBrowseOutline16,
  IconDataOutline16,
  IconMicOutline16,
  IconSearchOutline16,
  IconPlayMediaOutline16,
  IconSparkles16,
  IconThinkOutline16,
} from '../base/icons.js'
import { PageShell } from '../navigation/PageShell.js'
import { closeFeatureCenter } from './featureCenterState.js'
import styles from './FeatureCenter.module.css'

type FeatureId = 'planner' | 'flashcards' | 'voice' | 'meeting' | 'ocr' | 'rss'

const features: {
  id: FeatureId
  title: string
  description: string
  meta: string
  icon: ReactNode
}[] = [
  {
    id: 'planner',
    title: '考研计划与复盘',
    description: '本地生成 7 天计划、打卡和每周复盘，日期与时长自动校验。',
    meta: '本地排期 · 0 token',
    icon: <IconThinkOutline16 />,
  },
  {
    id: 'flashcards',
    title: 'FSRS 闪卡',
    description: '生成卡片后按遗忘曲线复习，日常 Again/Hard/Good/Easy 完全本地。',
    meta: '间隔重复 · 复习 0 token',
    icon: <IconDataOutline16 />,
  },
  {
    id: 'voice',
    title: '本地语音速记',
    description: '复用离线 SenseVoice，说完即存；转为提醒前必须确认。',
    meta: '本机转写 · 不上传音频',
    icon: <IconMicOutline16 />,
  },
  {
    id: 'meeting',
    title: '会议纪要',
    description: '实时转写讲座内容，自动断句、上下文纠错与翻译，滚动生成纪要并导出。',
    meta: '准实时 · 复用现有语音与模型配置',
    icon: <IconPlayMediaOutline16 />,
  },
  {
    id: 'ocr',
    title: '本地 OCR 归档',
    description: '识别中英文图片文字，编辑后保存为可搜索 Markdown 笔记。',
    meta: 'Tesseract · 0 token',
    icon: <IconBrowseOutline16 />,
  },
  {
    id: 'rss',
    title: 'RSS 早报',
    description: '无账号订阅少量信息源，本地缓存并生成 Markdown 早报。',
    meta: 'AI 摘要默认关闭',
    icon: <IconSearchOutline16 />,
  },
]

export const FeatureCenter = () => {
  const [selected, setSelected] = useState<FeatureId | null>(null)
  const selectedFeature = features.find((feature) => feature.id === selected)
  const backToList = () => setSelected(null)

  return (
    <PageShell
      title={selectedFeature?.title ?? '功能中心'}
      description={
        selectedFeature?.description ?? '把 AI、本地工具和知识库放在一起，按需选择效率功能。'
      }
      onBack={closeFeatureCenter}
      contentClassName={styles.pageBody}
    >
      {selectedFeature ? (
        <div className={styles.module}>
          <button type="button" className={styles.back} onClick={backToList}>
            返回功能列表
          </button>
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
              <strong>把 AI、本地工具和知识库放在一起</strong>
              <p>这些功能默认优先本地处理，只有你主动要求时才调用模型。</p>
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
              <strong>{feature.title}</strong>
              <p>{feature.description}</p>
              <small>{feature.meta}</small>
            </button>
          ))}
        </div>
      )}
    </PageShell>
  )
}
