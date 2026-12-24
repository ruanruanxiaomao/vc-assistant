import { useTranslate } from '../../i18n/index.js'
import { primeReadAloud, stopReadAloud } from '../../services/speech/readAloud.js'
import { setAutoReadAloud, useSettings } from '../../services/settings.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { IconPlayMediaOutline16 } from '../base/icons.js'

/** 顶部“朗读”开关：开启后每条完成的 AI 回复自动朗读。 */
export const AutoReadToggle = ({ compact = false }: { compact?: boolean }) => {
  const t = useTranslate()
  const enabled = useSettings((state) => state.autoReadAloud)
  const label = `${t('autoReadAloud')} · ${t(enabled ? 'on' : 'off')}`
  const toggle = () => {
    if (enabled) {
      stopReadAloud()
    } else {
      // 借用户点击解锁 AudioContext，后续自动朗读才能出声。
      primeReadAloud()
    }
    setAutoReadAloud(!enabled)
  }
  return compact ? (
    <IconButton
      size="m"
      tone={enabled ? 'primary' : 'tertiary'}
      icon={<IconPlayMediaOutline16 />}
      tooltip={label}
      aria-label={label}
      onClick={toggle}
    />
  ) : (
    <Button
      variant={enabled ? 'primary' : 'outlined'}
      size="s"
      aria-pressed={enabled}
      onClick={toggle}
    >
      <IconPlayMediaOutline16 />
      {label}
    </Button>
  )
}
