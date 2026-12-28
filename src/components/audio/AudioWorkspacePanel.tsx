import { useState } from 'react'
import { MeetingPanel } from '../meeting/MeetingPanel.js'
import { VoiceNotesPanel } from '../voiceNotes/VoiceNotesPanel.js'
import styles from './AudioWorkspacePanel.module.css'

type AudioTab = 'quick' | 'meeting'

/** 统一录音入口：快速速记（离线落盘/转提醒）与讲座/会议纪要（流式纠错/知识库）双 Tab。 */
export const AudioWorkspacePanel = () => {
  const [tab, setTab] = useState<AudioTab>('quick')
  return (
    <div className={styles.wrapper}>
      <div className={styles.tabs} role="tablist" aria-label="录音与转写">
        <button
          type="button"
          id="audio-tab-quick"
          role="tab"
          aria-selected={tab === 'quick'}
          aria-controls="audio-tabpanel"
          className={styles.tab}
          onClick={() => setTab('quick')}
        >
          快速速记
        </button>
        <button
          type="button"
          id="audio-tab-meeting"
          role="tab"
          aria-selected={tab === 'meeting'}
          aria-controls="audio-tabpanel"
          className={styles.tab}
          onClick={() => setTab('meeting')}
        >
          讲座 / 会议纪要
        </button>
      </div>
      <div
        id="audio-tabpanel"
        role="tabpanel"
        aria-labelledby={tab === 'quick' ? 'audio-tab-quick' : 'audio-tab-meeting'}
        className={styles.body}
      >
        {tab === 'quick' ? <VoiceNotesPanel /> : <MeetingPanel />}
      </div>
    </div>
  )
}
