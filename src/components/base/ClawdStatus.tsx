import clsx from 'clsx'
import { IconClawdAnimated64 } from './icons.js'
import { useClawd, type ClawdMode } from './clawdState.js'
import styles from './ClawdStatus.module.css'

const labels: Record<ClawdMode, string> = {
  idle: '待命',
  thinking: '思考中',
  writing: '生成中',
  speaking: '朗读中',
  celebrating: '完成啦',
}

export const ClawdStatus = ({ compact = false }: { compact?: boolean }) => {
  const mode = useClawd((state) => state.mode)
  return (
    <div
      className={clsx(styles.status, compact && styles.compact, mode !== 'idle' && styles.active)}
      role="status"
      aria-live="polite"
      aria-label={`Clawd：${labels[mode]}`}
      title={`Clawd · ${labels[mode]}`}
    >
      <span className={styles.icon} aria-hidden="true">
        <IconClawdAnimated64 mode={mode} />
      </span>
      {!compact ? <span className={styles.label}>{labels[mode]}</span> : null}
    </div>
  )
}
