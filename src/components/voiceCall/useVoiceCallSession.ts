import { useCallback, useEffect, useRef, useState } from 'react'
import { getReplyText } from '../../services/chat/reply.js'
import { sendTextMessage, stopReply, useChatStore } from '../../services/chat/store.js'
import { transcribeAudio } from '../../services/speech/providers.js'
import { startRecording, type Recording } from '../../services/speech/recorder.js'
import { stripAssistantEcho } from '../../services/speech/echo.js'
import { stopReadAloud, toggleReadAloud, useReadAloud } from '../../services/speech/readAloud.js'
import { closeVoiceCall } from './voiceCallState.js'

export type VoiceCallStatus = 'listening' | 'transcribing' | 'thinking' | 'speaking' | 'error'

/** 语音通话控制器：录音 → ASR → 文本模型 → TTS → 自动开始下一轮。 */
export const useVoiceCallSession = () => {
  const [status, setStatus] = useState<VoiceCallStatus>('listening')
  const [userText, setUserText] = useState('')
  const [assistantText, setAssistantText] = useState('')
  const [previousAssistantText, setPreviousAssistantText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [micReady, setMicReady] = useState(false)
  const [muted, setMuted] = useState(false)
  const [level, setLevel] = useState(0)
  const mutedRef = useRef(false)
  const meterRef = useRef<number | null>(null)
  const assistantTextRef = useRef('')
  assistantTextRef.current = assistantText

  const operationRef = useRef(0)
  const mountedRef = useRef(false)
  const listeningLockRef = useRef(false)
  const recordingRef = useRef<Recording | null>(null)
  const asrControllerRef = useRef<AbortController | null>(null)
  const finishRef = useRef<() => Promise<void>>(async () => {})
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const submissionRef = useRef<{ sessionId: string; replyId: string } | null>(null)
  const spokenReplyIdsRef = useRef(new Set<string>())

  const clearRestart = useCallback(() => {
    if (restartTimerRef.current !== null) {
      clearTimeout(restartTimerRef.current)
      restartTimerRef.current = null
    }
  }, [])

  const stopMeter = useCallback(() => {
    if (meterRef.current !== null) {
      cancelAnimationFrame(meterRef.current)
      meterRef.current = null
    }
    setLevel(0)
  }, [])

  const startMeter = useCallback(
    (recording: Recording) => {
      stopMeter()
      const data = new Uint8Array(recording.analyser.fftSize)
      const tick = () => {
        recording.analyser.getByteTimeDomainData(data)
        let sum = 0
        for (let i = 0; i < data.length; i++) {
          const value = (data[i] - 128) / 128
          sum += value * value
        }
        const rms = Math.sqrt(sum / data.length)
        setLevel((current) => current * 0.72 + Math.min(1, rms * 5.5) * 0.28)
        meterRef.current = requestAnimationFrame(tick)
      }
      tick()
    },
    [stopMeter]
  )

  const startListening = useCallback(async () => {
    if (!mountedRef.current || listeningLockRef.current || mutedRef.current) {
      return
    }
    listeningLockRef.current = true
    setMicReady(false)
    const operation = ++operationRef.current
    setError(null)
    setStatus('listening')
    try {
      const recording = await startRecording(() => void finishRef.current(), {
        autoStopAfterSilenceMs: 900,
        onAutoStop: () => void finishRef.current(),
      })
      if (operation !== operationRef.current || !mountedRef.current) {
        recording.cancel()
        return
      }
      recordingRef.current = recording
      setMicReady(true)
      startMeter(recording)
    } catch (cause) {
      if (operation === operationRef.current && mountedRef.current) {
        setStatus('error')
        setError(
          cause instanceof DOMException &&
            (cause.name === 'NotAllowedError' || cause.name === 'SecurityError')
            ? '麦克风权限被拒绝，请在系统设置中允许录音后重试。'
            : cause instanceof Error
              ? cause.message
              : String(cause)
        )
      }
    } finally {
      listeningLockRef.current = false
    }
  }, [startMeter])

  const queueListening = useCallback(
    (delay = 180) => {
      clearRestart()
      restartTimerRef.current = setTimeout(() => {
        restartTimerRef.current = null
        void startListening()
      }, delay)
    },
    [clearRestart, startListening]
  )

  const finishListening = useCallback(async () => {
    const recording = recordingRef.current
    if (!recording) {
      return
    }
    recordingRef.current = null
    stopMeter()
    setMicReady(false)
    const operation = operationRef.current
    let audio: Blob | null
    try {
      audio = await recording.stop()
    } finally {
      recording.cancel()
    }
    if (operation !== operationRef.current || !mountedRef.current || !audio) {
      return
    }

    const controller = new AbortController()
    asrControllerRef.current = controller
    setStatus('transcribing')
    try {
      const text = (await transcribeAudio(audio, controller.signal)).trim()
      if (controller.signal.aborted || operation !== operationRef.current || !mountedRef.current) {
        return
      }
      if (!text) {
        setStatus('listening')
        queueListening()
        return
      }
      const cleaned = stripAssistantEcho(text, assistantTextRef.current)
      if (!cleaned || cleaned.length < 4) {
        setStatus('listening')
        queueListening(320)
        return
      }
      // 提交新一轮时把上一段回答收为字幕残影，画面只保留一条清晰的主字幕。
      setPreviousAssistantText(assistantTextRef.current)
      setAssistantText('')
      assistantTextRef.current = ''
      setUserText(cleaned)
      const submission = sendTextMessage(useChatStore.getState().activeId, cleaned, {
        voice: true,
      })
      if (!submission) {
        throw new Error('无法提交语音内容，请检查模型 API 配置。')
      }
      submissionRef.current = { sessionId: submission.sessionId, replyId: submission.replyId }
      setStatus('thinking')
    } catch (cause) {
      if (operation === operationRef.current && mountedRef.current && !controller.signal.aborted) {
        setStatus('error')
        setError(cause instanceof Error ? cause.message : String(cause))
      }
    } finally {
      if (asrControllerRef.current === controller) {
        asrControllerRef.current = null
      }
    }
  }, [queueListening, stopMeter])

  finishRef.current = finishListening

  const interrupt = useCallback(() => {
    operationRef.current += 1
    clearRestart()
    stopMeter()
    recordingRef.current?.cancel()
    recordingRef.current = null
    asrControllerRef.current?.abort()
    asrControllerRef.current = null
    const submission = submissionRef.current
    submissionRef.current = null
    stopReadAloud()
    if (submission) {
      stopReply(submission.sessionId)
    }
    setStatus('listening')
    queueListening(120)
  }, [clearRestart, queueListening, stopMeter])

  const toggleMute = useCallback(() => {
    const next = !mutedRef.current
    mutedRef.current = next
    setMuted(next)
    if (next) {
      operationRef.current += 1
      stopMeter()
      recordingRef.current?.cancel()
      recordingRef.current = null
      setMicReady(false)
    } else {
      setStatus('listening')
      queueListening(80)
    }
  }, [queueListening, stopMeter])

  const endCall = useCallback(() => {
    operationRef.current += 1
    clearRestart()
    stopMeter()
    recordingRef.current?.cancel()
    recordingRef.current = null
    asrControllerRef.current?.abort()
    asrControllerRef.current = null
    const submission = submissionRef.current
    submissionRef.current = null
    stopReadAloud()
    if (submission) {
      stopReply(submission.sessionId)
    }
    closeVoiceCall()
  }, [clearRestart, stopMeter])

  useEffect(() => {
    mountedRef.current = true
    const timer = setTimeout(() => void startListening(), 80)
    return () => {
      mountedRef.current = false
      operationRef.current += 1
      clearTimeout(timer)
      clearRestart()
      stopMeter()
      recordingRef.current?.cancel()
      recordingRef.current = null
      asrControllerRef.current?.abort()
      asrControllerRef.current = null
      const submission = submissionRef.current
      submissionRef.current = null
      stopReadAloud()
      if (submission) {
        stopReply(submission.sessionId)
      }
    }
  }, [clearRestart, startListening, stopMeter])

  useEffect(
    () =>
      useChatStore.subscribe((state) => {
        const submission = submissionRef.current
        if (!mountedRef.current || !submission) {
          return
        }
        const session = state.sessionCache[submission.sessionId]
        const reply = session?.messages.find((message) => message.id === submission.replyId)
        if (!reply || reply.role !== 'assistant') {
          return
        }
        const text = getReplyText(reply)
        setAssistantText(text)
        if (reply.status === 'pending' || reply.status === 'streaming') {
          setStatus('thinking')
          return
        }
        if (reply.status === 'done') {
          if (text.trim() && !spokenReplyIdsRef.current.has(reply.id)) {
            spokenReplyIdsRef.current.add(reply.id)
            setStatus('speaking')
            toggleReadAloud(reply.id, text, (cause) => {
              if (!mountedRef.current) {
                return
              }
              setStatus('error')
              setError(cause instanceof Error ? cause.message : String(cause))
            })
          } else {
            submissionRef.current = null
            setStatus('listening')
            queueListening()
          }
          return
        }
        if (reply.status === 'error' || reply.status === 'stopped') {
          submissionRef.current = null
          setStatus('error')
          setError(reply.error?.message || '回复已停止')
          queueListening(500)
        }
      }),
    [queueListening]
  )

  useEffect(
    () =>
      useReadAloud.subscribe((state, previous) => {
        if (
          mountedRef.current &&
          state.status === 'idle' &&
          previous.status !== 'idle' &&
          submissionRef.current &&
          previous.messageId === submissionRef.current.replyId
        ) {
          submissionRef.current = null
          setStatus('listening')
          queueListening(450)
        }
      }),
    [queueListening]
  )

  return {
    status,
    userText,
    assistantText,
    previousAssistantText,
    error,
    micReady,
    muted,
    level,
    interrupt,
    toggleMute,
    endCall,
    finishListening,
  }
}
