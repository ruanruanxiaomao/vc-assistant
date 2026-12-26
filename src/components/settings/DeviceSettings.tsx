import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  setSystemAccessEnabled,
  setSystemAppsEnabled,
  setSystemFilesEnabled,
  setScreenVisionEnabled,
  setScreenVisionProfileId,
  setSystemAutomationEnabled,
  setSystemPhoneFilesEnabled,
  setSystemShellEnabled,
  useSettings,
} from '../../services/settings.js'
import {
  clearAutomationAudit,
  listAutomationAudit,
  type AutomationAuditRecord,
} from '../../services/systemAccess/automationAudit.js'
import {
  automationAvailable,
  getAutomationStatus,
  openAccessibilitySettings,
  type AutomationStatus,
} from '../../services/systemAccess/automation.js'
import {
  clearShellAudit,
  listShellAudit,
  type ShellAuditRecord,
} from '../../services/systemAccess/shellAudit.js'
import {
  getShellStatus,
  requestShellPermission,
  shellAvailable,
  type ShellStatus,
} from '../../services/systemAccess/shell.js'
import { getDeviceStatus, listInstalledApps } from '../../services/systemAccess/device.js'
import {
  clearAuthorizedFiles,
  importAuthorizedFiles,
  listAuthorizedFiles,
} from '../../services/systemAccess/files.js'
import type {
  AuthorizedFile,
  DeviceStatus,
  InstalledApp,
} from '../../services/systemAccess/types.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { PhoneStoragePanel } from '../systemAccess/PhoneStoragePanel.js'
import { AgentTools } from '../../services/agent/agentToolsPlugin.js'
import { onKyVocabSynced, openKyApp } from '../../services/bridge/localAiServer.js'
import shared from './SettingsShared.module.css'
import styles from './DeviceSettings.module.css'

const formatBytes = (bytes: number) => {
  if (bytes >= 1024 ** 3) {
    return `${(bytes / 1024 ** 3).toFixed(1)} GB`
  }
  if (bytes >= 1024 ** 2) {
    return `${(bytes / 1024 ** 2).toFixed(0)} MB`
  }
  return `${Math.max(0, Math.round(bytes / 1024))} KB`
}

export const DeviceSettings = () => {
  const t = useTranslate()
  const enabled = useSettings((state) => state.systemAccessEnabled)
  const appsEnabled = useSettings((state) => state.systemAppsEnabled)
  const filesEnabled = useSettings((state) => state.systemFilesEnabled)
  const phoneFilesEnabled = useSettings((state) => state.systemPhoneFilesEnabled)
  const shellEnabled = useSettings((state) => state.systemShellEnabled)
  const [shellStatus, setShellStatus] = useState<ShellStatus | null>(null)
  const [shellBusy, setShellBusy] = useState(false)
  const [shellAudit, setShellAudit] = useState<ShellAuditRecord[]>(() => listShellAudit())
  const automationEnabled = useSettings((state) => state.systemAutomationEnabled)
  const [automationStatus, setAutomationStatus] = useState<AutomationStatus | null>(null)
  const [automationAudit, setAutomationAudit] = useState<AutomationAuditRecord[]>(() =>
    listAutomationAudit()
  )
  const screenVisionEnabled = useSettings((state) => state.screenVisionEnabled)
  const screenVisionProfileId = useSettings((state) => state.screenVisionProfileId)
  const modelProfiles = useSettings((state) => state.modelProfiles)
  const [status, setStatus] = useState<DeviceStatus | null>(null)
  const [apps, setApps] = useState<InstalledApp[]>([])
  const [files, setFiles] = useState<AuthorizedFile[]>(() => listAuthorizedFiles())
  const [busy, setBusy] = useState(false)
  const [clearAuthorizedPrompt, setClearAuthorizedPrompt] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const [kyVocabMeta, setKyVocabMeta] = useState<{
    dictVersion: string
    wordCount: number
    trackedCount: number
    stateSyncedAt: string
  } | null>(null)
  const isCurrentKyDict = Boolean(kyVocabMeta && /^ky-vocab-v[23]/.test(kyVocabMeta.dictVersion))

  useEffect(() => {
    let active = true
    const loadMeta = async () => {
      try {
        const file = await AgentTools.readFile({
          path: 'imports/ky-next/vocab_meta.json',
          maxBytes: 65_536,
        })
        const parsed = JSON.parse(file.content) as Record<string, unknown>
        if (!active) {
          return
        }
        setKyVocabMeta({
          dictVersion: typeof parsed.dictVersion === 'string' ? parsed.dictVersion : '',
          wordCount: typeof parsed.wordCount === 'number' ? parsed.wordCount : 0,
          trackedCount: typeof parsed.trackedCount === 'number' ? parsed.trackedCount : 0,
          stateSyncedAt: typeof parsed.stateSyncedAt === 'string' ? parsed.stateSyncedAt : '',
        })
      } catch {
        if (active) {
          setKyVocabMeta(null)
        }
      }
    }
    void loadMeta()
    let removeListener: (() => void) | undefined
    void onKyVocabSynced(() => void loadMeta()).then((cleanup) => {
      if (active) {
        removeListener = cleanup
      } else {
        cleanup()
      }
    })
    return () => {
      active = false
      removeListener?.()
    }
  }, [])

  const refreshFiles = useCallback(() => setFiles(listAuthorizedFiles()), [])
  const refreshStatus = useCallback(async () => {
    if (!enabled) {
      return
    }
    setBusy(true)
    try {
      setStatus(await getDeviceStatus())
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }, [enabled])
  const refreshApps = useCallback(async () => {
    if (!enabled || !appsEnabled) {
      return
    }
    setBusy(true)
    try {
      setApps(await listInstalledApps())
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }, [enabled, appsEnabled])

  useEffect(() => {
    refreshFiles()
    window.addEventListener('system-files-updated', refreshFiles)
    return () => window.removeEventListener('system-files-updated', refreshFiles)
  }, [refreshFiles])
  useEffect(() => {
    if (enabled) {
      void refreshStatus()
    }
  }, [enabled, refreshStatus])
  useEffect(() => {
    if (enabled && appsEnabled) {
      void refreshApps()
    }
  }, [enabled, appsEnabled, refreshApps])

  const refreshShellStatus = useCallback(async () => {
    setShellAudit(listShellAudit())
    if (!shellAvailable()) {
      setShellStatus(null)
      return
    }
    try {
      setShellStatus(await getShellStatus())
    } catch {
      setShellStatus(null)
    }
  }, [])
  useEffect(() => {
    void refreshShellStatus()
  }, [refreshShellStatus, shellEnabled])
  const refreshAutomationStatus = useCallback(async () => {
    setAutomationAudit(listAutomationAudit())
    if (!automationAvailable()) {
      setAutomationStatus(null)
      return
    }
    try {
      setAutomationStatus(await getAutomationStatus())
    } catch {
      setAutomationStatus(null)
    }
  }, [])
  useEffect(() => {
    void refreshAutomationStatus()
  }, [refreshAutomationStatus, automationEnabled])
  const openAutomationSettings = async () => {
    try {
      await openAccessibilitySettings()
      showToast('已打开系统无障碍设置，请允许 VC-assistant 无障碍服务后返回本页')
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error))
    }
  }
  const authorizeShell = async () => {
    setShellBusy(true)
    try {
      const granted = await requestShellPermission()
      await refreshShellStatus()
      showToast(granted ? '已授权系统命令' : '未获得 Shizuku 授权，系统命令不可用')
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error))
    } finally {
      setShellBusy(false)
    }
  }

  return (
    <section className={shared.card} aria-labelledby="device-settings-title">
      <header className={shared.header}>
        <div>
          <h2 id="device-settings-title">设备与权限</h2>
          <p>由你决定 AI 能看见什么。默认关闭，不读取短信、联系人、通知或其他应用数据。</p>
        </div>
        <label className={shared.switch}>
          <input
            type="checkbox"
            checked={enabled}
            onChange={(event) => setSystemAccessEnabled(event.target.checked)}
          />
          允许设备访问
        </label>
      </header>

      <div className={shared.notice}>
        只有在 Agent
        模式、能力模式设为「完整权限」且对应开关开启时，AI
        才能调用本页设备工具。工具结果会发送到当前配置的模型 API；关闭后不再提供工具，但已发送内容无法撤回，已导入文件也不会自动删除。
      </div>

      <div className={shared.block}>
        <div className={shared.blockHeading}>
          <div>
            <h3>KY 词库同步状态</h3>
            <p>
              {kyVocabMeta
                ? `KY 词库已同步 · ${kyVocabMeta.wordCount} 词 · 已追踪 ${kyVocabMeta.trackedCount} 词 · 版本 ${
                    isCurrentKyDict
                      ? kyVocabMeta.dictVersion.startsWith('ky-vocab-v3')
                        ? 'v3'
                        : 'v2'
                      : '旧版 v1（建议重同步）'
                  } · ${kyVocabMeta.stateSyncedAt ? new Date(kyVocabMeta.stateSyncedAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : '同步时间未知'}`
                : '尚未收到 KY 词库快照；在 KY 词库记忆页点击「同步词库到 VC」即可连接。'}
            </p>
          </div>
          {!isCurrentKyDict && (
            <Button
              variant="outlined"
              size="s"
              onClick={() => void openKyApp({ route: '#/vocab' })}
            >
              打开 KY 同步
            </Button>
          )}
        </div>
      </div>

      <div className={styles.groupTitle}>设备信息</div>

      <div className={shared.block}>
        <div className={shared.blockHeading}>
          <div>
            <h3>设备状态</h3>
            <p>机型、系统版本、内存、存储、电量和网络类型。</p>
          </div>
          <Button
            variant="outlined"
            size="s"
            disabled={!enabled || busy}
            onClick={() => void refreshStatus()}
          >
            刷新
          </Button>
        </div>
        {status ? (
          <div className={styles.statusGrid}>
            <span>
              设备
              <strong>
                {status.manufacturer} {status.model}
              </strong>
            </span>
            <span>
              系统
              <strong>
                Android {status.androidVersion} · API {status.sdkInt}
              </strong>
            </span>
            <span>
              内存
              <strong>
                {formatBytes(status.availableMemoryBytes)} / {formatBytes(status.totalMemoryBytes)}{' '}
                可用
              </strong>
            </span>
            <span>
              内部存储
              <strong>
                {formatBytes(status.availableStorageBytes)} /{' '}
                {formatBytes(status.totalStorageBytes)} 可用
              </strong>
            </span>
            <span>
              电量
              <strong>
                {status.batteryLevel === null
                  ? '不可用'
                  : `${status.batteryLevel}%${status.batteryCharging ? ' · 充电中' : ''}`}
              </strong>
            </span>
            <span>
              网络<strong>{status.networkType}</strong>
            </span>
          </div>
        ) : (
          <div className={shared.empty}>
            {enabled ? '开启后点击刷新读取设备状态。' : '设备访问已关闭。'}
          </div>
        )}
      </div>

      <div className={shared.block}>
        <div className={shared.blockHeading}>
          <div>
            <h3>已安装应用</h3>
            <p>只提供应用名称、包名、版本和系统/可启动标记，不读取应用内容。</p>
          </div>
          <label className={shared.switch}>
            <input
              type="checkbox"
              checked={appsEnabled}
              disabled={!enabled}
              onChange={(event) => setSystemAppsEnabled(event.target.checked)}
            />
            允许查看
          </label>
        </div>
        {appsEnabled && enabled ? (
          <>
            <div className={styles.count}>
              已读取 {apps.length} 个应用
              {apps.length
                ? ` · ${apps
                    .slice(0, 8)
                    .map((app) => app.label)
                    .join('、')}`
                : ''}
            </div>
            <Button variant="outlined" size="s" disabled={busy} onClick={() => void refreshApps()}>
              刷新应用列表
            </Button>
          </>
        ) : (
          <div className={shared.empty}>未授权。AI 看不到已安装应用列表。</div>
        )}
      </div>

      <div className={styles.groupTitle}>文件授权</div>

      <div className={shared.block}>
        <div className={shared.blockHeading}>
          <div>
            <h3>授权文件</h3>
            <p>
              从本地选择文本或 PDF / Word / Excel / PowerPoint / EPUB 文档，在本机保存副本并提取文本。文件在知识库的
              system-files/ 目录查看和移除，不再在设置里重复维护列表。
            </p>
          </div>
          <label className={shared.switch}>
            <input
              type="checkbox"
              checked={filesEnabled}
              disabled={!enabled}
              onChange={(event) => setSystemFilesEnabled(event.target.checked)}
            />
            允许读取
          </label>
        </div>
        <div className={styles.actions}>
          <Button
            variant="outlined"
            size="s"
            disabled={!enabled || !filesEnabled || busy}
            onClick={() => fileRef.current?.click()}
          >
            选择并授权文件
          </Button>
          {files.length > 0 ? (
            <Button
              variant="dangerOutlined"
              size="s"
              disabled={busy}
              onClick={() => setClearAuthorizedPrompt(true)}
            >
              清空全部授权文件
            </Button>
          ) : null}
        </div>
        <input
          ref={fileRef}
          hidden
          type="file"
          multiple
          accept=".txt,.md,.json,.csv,.tsv,.log,.xml,.yaml,.yml,.js,.ts,.tsx,.py,.java,.kt,.html,.css,.pdf,.docx,.xlsx,.xls,.pptx,.epub,text/*,application/json,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/epub+zip"
          onChange={async (event) => {
            const selected = Array.from(event.currentTarget.files ?? [])
            event.currentTarget.value = ''
            if (selected.length === 0) {
              return
            }
            setBusy(true)
            try {
              const result = await importAuthorizedFiles(selected)
              refreshFiles()
              showToast(
                `已授权 ${result.imported.length} 个文件${result.skipped.length ? `；跳过：${result.skipped.join('、')}` : ''}`
              )
            } catch (error) {
              showToast(error instanceof Error ? error.message : String(error))
            } finally {
              setBusy(false)
            }
          }}
        />
        <div className={shared.empty}>
          {files.length === 0
            ? '还没有授权文件。'
            : `已授权 ${files.length} 个文件，共约 ${formatBytes(files.reduce((sum, file) => sum + file.size, 0))}；可在知识库的 system-files/ 中查看或移除。`}
        </div>
      </div>

      <div className={shared.block}>
        <div className={shared.blockHeading}>
          <div>
            <h3>手机存储</h3>
            <p>
              授权所有文件访问后可浏览共享存储、分析空间占用并清理文件；删除先进入应用回收站，可撤销。
            </p>
          </div>
          <label className={shared.switch}>
            <input
              type="checkbox"
              checked={phoneFilesEnabled}
              disabled={!enabled}
              onChange={(event) => setSystemPhoneFilesEnabled(event.target.checked)}
            />
            允许读写
          </label>
        </div>
        <PhoneStoragePanel />
      </div>

      <div className={styles.groupTitle}>自动化能力</div>

      <div className={shared.block}>
        <div className={shared.blockHeading}>
          <div>
            <h3>系统命令（Shizuku）</h3>
            <p>
              AI 可通过 Shizuku 运行允许列表内的系统命令（如 dumpsys、pm
              list），每次执行前都会先请你确认，执行记录会保留在本机审计列表里。需要设备上已安装并启动
              Shizuku（重启平板后需重新启动）。
            </p>
          </div>
          <label className={shared.switch}>
            <input
              type="checkbox"
              checked={shellEnabled}
              disabled={!enabled}
              onChange={(event) => setSystemShellEnabled(event.target.checked)}
            />
            允许命令
          </label>
        </div>
        <div className={styles.fileList}>
          <div className={shared.file}>
            <div>
              <strong>Shizuku 状态</strong>
              <span>
                {!shellAvailable()
                  ? '仅 Android App 可用。'
                  : shellStatus === null
                    ? '检测中…'
                    : !shellStatus.available
                      ? 'Shizuku 未运行，请先在 Shizuku 应用里启动服务。'
                      : shellStatus.granted
                        ? '正在运行且已授权。'
                        : '正在运行，尚未授权本应用。'}
              </span>
            </div>
            <Button
              variant="outlined"
              size="s"
              disabled={
                shellBusy || !shellAvailable() || !shellStatus?.available || shellStatus.granted
              }
              onClick={() => void authorizeShell()}
            >
              {shellBusy ? '等待授权…' : '授权系统命令'}
            </Button>
          </div>
          {shellAudit.length === 0 ? (
            <div className={shared.empty}>暂无系统命令执行记录（只保留最近 30 天）。</div>
          ) : (
            <>
              <div className={shared.file}>
                <div>
                  <strong>执行记录（最近 30 天，最多 100 条）</strong>
                </div>
                <Button
                  variant="outlined"
                  size="s"
                  onClick={() => {
                    clearShellAudit()
                    setShellAudit([])
                    showToast('系统命令记录已清空')
                  }}
                >
                  清空记录
                </Button>
              </div>
              {shellAudit.slice(0, 5).map((record) => (
                <div className={shared.file} key={record.id}>
                  <div>
                    <strong>{record.command}</strong>
                    <span>
                      {new Date(record.at).toLocaleString()} · 退出码 {record.exitCode}
                      {record.timedOut ? ' · 超时终止' : ''}
                    </span>
                  </div>
                </div>
              ))}
            </>
          )}
        </div>
      </div>

      <div className={shared.block}>
        <div className={shared.blockHeading}>
          <div>
            <h3>无障碍自动化</h3>
            <p>
              AI
              可读取屏幕并点击、输入、滚动其他应用界面，跳转后无需切回本软件确认；屏幕顶部悬浮窗会实时显示当前步骤并可随时点停止。涉及转账、支付、密码、验证码的界面会自动停止操作并提醒你本人完成。需要先在系统设置中允许
              VC-assistant 无障碍服务。
            </p>
          </div>
          <label className={shared.switch}>
            <input
              type="checkbox"
              checked={automationEnabled}
              disabled={!enabled}
              onChange={(event) => setSystemAutomationEnabled(event.target.checked)}
            />
            允许自动化
          </label>
        </div>
        <div className={styles.fileList}>
          <div className={shared.file}>
            <div>
              <strong>无障碍服务状态</strong>
              <span>
                {!automationAvailable()
                  ? '仅 Android App 可用。'
                  : automationStatus === null
                    ? '检测中…'
                    : automationStatus.enabled
                      ? `已启用（当前界面：${automationStatus.packageName || '未知'}）`
                      : '未启用，请打开系统无障碍设置后允许 VC-assistant。'}
              </span>
            </div>
            <Button
              variant="outlined"
              size="s"
              disabled={!automationAvailable() || automationStatus?.enabled}
              onClick={() => void openAutomationSettings()}
            >
              打开系统无障碍设置
            </Button>
          </div>
          <div className={shared.file}>
            <div>
              <strong>识图模型（视觉）</strong>
              <span>
                看屏幕截图用哪个模型档案；留空跟随当前档案。选支持图片输入的模型，视觉不可用时会明确提醒更换，不会自动降级本地
                OCR。
              </span>
            </div>
            <select
              className={styles.visionSelect}
              value={screenVisionProfileId}
              disabled={!screenVisionEnabled}
              onChange={(event) => setScreenVisionProfileId(event.target.value)}
              aria-label="识图模型档案"
            >
              <option value="">跟随当前模型档案</option>
              {modelProfiles.map((profile) => (
                <option key={profile.id} value={profile.id}>
                  {profile.name}（{profile.model}）
                </option>
              ))}
            </select>
          </div>
          <div className={shared.file}>
            <div>
              <strong>启用视觉识图</strong>
              <span>关闭后 see_screen 直接失败并提示开启，不会改用本地 OCR 猜测屏幕内容。</span>
            </div>
            <label className={shared.switch}>
              <input
                type="checkbox"
                checked={screenVisionEnabled}
                disabled={!enabled}
                onChange={(event) => setScreenVisionEnabled(event.target.checked)}
              />
              启用
            </label>
          </div>
          {automationAudit.length === 0 ? (
            <div className={shared.empty}>暂无无障碍操作记录（只保留最近 30 天）。</div>
          ) : (
            <>
              <div className={shared.file}>
                <div>
                  <strong>操作记录（最近 30 天，最多 100 条）</strong>
                </div>
                <Button
                  variant="outlined"
                  size="s"
                  onClick={() => {
                    clearAutomationAudit()
                    setAutomationAudit([])
                    showToast('无障碍操作记录已清空')
                  }}
                >
                  清空记录
                </Button>
              </div>
              {automationAudit.slice(0, 5).map((record) => (
                <div className={shared.file} key={record.id}>
                  <div>
                    <strong>
                      {record.op} · {record.target}
                    </strong>
                    <span>
                      {new Date(record.at).toLocaleString()} ·{' '}
                      {record.outcome === 'blocked'
                        ? '已拦截（敏感界面，已提醒用户）'
                        : record.outcome === 'sensitive'
                          ? '敏感页读取（已提醒用户）'
                          : record.outcome === 'failed'
                            ? '失败（视觉不可用）'
                            : record.outcome === 'stopped'
                              ? '用户停止'
                              : '已执行'}
                    </span>
                  </div>
                </div>
              ))}
            </>
          )}
        </div>
      </div>

      {clearAuthorizedPrompt ? (
        <Modal
          title="清空授权文件"
          onClose={() => setClearAuthorizedPrompt(false)}
          footer={
            <>
              <Button variant="outlined" onClick={() => setClearAuthorizedPrompt(false)}>
                {t('cancel')}
              </Button>
              <Button
                variant="danger"
                onClick={async () => {
                  await clearAuthorizedFiles()
                  refreshFiles()
                  setClearAuthorizedPrompt(false)
                  showToast('全部授权文件、提取文本和授权记录已移除')
                }}
              >
                确认清空
              </Button>
            </>
          }
        >
          将删除所有授权文件的应用内副本、提取文本和授权记录，AI 将无法再读取。
        </Modal>
      ) : null}
    </section>
  )
}
