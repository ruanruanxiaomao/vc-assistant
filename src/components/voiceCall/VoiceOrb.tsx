import { useEffect, useRef } from 'react'
import type { VoiceCallStatus } from './useVoiceCallSession.js'
import styles from './VoiceOrb.module.css'

type Rgb = [number, number, number]

const palettes: Record<VoiceCallStatus, [string, string]> = {
  listening: ['#34d399', '#0ea5e9'],
  transcribing: ['#38bdf8', '#4d6bfe'],
  thinking: ['#a78bfa', '#6366f1'],
  speaking: ['#fbbf24', '#f97316'],
  error: ['#f87171', '#dc2626'],
}

const hexToRgb = (hex: string): Rgb => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
]

const toRgba = (color: Rgb, alpha: number) =>
  `rgba(${Math.round(color[0])}, ${Math.round(color[1])}, ${Math.round(color[2])}, ${alpha})`

const mix = (from: Rgb, to: Rgb, amount: number): Rgb => [
  from[0] + (to[0] - from[0]) * amount,
  from[1] + (to[1] - from[1]) * amount,
  from[2] + (to[2] - from[2]) * amount,
]

const WaveformIcon = () => (
  <svg viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path
      d="M7 17V23M13.5 12V28M20 7V33M26.5 12V28M33 17V23"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
    />
  </svg>
)

const MicrophoneIcon = ({ off }: { off: boolean }) => (
  <svg viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <rect x="15" y="6" width="10" height="18" rx="5" stroke="currentColor" strokeWidth="2.2" />
    <path
      d="M10.5 20V21a9.5 9.5 0 0 0 19 0V20M20 30.5V35M15.5 35H24.5"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
    />
    {off ? (
      <path d="M5 5L35 35" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    ) : null}
  </svg>
)

export const VoiceOrb = ({
  state,
  level,
  muted = false,
}: {
  state: VoiceCallStatus
  level: number
  muted?: boolean
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stateRef = useRef(state)
  const levelRef = useRef(level)
  const mutedRef = useRef(muted)
  stateRef.current = state
  levelRef.current = level
  mutedRef.current = muted

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) {
      return
    }
    const context = canvas.getContext('2d')
    if (!context) {
      return
    }
    let frame = 0
    const startedAt = performance.now()
    let colorA = hexToRgb(palettes.listening[0])
    let colorB = hexToRgb(palettes.listening[1])
    let smoothLevel = 0
    let size = 0

    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2)
      size = canvas.clientWidth
      canvas.width = Math.round(size * ratio)
      canvas.height = Math.round(size * ratio)
      context.setTransform(ratio, 0, 0, ratio, 0, 0)
    }
    const observer = new ResizeObserver(resize)
    observer.observe(canvas)
    resize()

    const blobPath = (
      center: number,
      radius: number,
      seconds: number,
      speed: number,
      energy: number,
      phase: number
    ) => {
      context.beginPath()
      const points = 160
      for (let i = 0; i <= points; i++) {
        const angle = (i / points) * Math.PI * 2
        const wave =
          Math.sin(angle * 3 + seconds * 1.35 * speed + phase) * radius * 0.055 * energy +
          Math.sin(angle * 5 - seconds * 1.08 * speed + phase * 0.7) * radius * 0.035 * energy +
          Math.sin(angle * 8 + seconds * 2.1 * speed) * radius * 0.022 * energy +
          Math.sin(angle * 11 - seconds * 2.8 * speed) * radius * 0.012 * energy
        const r = radius + wave + Math.sin(seconds * 2.4 + phase) * radius * 0.015
        const x = center + Math.cos(angle) * r
        const y = center + Math.sin(angle) * r
        if (i === 0) {
          context.moveTo(x, y)
        } else {
          context.lineTo(x, y)
        }
      }
      context.closePath()
    }

    const render = (now: number) => {
      const current = stateRef.current
      const isMuted = mutedRef.current
      const [targetA, targetB] = palettes[current]
      colorA = mix(colorA, hexToRgb(targetA), 0.07)
      colorB = mix(colorB, hexToRgb(targetB), 0.07)
      smoothLevel += ((isMuted ? 0 : levelRef.current) - smoothLevel) * 0.18
      const seconds = (now - startedAt) / 1000
      const center = size / 2
      const base = size * 0.34
      const stateEnergy = isMuted
        ? 0.18
        : current === 'speaking'
          ? 1.2
          : current === 'thinking' || current === 'transcribing'
            ? 0.9
            : current === 'error'
              ? 0.4
              : 0.55
      const energy = stateEnergy + smoothLevel * 0.9
      const speed = isMuted
        ? 0.8
        : current === 'speaking'
          ? 2.6
          : current === 'thinking' || current === 'transcribing'
            ? 2.2
            : 1.45

      context.clearRect(0, 0, size, size)

      // 外圈声呐：随真实音量向外扩散。
      context.save()
      context.globalCompositeOperation = 'lighter'
      for (let ring = 0; ring < 3; ring++) {
        const progress = (seconds * (0.34 + energy * 0.14) + ring / 3) % 1
        const radius = base * (0.92 + progress * 0.55)
        context.beginPath()
        context.arc(center, center, radius, 0, Math.PI * 2)
        context.strokeStyle = toRgba(
          mix(colorA, colorB, progress),
          (1 - progress) * (isMuted ? 0.16 : 0.36)
        )
        context.lineWidth = 1.1 + (1 - progress) * 1.5
        context.shadowColor = toRgba(colorB, isMuted ? 0.15 : 0.38)
        context.shadowBlur = 14
        context.stroke()
      }
      context.restore()

      // 外层柔光。
      const aura = context.createRadialGradient(
        center,
        center,
        base * 0.4,
        center,
        center,
        base * 1.45
      )
      aura.addColorStop(0, toRgba(mix(colorA, colorB, 0.5), 0.2 + smoothLevel * 0.2))
      aura.addColorStop(1, toRgba(colorB, 0))
      context.fillStyle = aura
      context.beginPath()
      context.arc(center, center, base * 1.45, 0, Math.PI * 2)
      context.fill()

      // 有机形变主体。
      blobPath(center, base, seconds, speed, energy, 0)
      const gradient = context.createLinearGradient(
        center - base * 0.8,
        center - base * 0.9,
        center + base * 0.9,
        center + base * 0.8
      )
      gradient.addColorStop(0, toRgba(mix(colorA, [255, 255, 255], 0.12), 1))
      gradient.addColorStop(0.55, toRgba(mix(colorA, colorB, 0.55), 1))
      gradient.addColorStop(1, toRgba(colorB, 1))
      context.fillStyle = gradient
      context.shadowColor = toRgba(mix(colorA, colorB, 0.5), isMuted ? 0.28 : 0.68)
      context.shadowBlur = size * 0.16
      context.fill()
      context.shadowBlur = 0
      context.strokeStyle = toRgba(mix(colorA, colorB, 0.35), 0.26)
      context.lineWidth = 1.2
      context.stroke()

      // 内部高光旋转，让球体不停“流动”。
      const shineAngle = seconds * (0.9 + speed * 0.25)
      const shine = context.createRadialGradient(
        center + Math.cos(shineAngle) * base * 0.35,
        center + Math.sin(shineAngle) * base * 0.35,
        0,
        center,
        center,
        base * 1.1
      )
      shine.addColorStop(0, 'rgba(255,255,255,0.62)')
      shine.addColorStop(0.4, 'rgba(255,255,255,0.08)')
      shine.addColorStop(1, 'rgba(255,255,255,0)')
      context.fillStyle = shine
      blobPath(center, base * 0.96, seconds, speed, energy, 0.7)
      context.fill()

      // 环绕粒子。
      context.save()
      context.globalCompositeOperation = 'lighter'
      const particleCount = isMuted ? 7 : 12
      for (let i = 0; i < particleCount; i++) {
        const angle = seconds * (0.65 + energy * 0.22) + (i / particleCount) * Math.PI * 2
        const radius = base * (1.08 + Math.sin(seconds * 1.9 + i) * 0.08)
        const x = center + Math.cos(angle) * radius
        const y = center + Math.sin(angle) * radius
        context.beginPath()
        context.arc(x, y, 1.2 + (i % 3) * 0.35, 0, Math.PI * 2)
        context.fillStyle = toRgba(i % 2 ? colorB : colorA, isMuted ? 0.24 : 0.48)
        context.fill()
      }
      context.restore()

      // 径向声纹：说话和聆听时更明显。
      if (!isMuted && (current === 'listening' || current === 'speaking')) {
        context.save()
        context.lineCap = 'round'
        for (let i = 0; i < 28; i++) {
          const angle = (i / 28) * Math.PI * 2 + seconds * 0.25
          const pulse = Math.abs(Math.sin(seconds * 5.5 + i * 0.8))
          const inner = base * 1.04
          const outer = inner + base * (0.035 + pulse * (0.14 + smoothLevel * 0.28))
          context.beginPath()
          context.moveTo(center + Math.cos(angle) * inner, center + Math.sin(angle) * inner)
          context.lineTo(center + Math.cos(angle) * outer, center + Math.sin(angle) * outer)
          context.strokeStyle = toRgba(i % 2 ? colorA : colorB, 0.24 + pulse * 0.26)
          context.lineWidth = 1.2
          context.stroke()
        }
        context.restore()
      }

      frame = requestAnimationFrame(render)
    }
    frame = requestAnimationFrame(render)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [])

  const showWaveform = !muted && state !== 'thinking' && state !== 'error'

  return (
    <div
      className={styles.orb}
      data-state={state}
      data-muted={muted ? 'true' : 'false'}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} className={styles.canvas} />
      <div className={styles.orbCore}>
        <span className={styles.orbIcon} data-kind={showWaveform ? 'waveform' : 'microphone'}>
          {showWaveform ? <WaveformIcon /> : <MicrophoneIcon off={muted || state === 'error'} />}
        </span>
      </div>
    </div>
  )
}
