import { useEffect, useState } from 'react'
import clsx from 'clsx'
import { IconClawd64, IconMicFill16, IconMicOff16, IconPhoneFill16 } from '../base/icons.js'
import { useVoiceCallSession, type VoiceCallStatus } from './useVoiceCallSession.js'
import { VoiceOrb } from './VoiceOrb.js'
import styles from './VoiceCallScreen.module.css'

const statusContent: Record<VoiceCallStatus, { label: string; user: string; assistant: string }> = {
  listening: {
    label: '聆听中',
    user: '正在聆听你的声音…',
    assistant: '我在听，请继续说；停顿 0.9 秒后自动发送。',
  },
  transcribing: {
    label: '识别中',
    user: '正在识别你的语音…',
    assistant: '正在把声音转成文字…',
  },
  thinking: {
    label: '思考中',
    user: '正在整理你的问题…',
    assistant: '正在思考你的问题…',
  },
  speaking: {
    label: '朗读中',
    user: '你可以随时打断并继续提问',
    assistant: '正在为你朗读…',
  },
  error: {
    label: '出现异常',
    user: '语音输入暂时不可用',
    assistant: '点击“打断”恢复聆听；若麦克风受限，请检查权限。',
  },
}

const SendIcon = () => (
  <svg
    width={20}
    height={20}
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    <path
      d="M22 2L11 13"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M22 2L15 22L11 13L2 9L22 2Z"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
)

const HandIcon = () => (
  <svg
    width={20}
    height={20}
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    <path
      d="M18 11V6a2 2 0 0 0-4 0v4M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8M6 10a2 2 0 0 0-4 0v6c0 5.5 4.5 10 10 10h2c5.5 0 10-4.5 10-10v-3a2 2 0 0 0-4 0v2"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
)

const formatTime = (seconds: number) =>
  `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`

export const VoiceCallScreen = () => {
  const call = useVoiceCallSession()
  const [seconds, setSeconds] = useState(0)

  useEffect(() => {
    const timer = setInterval(() => setSeconds((value) => value + 1), 1000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    type WakeLockSentinel = { release: () => Promise<void> }
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinel> }
    }
    let sentinel: WakeLockSentinel | null = null
    const acquire = () => {
      if (document.visibilityState !== 'visible') {
        return
      }
      void nav.wakeLock
        ?.request('screen')
        .then((lock) => {
          sentinel = lock
        })
        .catch(() => {})
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        acquire()
      }
    }
    acquire()
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange)
      void sentinel?.release().catch(() => {})
    }
  }, [])

  const content = statusContent[call.status]
  const statusLabel = call.muted ? '已静音' : content.label
  const statusState = call.muted ? 'muted' : call.status
  const userPlaceholder = call.muted
    ? '麦克风已静音，取消静音后继续'
    : call.status === 'listening' && !call.micReady
      ? '正在开启麦克风…'
      : content.user
  const canSendNow = call.status === 'listening' && call.micReady && !call.muted
  const time = formatTime(seconds)

  return (
    <div
      className={styles.screen}
      data-state={statusState}
      role="dialog"
      aria-modal="true"
      aria-label="语音通话"
    >
      <div className={styles.topbar}>
        <div className={styles.statusPill} aria-label={`通话状态：${statusLabel}，时长 ${time}`}>
          <span className={styles.statusDot} data-state={statusState} aria-hidden="true" />
          <span className={styles.statusLabel}>{statusLabel}</span>
          <span className={styles.separator} aria-hidden="true">
            ·
          </span>
          <span className={styles.timer}>{time}</span>
        </div>

        <div className={styles.brandBadge}>
          <span className={styles.brandIcon}>
            <IconClawd64 />
          </span>
          <span>VC 实时语音</span>
        </div>
      </div>

      <div className={styles.center}>
        <div className={styles.orbStage}>
          <VoiceOrb state={call.status} level={call.level} muted={call.muted} />
        </div>

        <div className={styles.subtitles} aria-live="polite" aria-atomic="true">
          {call.previousAssistantText.trim() ? (
            <p className={clsx(styles.subtitle, styles.ghostSubtitle)} aria-hidden="true">
              {call.previousAssistantText}
            </p>
          ) : null}
          <p
            className={clsx(
              styles.subtitle,
              styles.userSubtitle,
              !call.userText && styles.placeholder
            )}
          >
            {call.userText || userPlaceholder}
          </p>
          <p
            className={clsx(
              styles.subtitle,
              styles.assistantSubtitle,
              !call.assistantText && styles.placeholder
            )}
          >
            {call.assistantText || content.assistant}
          </p>
          {call.error ? (
            <p className={styles.error} role="alert">
              {call.error}
            </p>
          ) : null}
        </div>
      </div>

      <div className={styles.controls}>
        <button
          type="button"
          className={clsx(styles.controlButton, call.muted && styles.mutedButton)}
          onClick={call.toggleMute}
          aria-label={call.muted ? '取消静音' : '静音'}
          aria-pressed={call.muted}
          title={call.muted ? '取消静音' : '静音'}
        >
          {call.muted ? <IconMicOff16 /> : <IconMicFill16 />}
        </button>
        <button
          type="button"
          className={clsx(styles.controlButton, styles.sendButton)}
          disabled={!canSendNow}
          onClick={() => void call.finishListening()}
          aria-label="立即发送当前语音"
          title="结束当前录音并立即发送"
        >
          <SendIcon />
        </button>
        <button
          type="button"
          className={clsx(styles.controlButton, styles.interruptButton)}
          onClick={call.interrupt}
          aria-label="打断 AI 并恢复聆听"
          title="打断 AI 并恢复聆听"
        >
          <HandIcon />
        </button>
        <button
          type="button"
          className={clsx(styles.controlButton, styles.hangupButton)}
          onClick={call.endCall}
          aria-label="结束通话"
          title="结束通话"
        >
          <IconPhoneFill16 />
        </button>
      </div>
    </div>
  )
}
