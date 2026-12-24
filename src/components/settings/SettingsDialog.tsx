import clsx from 'clsx'
import { Capacitor } from '@capacitor/core'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  IconCode16,
  IconDarkOutline16,
  IconDatabaseOutline16,
  IconDownloadOutline16,
  IconEditOutline16,
  IconFollowsystemOutline16,
  IconGlobeLanguageOutline14,
  IconLightOutline16,
  IconLinkOutline16,
  IconLoadingOutline16,
  IconMicOutline16,
  IconPalette16,
  IconSearchOutline16,
  IconSettingsOutline16,
  IconShieldOutline16,
  IconSparkles16,
  IconThinkOutline16,
  IconUploadOutline14,
} from '../base/icons.js'
import {
  BackupError,
  clearHistory,
  exportHistory,
  importHistory,
} from '../../services/chat/backup.js'
import { useChatStore } from '../../services/chat/store.js'
import {
  exportFullSnapshot,
  hasPreRestoreSnapshot,
  importFullSnapshot,
  readFullSnapshotFile,
  summarizeFullSnapshot,
  undoLastFullSnapshotRestore,
  type FullSnapshotFile,
} from '../../services/backup/fullBackup.js'
import { saveBlobToDownloads } from '../../services/web/downloads.js'
import { pickDocumentFileAsFile } from '../../services/systemAccess/phoneFiles.js'
import { regionCodes, getRegionName, provinces } from '../../services/location.js'
import {
  isChineseBrowser,
  setFontSize,
  setLocale,
  setLocation,
  setThemePreference,
  useSettings,
  type FontSize,
  type ThemePreference,
} from '../../services/settings.js'
import { useTranslate, type TranslationKey, type TranslationMessage } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { Select } from '../base/Select.js'
import { showToast } from '../base/toastState.js'
import { useApiKeyEditor } from './ApiKeyField.js'
import { AgentSettings, ModelSettings, VoiceSettings } from './ApiSettings.js'
import { PersonaSettings } from './PersonaSettings.js'
import { ProfileSettings } from './ProfileSettings.js'
import { MemorySettings } from './MemorySettings.js'
import { ReferenceSettings } from './ReferenceSettings.js'
import { DeviceSettings } from './DeviceSettings.js'
import { SkillSettings } from './SkillSettings.js'
import { McpSettings } from './McpSettings.js'
import { closeSettings, useSettingsDialog, type SettingsSection } from './settingsDialogState.js'
import { PageShell } from '../navigation/PageShell.js'
import styles from './Settings.module.css'

/** 设置页：桌面端左侧分类，移动端横向分类；所有分类共用一个内容面板。 */
export const SettingsDialog = () => {
  const historyImport = useHistoryImport()
  return <SettingsContent historyImport={historyImport} />
}

const sections: { value: SettingsSection; label: string; icon: ReactNode }[] = [
  { value: 'appearance', label: '外观与语言', icon: <IconPalette16 /> },
  { value: 'profile', label: 'AI 了解我', icon: <IconEditOutline16 /> },
  { value: 'persona', label: '人设', icon: <IconSparkles16 /> },
  { value: 'memory', label: '长期记忆', icon: <IconThinkOutline16 /> },
  { value: 'location', label: '地区', icon: <IconGlobeLanguageOutline14 /> },
  { value: 'model', label: '文本模型', icon: <IconSettingsOutline16 /> },
  { value: 'voice', label: '语音', icon: <IconMicOutline16 /> },
  { value: 'agent', label: '搜索与 Agent', icon: <IconSearchOutline16 /> },
  { value: 'device', label: '设备与权限', icon: <IconShieldOutline16 /> },
  { value: 'skills', label: '技能设置', icon: <IconCode16 /> },
  { value: 'mcp', label: 'MCP 工具', icon: <IconLinkOutline16 /> },
  { value: 'data', label: '数据管理', icon: <IconDatabaseOutline16 /> },
]

const SettingsContent = ({
  historyImport,
}: {
  historyImport: ReturnType<typeof useHistoryImport>
}) => {
  const t = useTranslate()
  // 打开时按调用方指定的分组选中；页面已打开时也同步新的分类请求。
  const requestedSection = useSettingsDialog((state) => state.section)
  const [section, setSection] = useState(requestedSection)
  useEffect(() => setSection(requestedSection), [requestedSection])
  // 切换分组不丢失正在输入的 API Key
  const apiKeyEditor = useApiKeyEditor()
  const historyDelete = useHistoryDelete()
  const replacingHistory = useChatStore((state) => state.importingHistory)
  const historyBusy = historyImport.busy || historyDelete.busy || replacingHistory
  return (
    <>
      <PageShell
        title={t('settings')}
        description="管理外观、模型、语音、设备与本地数据，所有分类共用一个内容面板。"
        onBack={() => {
          if (!historyDelete.busy) {
            historyImport.dismiss()
            closeSettings()
          }
        }}
      >
        <div className={styles.layout}>
          <div role="tablist" className={styles.navigation}>
            {sections.map((item) => (
              <button
                key={item.value}
                type="button"
                role="tab"
                aria-selected={section === item.value}
                className={clsx(styles.navItem, section === item.value && styles.navItemActive)}
                onClick={() => setSection(item.value)}
              >
                {item.icon}
                {item.label}
              </button>
            ))}
          </div>
          <div role="tabpanel" className={styles.content}>
            {section === 'appearance' ? (
              <div className={styles.settingsGroup}>
                <ThemeSetting />
                <FontSizeSetting />
                <LocaleSetting />
              </div>
            ) : section === 'profile' ? (
              <ProfileSettings />
            ) : section === 'persona' ? (
              <PersonaSettings />
            ) : section === 'memory' ? (
              <MemorySettings />
            ) : section === 'location' ? (
              <div className={styles.settingsGroup}>
                <LocationSetting />
              </div>
            ) : section === 'model' ? (
              <ModelSettings editor={apiKeyEditor} />
            ) : section === 'voice' ? (
              <VoiceSettings />
            ) : section === 'agent' ? (
              <AgentSettings />
            ) : section === 'device' ? (
              <DeviceSettings />
            ) : section === 'skills' ? (
              <SkillSettings />
            ) : section === 'mcp' ? (
              <McpSettings />
            ) : (
              <>
                <ImportHistory historyImport={historyImport} disabled={historyBusy} />
                <ExportHistory disabled={historyBusy} />
                <FullSnapshotBackup disabled={historyBusy} />
                <ReferenceSettings />
                <SettingCell
                  label={t('deleteAllSessions')}
                  status={null}
                  action={
                    <Button
                      variant="dangerOutlined"
                      size="m"
                      className={styles.cellButton}
                      disabled={historyBusy}
                      onClick={historyDelete.open}
                    >
                      {t('delete')}
                    </Button>
                  }
                />
              </>
            )}
          </div>
        </div>
      </PageShell>
      {historyImport.file ? <ImportConfirm historyImport={historyImport} /> : null}
      {historyDelete.opened ? <DeleteAllConfirm historyDelete={historyDelete} /> : null}
    </>
  )
}

/** 删除确认保留在设置之上；失败可重试，成功只关闭确认弹窗。 */
const DeleteAllConfirm = ({
  historyDelete,
}: {
  historyDelete: ReturnType<typeof useHistoryDelete>
}) => {
  const t = useTranslate()
  return (
    <Modal
      title={t('deleteAllSessionsModalTitle')}
      className={styles.deleteConfirm}
      onClose={historyDelete.cancel}
      footer={
        <div className={styles.deleteActions} aria-busy={historyDelete.busy}>
          <Button
            variant="outlined"
            autoFocus
            disabled={historyDelete.busy}
            onClick={historyDelete.cancel}
          >
            {t('cancel')}
          </Button>
          <Button
            variant="danger"
            disabled={historyDelete.busy}
            onClick={() => void historyDelete.confirm()}
          >
            {t(historyDelete.busy ? 'historyDeleting' : 'deleteAllSessions')}
          </Button>
        </div>
      }
    >
      {t('deleteAllSessionsModalDescription')}
    </Modal>
  )
}

const useHistoryDelete = () => {
  const [opened, setOpened] = useState(false)
  const [busy, setBusy] = useState(false)
  const deleting = useRef(false)

  const confirm = async () => {
    if (deleting.current) {
      return
    }
    deleting.current = true
    setBusy(true)
    try {
      await clearHistory()
      setOpened(false)
      showToast({ key: 'historyDeleted' })
    } catch {
      showToast({ key: 'historyDeleteFailed', type: 'error' })
    } finally {
      deleting.current = false
      setBusy(false)
    }
  }

  return {
    opened,
    busy,
    open: () => setOpened(true),
    cancel: () => {
      if (!deleting.current) {
        setOpened(false)
      }
    },
    confirm,
  }
}

const LocationSetting = () => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  const location = useSettings((state) => state.location)
  const province =
    location?.region === 'CN'
      ? provinces.find((item) => item.code === location.province)
      : undefined

  return (
    <SettingCell
      label={t('settingsLocation')}
      status={null}
      className={styles.locationCell}
      action={
        <div className={styles.locationSelectors}>
          {isChineseBrowser() ? (
            <>
              <Select
                ariaLabel={t('settingsLocationProvince')}
                className={styles.provinceSelect}
                value={province?.code ?? ''}
                placeholder={t('settingsLocationProvince')}
                options={provinces.map((item) => ({ value: item.code, label: item.name }))}
                onChange={(value) => {
                  if (value !== province?.code) {
                    setLocation({ region: 'CN', province: value })
                  }
                }}
              />
              <Select
                ariaLabel={t('settingsLocationCity')}
                className={styles.citySelect}
                value={province ? (location?.city ?? '') : ''}
                disabled={!province?.cities.length}
                placeholder={t('settingsLocationCity')}
                options={
                  province?.cities.map((item) => ({ value: item.code, label: item.name })) ?? []
                }
                onChange={(value) => {
                  if (province) {
                    setLocation({ region: 'CN', province: province.code, city: value })
                  }
                }}
              />
            </>
          ) : (
            <Select
              ariaLabel={t('settingsLocationRegion')}
              className={styles.regionSelect}
              value={location?.region ?? ''}
              placeholder={t('settingsLocationRegion')}
              options={regionCodes
                .map((code) => ({ value: code, label: getRegionName(code, locale) }))
                .sort((a, b) => a.label.localeCompare(b.label, locale))}
              onChange={(value) => setLocation({ region: value })}
            />
          )}
        </div>
      }
    />
  )
}

const LocaleSetting = () => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  return (
    <SettingCell
      label={t('settingsLocalePreference')}
      status={null}
      action={
        <Select
          ariaLabel={t('settingsLocalePreference')}
          value={locale}
          options={[
            { value: 'zh-CN', label: t('settingsLocaleZhCN'), lang: 'zh-CN' },
            { value: 'en-US', label: t('settingsLocaleEnUS'), lang: 'en' },
          ]}
          onChange={setLocale}
        />
      }
    />
  )
}

/** 覆盖导入的二次确认，叠在设置弹窗上 */
const ImportConfirm = ({
  historyImport,
}: {
  historyImport: ReturnType<typeof useHistoryImport>
}) => {
  const t = useTranslate()
  return (
    <Modal
      title={t('historyImportConfirmTitle')}
      className={styles.importConfirm}
      onClose={historyImport.cancel}
      footer={
        <>
          <Button variant="outlined" size="m" autoFocus onClick={historyImport.cancel}>
            {t('cancel')}
          </Button>
          <Button variant="dangerOutlined" size="m" onClick={() => void historyImport.confirm()}>
            {t('historyImportConfirm')}
          </Button>
        </>
      }
    >
      <div className={styles.importConfirmText}>{t('historyImportConfirmDescription')}</div>
    </Modal>
  )
}

const themeOptions: { value: ThemePreference; label: TranslationKey; icon: ReactNode }[] = [
  {
    value: 'light',
    label: 'avatarMenuSettingsDialogThemeSelectLightOption',
    icon: <IconLightOutline16 />,
  },
  {
    value: 'dark',
    label: 'avatarMenuSettingsDialogThemeSelectDarkOption',
    icon: <IconDarkOutline16 />,
  },
  {
    value: 'system',
    label: 'avatarMenuSettingsDialogThemeSelectSystemOption',
    icon: <IconFollowsystemOutline16 />,
  },
]

/**
 * 主题项：标题下方浅色 / 深色 / 跟随系统三个选块。
 * 与下方语言选项连续排列。
 */
const ThemeSetting = () => {
  const t = useTranslate()
  const themePreference = useSettings((state) => state.themePreference)
  const label = t('avatarMenuSettingsDialogThemeItemLabel')
  return (
    <div className={styles.theme}>
      {label}
      <div role="radiogroup" aria-label={label} className={styles.themeOptions}>
        {themeOptions.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={themePreference === option.value}
            className={clsx(
              styles.themeOption,
              themePreference === option.value && styles.themeOptionSelected
            )}
            onClick={() => setThemePreference(option.value)}
          >
            {option.icon}
            {t(option.label)}
          </button>
        ))}
      </div>
    </div>
  )
}

/** `reason` 为失败原因的文案 key，展示时按当前语言翻译后填入 `message` 参数。 */
type Status = (TranslationMessage & { error?: boolean; reason?: TranslationKey }) | null

const fontSizeOptions: { value: FontSize; label: TranslationKey; sample: string }[] = [
  { value: 'small', label: 'fontSizeSmall', sample: 'A' },
  { value: 'medium', label: 'fontSizeMedium', sample: 'A' },
  { value: 'large', label: 'fontSizeLarge', sample: 'A' },
  { value: 'xlarge', label: 'fontSizeXLarge', sample: 'A' },
]

const FontSizeSetting = () => {
  const t = useTranslate()
  const fontSize = useSettings((state) => state.fontSize)
  return (
    <div className={styles.theme}>
      {t('settingsFontSize')}
      <div className={styles.fontSizeOptions} role="radiogroup" aria-label={t('settingsFontSize')}>
        {fontSizeOptions.map((option, index) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={fontSize === option.value}
            className={clsx(
              styles.fontSizeOption,
              fontSize === option.value && styles.themeOptionSelected
            )}
            onClick={() => setFontSize(option.value)}
          >
            <span style={{ fontSize: `${13 + index * 2}px` }}>{option.sample}</span>
            {t(option.label)}
          </button>
        ))}
      </div>
      <div className={styles.description}>{t('settingsFontSizeHint')}</div>
    </div>
  )
}

/** 导出失败附带原因：预期的错误用对应文案作原因，其他错误用错误信息。 */
const errorStatus = (key: TranslationKey, error: unknown): Status => ({
  key,
  ...(error instanceof BackupError
    ? { reason: error.key }
    : { params: { message: error instanceof Error ? error.message : String(error) } }),
  error: true,
})

const SettingCell = ({
  label,
  description,
  status,
  action,
  className,
}: {
  label: string
  description?: string
  status: Status
  action: ReactNode
  className?: string
}) => {
  const t = useTranslate()
  return (
    <div className={clsx(styles.cell, styles.row, className)}>
      <div className={styles.text}>
        <div className={styles.label}>{label}</div>
        {status || description ? (
          <div className={clsx(styles.description, status?.error && styles.error)}>
            {status
              ? t(status.key, status.reason ? { message: t(status.reason) } : status.params)
              : description}
          </div>
        ) : null}
      </div>
      {action}
    </div>
  )
}

/** 选文件后先提示覆盖；确认后才检查文件并执行导入，任何错误都提示导入失败。 */
const useHistoryImport = () => {
  const [file, setFile] = useState<File | null>(null)
  const [progress, setProgress] = useState<{ processed: number; total?: number } | null>(null)
  const [status, setStatus] = useState<Status>(null)
  const importing = useRef(false)

  const confirm = async () => {
    if (!file || importing.current) {
      return
    }
    importing.current = true
    setFile(null)
    setProgress({ processed: 0 })
    setStatus(null)
    try {
      const count = await importHistory(file, (processed, total) =>
        setProgress({ processed, total })
      )
      setStatus({ key: count === 1 ? 'historyImportedOne' : 'historyImported', params: { count } })
    } catch {
      setStatus({ key: 'historyImportFailed', error: true })
    } finally {
      importing.current = false
      setProgress(null)
    }
  }

  return {
    file,
    busy: progress !== null,
    progress,
    status,
    select: setFile,
    fail: () => setStatus({ key: 'historyImportFailed', error: true }),
    cancel: () => setFile(null),
    dismiss: () => {
      setFile(null)
      setStatus(null)
    },
    confirm,
  }
}

/** 导入 = 覆盖：用选中文件替换本地全部会话与附件。 */
const ImportHistory = ({
  historyImport,
  disabled,
}: {
  historyImport: ReturnType<typeof useHistoryImport>
  disabled: boolean
}) => {
  const t = useTranslate()
  const inputRef = useRef<HTMLInputElement>(null)
  const { progress } = historyImport

  // 安卓 WebView 的 file input 在部分 ROM 上不弹选择器，改走原生系统选择器。
  const onPickFile = async () => {
    if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('FileAccess')) {
      try {
        const file = await pickDocumentFileAsFile([
          'application/zip',
          'application/x-zip-compressed',
          'application/octet-stream',
        ])
        if (file) {
          historyImport.select(file)
        }
      } catch {
        historyImport.fail()
      }
      return
    }
    inputRef.current?.click()
  }

  return (
    <SettingCell
      className={progress ? styles.importing : undefined}
      label={t('historyImport')}
      description={t('historyImportDescription')}
      status={historyImport.status}
      action={
        <>
          <Button
            variant="outlined"
            size="m"
            className={clsx(styles.cellButton, styles.uploadButton)}
            aria-busy={historyImport.busy}
            aria-label={historyImport.busy ? t('historyImport') : undefined}
            disabled={disabled}
            onClick={() => void onPickFile()}
          >
            {progress ? (
              <IconLoadingOutline16 />
            ) : (
              <>
                <IconUploadOutline14 />
                {t('upload')}
              </>
            )}
          </Button>
          <input
            ref={inputRef}
            type="file"
            accept=".zip,application/zip,application/x-zip-compressed"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) {
                historyImport.select(file)
              }
            }}
          />
          {progress?.total !== undefined && (
            <div className={styles.importProgress}>
              <div
                className={styles.importTrack}
                role="progressbar"
                aria-label={t('historyImport')}
                aria-valuemin={0}
                aria-valuemax={progress.total}
                aria-valuenow={progress.processed}
              >
                <span
                  style={{
                    width: `${progress.total ? (progress.processed / progress.total) * 100 : 0}%`,
                  }}
                />
              </div>
              <span>
                {progress.processed} / {progress.total}
              </span>
            </div>
          )}
        </>
      }
    />
  )
}

/**
 * 全量快照备份/恢复（vc-backup-v1.json）：
 * 导出不含 API Key/Token；导入先校验 Schema，确认后自动本地预备份并原子替换，支持一键撤销上次恢复。
 */
const FullSnapshotBackup = ({ disabled }: { disabled: boolean }) => {
  const inputRef = useRef<HTMLInputElement>(null)
  const busyRef = useRef(false)
  const [busy, setBusy] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [pending, setPending] = useState<{ snapshot: FullSnapshotFile; fileName: string } | null>(
    null
  )
  const [exportDesc, setExportDesc] = useState(
    '包含会话、长期记忆、项目、闪卡、备考计划、自定义技能与非敏感设置（不含 API Key 与附件原件）'
  )
  const [importDesc, setImportDesc] = useState(
    '覆盖本地会话、记忆、闪卡与计划；保留本机 API Key/Token 与已有附件原件，恢复前自动备份'
  )
  const [canUndo, setCanUndo] = useState(false)

  useEffect(() => {
    void hasPreRestoreSnapshot()
      .then(setCanUndo)
      .catch(() => setCanUndo(false))
  }, [])

  const onExport = async () => {
    if (busyRef.current) {
      return
    }
    busyRef.current = true
    setExporting(true)
    try {
      const { name, blob } = await exportFullSnapshot()
      if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('AgentTools')) {
        const saved = await saveBlobToDownloads(name, blob)
        showToast(`全量备份已保存：${saved.path}`)
      } else {
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = name
        link.click()
        setTimeout(() => URL.revokeObjectURL(url), 10_000)
      }
    } catch (error) {
      setExportDesc(`全量备份导出失败：${error instanceof Error ? error.message : String(error)}`)
    } finally {
      busyRef.current = false
      setExporting(false)
    }
  }

  const handleFile = async (file: File) => {
    try {
      const snapshot = await readFullSnapshotFile(file)
      setPending({ snapshot, fileName: file.name || 'vc-backup-v1.json' })
      setImportDesc('覆盖本地会话、记忆、闪卡与计划；保留本机 API Key/Token 与已有附件原件，恢复前自动备份')
    } catch (error) {
      setImportDesc(`备份文件校验未通过（未修改任何数据）：${error instanceof Error ? error.message : String(error)}`)
    }
  }

  const onPickFile = async () => {
    if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('FileAccess')) {
      try {
        const file = await pickDocumentFileAsFile([
          'application/json',
          'text/plain',
          'application/octet-stream',
        ])
        if (file) {
          await handleFile(file)
        }
      } catch (error) {
        setImportDesc(`无法读取所选文件：${error instanceof Error ? error.message : String(error)}`)
      }
      return
    }
    inputRef.current?.click()
  }

  const confirmImport = async () => {
    if (!pending || busyRef.current) {
      return
    }
    busyRef.current = true
    setBusy(true)
    const target = pending
    setPending(null)
    try {
      await importFullSnapshot(target.snapshot)
      setCanUndo(await hasPreRestoreSnapshot())
      setImportDesc(`已恢复「${target.fileName}」中的数据；本机 API Key 保持不变，如需还原可点下方撤销恢复。`)
      showToast('全量快照恢复完成')
    } catch (error) {
      setImportDesc(`恢复失败：${error instanceof Error ? error.message : String(error)}`)
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const onUndo = async () => {
    if (busyRef.current) {
      return
    }
    busyRef.current = true
    setBusy(true)
    try {
      await undoLastFullSnapshotRestore()
      setImportDesc('已撤销上次恢复，本地数据已回到恢复前状态。')
      showToast('已撤销上次全量恢复')
    } catch (error) {
      setImportDesc(`撤销恢复失败：${error instanceof Error ? error.message : String(error)}`)
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const summary = pending ? summarizeFullSnapshot(pending.snapshot) : null
  const isBusy = busy || exporting

  return (
    <>
      <SettingCell
        label="导出全量备份"
        description={exportDesc}
        status={null}
        action={
          <Button
            variant="outlined"
            size="m"
            className={styles.cellButton}
            aria-busy={exporting}
            disabled={disabled || isBusy}
            onClick={() => void onExport()}
          >
            {exporting ? <IconLoadingOutline16 /> : <IconDownloadOutline16 />}
            {exporting ? '导出中' : '导出 JSON'}
          </Button>
        }
      />
      <SettingCell
        label="恢复全量备份"
        description={importDesc}
        status={null}
        action={
          <div className={styles.locationSelectors}>
            {canUndo ? (
              <Button
                variant="outlined"
                size="m"
                disabled={disabled || isBusy}
                onClick={() => void onUndo()}
              >
                撤销上次恢复
              </Button>
            ) : null}
            <Button
              variant="outlined"
              size="m"
              className={clsx(styles.cellButton, styles.uploadButton)}
              aria-busy={busy}
              disabled={disabled || isBusy}
              onClick={() => void onPickFile()}
            >
              {busy ? <IconLoadingOutline16 /> : <IconUploadOutline14 />}
              {busy ? '恢复中' : '选择备份'}
            </Button>
          </div>
        }
      />
      <input
        ref={inputRef}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) {
            void handleFile(file)
          }
        }}
      />
      {pending && summary ? (
        <Modal
          title="确认恢复全量备份？"
          className={styles.importConfirm}
          onClose={() => {
            if (!busy) {
              setPending(null)
            }
          }}
          footer={
            <div className={styles.deleteActions} aria-busy={busy}>
              <Button variant="outlined" size="m" autoFocus disabled={busy} onClick={() => setPending(null)}>
                取消
              </Button>
              <Button
                variant="dangerOutlined"
                size="m"
                disabled={busy}
                onClick={() => void confirmImport()}
              >
                {busy ? '恢复中…' : '确认恢复'}
              </Button>
            </div>
          }
        >
          <div className={styles.importConfirmText}>
            <div>文件：{pending.fileName}</div>
            <div>导出时间：{new Date(summary.exportedAt).toLocaleString('zh-CN')}</div>
            <div>
              内容：{summary.sessionCount} 个会话（{summary.messageCount} 条消息）、{summary.memoryCount}{' '}
              条长期记忆、{summary.projectCount} 个项目、{summary.flashcardCount} 张闪卡、
              {summary.planCount} 份备考计划、{summary.customSkillCount} 个自定义技能。
            </div>
            <div>
              恢复会替换本地现有会话、项目、长期记忆、闪卡与备考计划，并应用快照中的非敏感设置与自定义技能。本机已保存的
              API Key / Token 与图片附件原件不会被清除。恢复前会自动保存一份本地预备份，可在恢复后点击「撤销上次恢复」还原。
            </div>
          </div>
        </Modal>
      ) : null}
    </>
  )
}

/** 将全部会话及图片导出为 ZIP 文件并下载 */
const ExportHistory = ({ disabled }: { disabled: boolean }) => {
  const t = useTranslate()
  const empty = useChatStore((state) => state.sessions.length === 0)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<Status>(null)

  const onExport = async () => {
    setBusy(true)
    setStatus(null)
    try {
      const { name, blob } = await exportHistory()
      if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('AgentTools')) {
        // 安卓 WebView 不处理 blob 下载，必须由原生侧写到系统 Download 目录。
        const saved = await saveBlobToDownloads(name, blob)
        showToast(`已导出到下载文件夹：${saved.path}`)
      } else {
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = name
        link.click()
        setTimeout(() => URL.revokeObjectURL(url), 10_000)
      }
    } catch (error) {
      setStatus(errorStatus('historyExportFailed', error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingCell
      label={t('exportAllLabel')}
      description={t('historyExportDescription')}
      status={status}
      action={
        <Button
          variant="outlined"
          size="m"
          className={styles.cellButton}
          disabled={disabled || busy || empty}
          onClick={() => void onExport()}
        >
          <IconDownloadOutline16 />
          {t('exportAllDownload')}
        </Button>
      }
    />
  )
}
