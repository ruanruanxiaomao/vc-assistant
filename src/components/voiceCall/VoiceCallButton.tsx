import { IconPhoneFill16 } from '../base/icons.js'
import { IconButton } from '../base/IconButton.js'
import { showToast } from '../base/toastState.js'
import { ensureApiKey } from '../settings/settingsDialogState.js'
import { useSettings } from '../../services/settings.js'
import { openVoiceCall } from './voiceCallState.js'
import styles from './VoiceCallButton.module.css'

export const startVoiceCall = () => {
  if (!ensureApiKey()) {
    return false
  }
  const settings = useSettings.getState()
  if (!settings.apiBaseUrl.trim() || !settings.apiModel.trim()) {
    showToast('请先在「模型与语音」设置中填写 API 地址和模型名称。')
    return false
  }
  if (!window.isSecureContext) {
    showToast('语音通话需要 HTTPS 或 App 安全环境。')
    return false
  }
  openVoiceCall()
  return true
}

export const VoiceCallButton = ({
  size = 'xl',
  label = false,
}: {
  size?: 'm' | 'xl'
  label?: boolean
}) =>
  label ? (
    <button type="button" className={styles.labelButton} onClick={startVoiceCall}>
      <IconPhoneFill16 />
      实时语音通话
    </button>
  ) : (
    <IconButton
      size={size}
      tone="primary"
      icon={<IconPhoneFill16 />}
      tooltip="语音通话"
      onClick={startVoiceCall}
    />
  )
