import { useEffect, useRef, useState } from 'react'
import { startRecording, type Recording } from '../../services/speech/recorder.js'
import { transcribeAudio } from '../../services/speech/providers.js'
import {
  acceptStreamingSamples,
  cancelStreaming,
  finishStreaming,
  startStreaming,
  streamingAsrAvailable,
} from '../../services/speech/streamingAsr.js'
import {
  polishSegment,
  summarizeMeeting,
  type TranslateMode,
} from '../../services/meeting/polish.js'
import { useSettings } from '../../services/settings.js'
import { writeWorkspaceFile } from '../../services/agent/toolRuntime.js'
import { createId } from '../../utils/id.js'
import { Button } from '../base/Button.js'
import { IconMicOutline16, IconPlayMediaOutline16, IconStopFill16 } from '../base/icons.js'
import shared from '../base/panelShared.module.css'
import styles from './MeetingPanel.module.css'

type SegmentStatus = 'waiting' | 'transcribing' | 'polishing' | 'done' | 'error'

type MeetingSegment = {
  id: string
  startSec: number
  endSec: number
  raw: string
  corrected: string
  translation: string
  status: SegmentStatus
  error?: string
}

type MeetingSession = {
  id: string
  title: string
  createdAt: number
  segments: MeetingSegment[]
  summary: string
  translateMode: TranslateMode
  glossary: string
  polish: boolean
}

const STORAGE_KEY = 'vc-assistant:meetings-v1'
const SILENCE_MS = 1500
const SUMMARY_EVERY = 8

const loadSessions = (): MeetingSession[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      return []
    }
    const parsed = JSON.parse(raw) as MeetingSession[]
    return Array.isArray(parsed) ? parsed.filter((s) => s && s.id) : []
  } catch {
    return []
  }
}

const persistSessions = (sessions: MeetingSession[]) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions.slice(0, 20)))
  } catch {
    // 存储配额不足时只丢弃历史，当前会议仍在内存中可导出
  }
}

const formatClock = (totalSec: number) => {
  const sec = Math.max(0, Math.floor(totalSec))
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

const buildMeetingMarkdown = (active: MeetingSession): string => {
  const lines = [
    `# ${active.title}`,
    '',
    `- 开始时间：${new Date(active.createdAt).toLocaleString()}`,
    `- 翻译模式：${active.translateMode}`,
    '',
    '## 纪要',
    '',
    active.summary || '（未生成）',
    '',
    '## 转写',
    '',
  ]
  for (const seg of active.segments) {
    if (seg.status === 'error') {
      lines.push(
        `### [${formatClock(seg.startSec)}-${formatClock(seg.endSec)}]（识别失败）`,
        seg.error ?? '',
        ''
      )
      continue
    }
    if (!seg.corrected && !seg.raw) {
      continue
    }
    lines.push(
      `### [${formatClock(seg.startSec)}-${formatClock(seg.endSec)}]`,
      seg.corrected || seg.raw,
      ''
    )
    if (seg.translation) {
      lines.push(`> ${seg.translation}`, '')
    }
    if (seg.raw && seg.corrected && seg.raw !== seg.corrected) {
      lines.push('<details><summary>原始转写</summary>', '', seg.raw, '', '</details>', '')
    }
  }
  return lines.join('\n')
}

const defaultTitle = () => {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `会议纪要 ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

const newSession = (): MeetingSession => ({
  id: createId(),
  title: defaultTitle(),
  createdAt: Date.now(),
  segments: [],
  summary: '',
  translateMode: 'both',
  glossary: '',
  polish: true,
})

export const MeetingPanel = () => {
  const asrProvider = useSettings((s) => s.asrProvider)
  const [sessions, setSessions] = useState<MeetingSession[]>(loadSessions)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [recording, setRecording] = useState(false)
  const [paused, setPaused] = useState(false)
  const [liveText, setLiveText] = useState('')
  const [elapsedSec, setElapsedSec] = useState(0)
  const [pendingCount, setPendingCount] = useState(0)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [summaryBusy, setSummaryBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const sessionsRef = useRef(sessions)
  sessionsRef.current = sessions
  const activeIdRef = useRef(activeId)
  activeIdRef.current = activeId
  const activeRef = useRef(false)
  const pausedRef = useRef(false)
  const pausedAccumRef = useRef(0)
  const streamingModeRef = useRef(false)
  const feedChainRef = useRef<Promise<void>>(Promise.resolve())
  const sampleBufferRef = useRef<{ chunks: Float32Array[]; len: number }>({ chunks: [], len: 0 })
  const liveTextRef = useRef('')
  const recRef = useRef<Recording | null>(null)
  const finishingRef = useRef(false)
  const baseRef = useRef(0)
  const segStartRef = useRef(0)
  const queueRef = useRef<Promise<void>>(Promise.resolve())
  const abortRef = useRef<AbortController | null>(null)
  const summaryBusyRef = useRef(false)
  const listRef = useRef<HTMLDivElement>(null)

  const active = sessions.find((s) => s.id === activeId) ?? null
  const segments = active?.segments ?? []

  const updateActive = (mutate: (session: MeetingSession) => MeetingSession) => {
    const id = activeIdRef.current
    if (!id) {
      return
    }
    setSessions((prev) => {
      const next = prev.map((s) => (s.id === id ? mutate(s) : s))
      persistSessions(next)
      return next
    })
  }

  const ensureSession = (): MeetingSession => {
    const existing = sessionsRef.current.find((s) => s.id === activeIdRef.current)
    if (existing) {
      return existing
    }
    const created = newSession()
    activeIdRef.current = created.id
    setActiveId(created.id)
    setSessions((prev) => {
      const next = [created, ...prev].slice(0, 20)
      persistSessions(next)
      return next
    })
    return created
  }

  // 录音计时
  useEffect(() => {
    if (!recording) {
      return
    }
    const timer = window.setInterval(() => {
      setElapsedSec((performance.now() - baseRef.current) / 1000)
    }, 500)
    return () => window.clearInterval(timer)
  }, [recording])

  // 新段落上屏后滚动到底部
  useEffect(() => {
    const el = listRef.current
    if (el) {
      el.scrollTop = el.scrollHeight
    }
  }, [segments.length])

  const refreshSummary = async (force: boolean) => {
    if (summaryBusyRef.current || !activeIdRef.current) {
      return
    }
    const session = sessionsRef.current.find((s) => s.id === activeIdRef.current)
    const done = session?.segments.filter((s) => s.status === 'done' && s.corrected.trim()) ?? []
    if (!done.length) {
      return
    }
    if (!force && done.length < 2) {
      return
    }
    summaryBusyRef.current = true
    setSummaryBusy(true)
    const controller = new AbortController()
    abortRef.current = controller
    try {
      const transcript = done.map((s) => s.corrected).join('\n')
      const summary = await summarizeMeeting({
        existing: session?.summary ?? '',
        transcript,
        signal: controller.signal,
      })
      if (summary) {
        updateActive((s) => ({ ...s, summary }))
        setNotice('纪要已更新。')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '生成纪要失败，请稍后重试。')
    } finally {
      summaryBusyRef.current = false
      setSummaryBusy(false)
    }
  }

  const processSegment = async (segmentId: string, wav: Blob) => {
    const controller = new AbortController()
    abortRef.current = controller
    const patch = (p: Partial<MeetingSegment>) =>
      updateActive((s) => ({
        ...s,
        segments: s.segments.map((seg) => (seg.id === segmentId ? { ...seg, ...p } : seg)),
      }))
    patch({ status: 'transcribing' })
    let raw = ''
    try {
      raw = (await transcribeAudio(wav, controller.signal)).trim()
    } catch (err) {
      patch({
        status: 'error',
        error: err instanceof Error ? err.message : '识别失败',
      })
      return
    }
    if (!raw) {
      patch({ status: 'done', raw: '', corrected: '' })
      return
    }
    const session = sessionsRef.current.find((s) => s.id === activeIdRef.current)
    if (!session?.polish) {
      patch({ status: 'done', raw, corrected: raw })
    } else {
      patch({ status: 'polishing', raw })
      const context = session.segments
        .filter((s) => s.status === 'done' && s.corrected)
        .slice(-3)
        .map((s) => s.corrected)
        .join('\n')
      const result = await polishSegment({
        raw,
        context,
        glossary: session.glossary,
        mode: session.translateMode,
        signal: controller.signal,
      })
      patch({ status: 'done', raw, corrected: result.corrected, translation: result.translation })
    }
    const updated = sessionsRef.current.find((s) => s.id === activeIdRef.current)
    const doneCount = updated?.segments.filter((s) => s.status === 'done').length ?? 0
    if (doneCount > 0 && doneCount % SUMMARY_EVERY === 0) {
      void refreshSummary(false)
    }
  }

  const enqueue = (wav: Blob, startSec: number, endSec: number, provisional?: string) => {
    ensureSession()
    const segment: MeetingSegment = {
      id: createId(),
      startSec,
      endSec,
      raw: provisional ?? '',
      corrected: provisional ?? '',
      translation: '',
      status: 'waiting',
    }
    updateActive((s) => ({ ...s, segments: [...s.segments, segment] }))
    setPendingCount((n) => n + 1)
    queueRef.current = queueRef.current
      .then(() => processSegment(segment.id, wav))
      .catch(() => undefined)
      .finally(() => setPendingCount((n) => Math.max(0, n - 1)))
  }

  const finishCurrent = async () => {
    if (finishingRef.current || !recRef.current) {
      return
    }
    finishingRef.current = true
    const rec = recRef.current
    recRef.current = null
    const startSec = segStartRef.current
    const endSec = (performance.now() - baseRef.current) / 1000
    let wav: Blob | null = null
    try {
      wav = await rec.stop()
    } catch {
      wav = null
    }
    finishingRef.current = false
    if (wav) {
      enqueue(wav, startSec, endSec)
    }
    if (activeRef.current && !pausedRef.current) {
      void startNext()
    }
  }

  const startNextSegment = async () => {
    try {
      segStartRef.current = (performance.now() - baseRef.current) / 1000
      recRef.current = await startRecording(() => void finishCurrent(), {
        autoStopAfterSilenceMs: SILENCE_MS,
        onAutoStop: () => void finishCurrent(),
      })
    } catch (err) {
      activeRef.current = false
      setRecording(false)
      setError(
        err instanceof Error
          ? `无法开始录音：${err.message}`
          : '无法开始录音，请检查浏览器麦克风权限。'
      )
    }
  }

  // 流式第一遍：把录音 PCM 分块喂给 sherpa 流式识别，partial 结果实时上屏。
  const feedSamples = (samples: Float32Array) => {
    const buffer = sampleBufferRef.current
    buffer.chunks.push(samples)
    buffer.len += samples.length
    while (buffer.len >= 4096) {
      let need = 4096
      const parts: Float32Array[] = []
      while (need > 0) {
        const first = buffer.chunks[0]
        if (first.length <= need) {
          parts.push(first)
          buffer.chunks.shift()
          buffer.len -= first.length
          need -= first.length
        } else {
          parts.push(first.slice(0, need))
          buffer.chunks[0] = first.slice(need)
          buffer.len -= need
          need = 0
        }
      }
      const merged = parts.length === 1 ? parts[0] : Float32Array.from(parts.flatMap((p) => [...p]))
      feedChainRef.current = feedChainRef.current.then(async () => {
        try {
          const result = await acceptStreamingSamples(merged)
          if (result.text) {
            liveTextRef.current = result.text
            setLiveText(result.text)
          }
          if (result.endpoint) {
            void finishStreamingSegment()
          }
        } catch {
          // 流式喂入失败由句末收尾兜底
        }
      })
    }
  }

  const startNextStreaming = async () => {
    try {
      await startStreaming()
    } catch {
      streamingModeRef.current = false
      setNotice('流式识别不可用，已切换为分段识别。')
      await startNextSegment()
      return
    }
    segStartRef.current = (performance.now() - baseRef.current) / 1000
    sampleBufferRef.current = { chunks: [], len: 0 }
    liveTextRef.current = ''
    setLiveText('')
    try {
      recRef.current = await startRecording(() => void finishStreamingSegment(), {
        onSamples: (samples) => feedSamples(samples),
      })
    } catch (err) {
      activeRef.current = false
      setRecording(false)
      void cancelStreaming()
      setError(
        err instanceof Error ? `无法开始录音：${err.message}` : '无法开始录音，请检查麦克风权限。'
      )
    }
  }

  // 流式句末收尾：停录音、冲刷剩余样本、取流式终稿，再入队走第二遍离线重转。
  const finishStreamingSegment = async () => {
    if (finishingRef.current || !recRef.current) {
      return
    }
    finishingRef.current = true
    const rec = recRef.current
    recRef.current = null
    const startSec = segStartRef.current
    const endSec = (performance.now() - baseRef.current) / 1000
    const wavPromise = rec.stop().catch(() => null)
    const buffer = sampleBufferRef.current
    if (buffer.len > 0) {
      const rest = new Float32Array(4096)
      let offset = 0
      for (const chunk of buffer.chunks) {
        const take = Math.min(chunk.length, 4096 - offset)
        rest.set(chunk.subarray(0, take), offset)
        offset += take
        if (offset >= 4096) {
          break
        }
      }
      buffer.chunks = []
      buffer.len = 0
      feedChainRef.current = feedChainRef.current
        .then(() => acceptStreamingSamples(rest))
        .then(() => undefined)
        .catch(() => undefined)
    }
    await feedChainRef.current
    const wav = await wavPromise
    let provisional = liveTextRef.current
    try {
      provisional = (await finishStreaming()) || provisional
    } catch {
      // 保持最后一次 partial 作为 provisional
    }
    finishingRef.current = false
    liveTextRef.current = ''
    setLiveText('')
    if (wav) {
      enqueue(wav, startSec, endSec, provisional || undefined)
    }
    if (activeRef.current && !pausedRef.current) {
      void startNext()
    }
  }

  const startNext = async () => {
    if (streamingModeRef.current) {
      await startNextStreaming()
      return
    }
    await startNextSegment()
  }

  const pauseMeeting = async () => {
    if (!recording || pausedRef.current) {
      return
    }
    pausedRef.current = true
    setPaused(true)
    pausedAccumRef.current = (performance.now() - baseRef.current) / 1000
    setElapsedSec(pausedAccumRef.current)
    setRecording(false)
    setNotice('已暂停。当前句子会转写完，点「继续会议」接着录。')
    if (streamingModeRef.current) {
      await finishStreamingSegment()
    } else {
      await finishCurrent()
    }
  }

  const resumeMeeting = async () => {
    if (!pausedRef.current) {
      return
    }
    pausedRef.current = false
    setPaused(false)
    baseRef.current = performance.now() - pausedAccumRef.current * 1000
    activeRef.current = true
    setRecording(true)
    setNotice('')
    await startNext()
  }

  const startMeeting = async () => {
    setError('')
    setNotice('')
    ensureSession()
    const existing = sessionsRef.current.find((s) => s.id === activeIdRef.current)
    const maxEnd = existing?.segments.reduce((m, s) => Math.max(m, s.endSec), 0) ?? 0
    baseRef.current = performance.now() - maxEnd * 1000
    pausedAccumRef.current = maxEnd
    pausedRef.current = false
    setPaused(false)
    streamingModeRef.current = asrProvider === 'local' && streamingAsrAvailable()
    activeRef.current = true
    setRecording(true)
    setElapsedSec(maxEnd)
    await startNext()
  }

  const stopMeeting = async () => {
    activeRef.current = false
    pausedRef.current = false
    setPaused(false)
    setRecording(false)
    if (recRef.current) {
      if (streamingModeRef.current) {
        await finishStreamingSegment()
      } else {
        await finishCurrent()
      }
    }
    await queueRef.current
    setNotice('会议已结束，转写段落已保存到本机列表。')
    void refreshSummary(true)
  }

  // 卸载时释放麦克风并中止在飞请求
  useEffect(
    () => () => {
      activeRef.current = false
      abortRef.current?.abort()
      void cancelStreaming()
      void recRef.current?.cancel()
      recRef.current = null
    },
    []
  )

  const saveToKnowledgeBase = async () => {
    if (!active) {
      return
    }
    const now = new Date()
    const pad = (value: number) => String(value).padStart(2, '0')
    const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`
    const path = `notes/meetings/${stamp}.md`
    setError('')
    setNotice('')
    try {
      await writeWorkspaceFile(path, buildMeetingMarkdown(active))
      setNotice(`纪要已存入知识库：${path}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : '写入知识库失败')
    }
  }

  const exportMarkdown = () => {
    if (!active) {
      return
    }
    const blob = new Blob([buildMeetingMarkdown(active)], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${active.title.replace(/[\\/:*?"<>|]/g, '_')}.md`
    a.click()
    URL.revokeObjectURL(url)
  }

  const startNew = () => {
    if (recording || paused) {
      return
    }
    const created = newSession()
    activeIdRef.current = created.id
    setActiveId(created.id)
    setSessions((prev) => {
      const next = [created, ...prev].slice(0, 20)
      persistSessions(next)
      return next
    })
    setConfirmDelete(false)
    setError('')
    setNotice('')
  }

  const deleteActive = () => {
    if (recording || paused || !activeId) {
      return
    }
    const next = sessions.filter((s) => s.id !== activeId)
    setSessions(next)
    persistSessions(next)
    setActiveId(next[0]?.id ?? null)
    activeIdRef.current = next[0]?.id ?? null
    setConfirmDelete(false)
  }

  const openSession = (id: string) => {
    if (recording || paused) {
      return
    }
    setActiveId(id)
    activeIdRef.current = id
    setConfirmDelete(false)
    setError('')
  }

  const statusText = (seg: MeetingSegment) =>
    seg.status === 'waiting'
      ? '排队中'
      : seg.status === 'transcribing'
        ? '识别中'
        : seg.status === 'polishing'
          ? '纠错/翻译中'
          : seg.status === 'error'
            ? '失败'
            : '完成'

  return (
    <section className={shared.card} aria-label="会议纪要">
      <header className={shared.header}>
        <div>
          <h2>会议纪要</h2>
          <p>持续录音自动断句转写，可选 LLM 上下文纠错与翻译，自动滚动生成纪要。</p>
        </div>
        <span className={shared.badge}>准实时</span>
      </header>

      {asrProvider === 'local' && !streamingAsrAvailable() ? (
        <div className={shared.error} role="alert">
          当前语音识别选择的是本地引擎，它仅在安卓 App 中可用。请到「设置 → 语音」切换为 DeepSeek 或
          OpenAI 兼容接口后再开始会议。
        </div>
      ) : null}
      {error ? (
        <div className={shared.error} role="alert">
          {error}
        </div>
      ) : null}
      {notice ? <div className={styles.noticeLine}>{notice}</div> : null}

      <div className={styles.controls}>
        <label className={styles.titleField}>
          <span>标题</span>
          <input
            value={active?.title ?? ''}
            placeholder={defaultTitle()}
            disabled={recording || paused}
            onChange={(e) => {
              const title = e.target.value
              if (!activeIdRef.current) {
                ensureSession()
              }
              updateActive((s) => ({ ...s, title }))
            }}
          />
        </label>
        <div className={styles.actions}>
          {recording ? (
            <>
              <Button variant="danger" size="m" onClick={() => void stopMeeting()}>
                <IconStopFill16 /> 结束会议
              </Button>
              <Button variant="outlined" size="m" onClick={() => void pauseMeeting()}>
                暂停
              </Button>
              <Button
                variant="outlined"
                size="m"
                onClick={() =>
                  void (streamingModeRef.current ? finishStreamingSegment() : finishCurrent())
                }
              >
                手动断句
              </Button>
            </>
          ) : paused ? (
            <>
              <Button size="m" onClick={() => void resumeMeeting()}>
                <IconPlayMediaOutline16 /> 继续会议
              </Button>
              <Button variant="danger" size="m" onClick={() => void stopMeeting()}>
                <IconStopFill16 /> 结束会议
              </Button>
            </>
          ) : (
            <Button
              size="m"
              disabled={asrProvider === 'local' && !streamingAsrAvailable()}
              onClick={() => void startMeeting()}
            >
              <IconMicOutline16 /> 开始会议
            </Button>
          )}
          <Button
            variant="outlined"
            size="m"
            disabled={recording || segments.length === 0}
            onClick={startNew}
          >
            新建
          </Button>
          <Button
            variant="outlined"
            size="m"
            disabled={segments.length === 0 || summaryBusy}
            onClick={() => void refreshSummary(true)}
          >
            {summaryBusy ? '生成中…' : '更新纪要'}
          </Button>
          <Button
            variant="outlined"
            size="m"
            disabled={segments.length === 0}
            onClick={exportMarkdown}
          >
            导出 MD
          </Button>
          <Button
            variant="outlined"
            size="m"
            disabled={segments.length === 0}
            onClick={() => void saveToKnowledgeBase()}
          >
            保存到知识库
          </Button>
          {confirmDelete ? (
            <Button variant="danger" size="m" disabled={recording || paused} onClick={deleteActive}>
              确认删除
            </Button>
          ) : (
            <Button
              variant="dangerOutlined"
              size="m"
              disabled={recording || !active}
              onClick={() => setConfirmDelete(true)}
            >
              删除当前
            </Button>
          )}
        </div>
      </div>

      <div className={styles.options}>
        <label>
          <span>翻译</span>
          <select
            value={active?.translateMode ?? 'both'}
            disabled={recording || paused}
            onChange={(e) => {
              if (!activeIdRef.current) {
                ensureSession()
              }
              updateActive((s) => ({ ...s, translateMode: e.target.value as TranslateMode }))
            }}
          >
            <option value="off">不翻译</option>
            <option value="both">双语对照（自动互译）</option>
            <option value="zh">译为中文</option>
            <option value="en">译为英文</option>
          </select>
        </label>
        <label className={styles.checkbox}>
          <input
            type="checkbox"
            checked={active?.polish ?? true}
            disabled={recording || paused}
            onChange={(e) => {
              if (!activeIdRef.current) {
                ensureSession()
              }
              updateActive((s) => ({ ...s, polish: e.target.checked }))
            }}
          />
          <span>LLM 纠错（同音字/术语）</span>
        </label>
        <label className={styles.glossary}>
          <span>术语表</span>
          <input
            value={active?.glossary ?? ''}
            placeholder="如：RTOS, LoRA, 傅里叶变换"
            disabled={recording || paused}
            onChange={(e) => {
              if (!activeIdRef.current) {
                ensureSession()
              }
              updateActive((s) => ({ ...s, glossary: e.target.value }))
            }}
          />
        </label>
      </div>

      <div className={styles.statusLine} aria-live="polite">
        {recording ? (
          <>
            <span className={styles.recDot} /> 录音中 {formatClock(elapsedSec)}
            {streamingModeRef.current ? ' · 流式识别中' : ''}
            {pendingCount > 0 ? ` · 待处理 ${pendingCount} 段` : ''}
          </>
        ) : paused ? (
          <>
            <span className={`${styles.recDot} ${styles.pausedDot}`} /> 已暂停{' '}
            {formatClock(elapsedSec)}
          </>
        ) : (
          <>
            共 {segments.length} 段 · 已完成 {segments.filter((s) => s.status === 'done').length} 段
          </>
        )}
      </div>
      <div className={styles.workspace}>
        <div className={styles.transcriptColumn}>
          {recording && liveText ? <div className={styles.liveText}>{liveText}</div> : null}

          <div className={styles.list} ref={listRef}>
            {segments.length === 0 ? (
              <div className={shared.empty}>
                还没有内容。点「开始会议」后，停顿约 1.5 秒会自动断句转写。
              </div>
            ) : (
              segments.map((seg) => (
                <article className={styles.segment} key={seg.id}>
                  <header>
                    <span className={styles.segTime}>
                      {formatClock(seg.startSec)}–{formatClock(seg.endSec)}
                    </span>
                    <span className={styles.segStatus}>{statusText(seg)}</span>
                  </header>
                  {seg.status === 'error' ? (
                    <p className={styles.segError}>{seg.error}</p>
                  ) : (
                    <>
                      <p className={styles.segText}>{seg.corrected || seg.raw || '…'}</p>
                      {seg.translation ? (
                        <p className={styles.segTranslation}>{seg.translation}</p>
                      ) : null}
                      {seg.raw && seg.corrected && seg.raw !== seg.corrected ? (
                        <details className={styles.rawDetails}>
                          <summary>原始转写</summary>
                          <p>{seg.raw}</p>
                        </details>
                      ) : null}
                    </>
                  )}
                </article>
              ))
            )}
          </div>
        </div>

        <aside className={styles.notesColumn}>
          <div className={styles.summaryBox}>
            <h3>纪要{summaryBusy ? '（生成中…）' : ''}</h3>
            {active?.summary ? (
              <pre>{active.summary}</pre>
            ) : (
              <p className={shared.empty}>
                暂无纪要。转写满 8 段会自动生成，或点「更新纪要」手动生成。
              </p>
            )}
          </div>

          {sessions.length > 1 ? (
            <div className={styles.history}>
              <h3>历史会议（本机保存）</h3>
              {sessions
                .filter((s) => s.id !== activeId)
                .slice(0, 8)
                .map((s) => (
                  <button
                    type="button"
                    key={s.id}
                    disabled={recording || paused}
                    onClick={() => openSession(s.id)}
                  >
                    <span>{s.title}</span>
                    <small>
                      {new Date(s.createdAt).toLocaleString()} · {s.segments.length} 段
                    </small>
                  </button>
                ))}
            </div>
          ) : null}
        </aside>
      </div>
    </section>
  )
}
