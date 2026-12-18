import { useCallback, useEffect, useState } from 'react'
import clsx from 'clsx'
import {
  chooseWorkspaceMount,
  listWorkspaceMounts,
  mountsAvailable,
  removeWorkspaceMount,
  type WorkspaceMount,
  type WorkspaceMountStatus,
} from '../../services/workspaceMounts.js'
import { Button } from '../base/Button.js'
import { showToast } from '../base/toastState.js'
import styles from './WorkspaceMountsPanel.module.css'

const statusLabel: Record<WorkspaceMountStatus, string> = {
  ok: '只读 · 可用',
  revoked: '授权已失效',
  unavailable: '文件夹不可用',
}

const textOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** 项目级手机文件夹挂载管理：系统授权列表 + 项目绑定；文件夹始终只读。 */
export const WorkspaceMountsPanel = ({
  boundIds,
  onBindChange,
  disabled = false,
}: {
  boundIds: string[]
  onBindChange: (mountIds: string[]) => void
  disabled?: boolean
}) => {
  const [mounts, setMounts] = useState<WorkspaceMount[]>([])
  const [loaded, setLoaded] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [pendingRemoveId, setPendingRemoveId] = useState<string | null>(null)
  const locked = disabled || busy !== null
  const available = mountsAvailable()

  const refreshMounts = useCallback(async () => {
    if (!mountsAvailable()) {
      setMounts([])
      setLoaded(true)
      return
    }
    setLoading(true)
    setError('')
    try {
      setMounts(await listWorkspaceMounts())
      setLoaded(true)
    } catch (refreshError) {
      setError(textOf(refreshError))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refreshMounts()
  }, [refreshMounts])

  // 系统授权已被移除后，清掉项目里失效的引用。
  useEffect(() => {
    if (!loaded || loading || error) {
      return
    }
    const known = new Set(mounts.map((mount) => mount.id))
    const next = boundIds.filter((id) => known.has(id))
    if (next.length !== boundIds.length) {
      onBindChange(next)
    }
  }, [loaded, loading, error, mounts, boundIds, onBindChange])

  const addMount = async () => {
    if (locked) {
      return
    }
    setBusy('add')
    try {
      const result = await chooseWorkspaceMount()
      if (result.cancelled) {
        return
      }
      await refreshMounts()
      if (!boundIds.includes(result.mount.id)) {
        onBindChange([...boundIds, result.mount.id])
      }
      showToast(`已绑定手机文件夹「${result.mount.name}」（只读）`)
    } catch (addError) {
      showToast(`添加手机文件夹失败：${textOf(addError)}`)
    } finally {
      setBusy(null)
    }
  }

  const reauthMount = async (mount: WorkspaceMount) => {
    if (locked) {
      return
    }
    setBusy(`reauth:${mount.id}`)
    try {
      const result = await chooseWorkspaceMount(mount.id)
      if (result.cancelled) {
        return
      }
      const wasBound = boundIds.includes(mount.id)
      await refreshMounts()
      if (wasBound) {
        onBindChange(boundIds.map((id) => (id === mount.id ? result.mount.id : id)))
      }
      showToast(`已重新选择「${result.mount.name}」（只读）`)
    } catch (reauthError) {
      showToast(`重新选择失败：${textOf(reauthError)}`)
    } finally {
      setBusy(null)
    }
  }

  const removeAuthorization = async (mount: WorkspaceMount) => {
    if (locked) {
      return
    }
    if (pendingRemoveId !== mount.id) {
      setPendingRemoveId(mount.id)
      return
    }
    setBusy(`remove:${mount.id}`)
    try {
      await removeWorkspaceMount(mount.id)
      setPendingRemoveId(null)
      await refreshMounts()
      onBindChange(boundIds.filter((id) => id !== mount.id))
      showToast(`已移除「${mount.name}」的系统授权`)
    } catch (removeError) {
      showToast(`移除授权失败：${textOf(removeError)}`)
    } finally {
      setBusy(null)
    }
  }

  const toggleMount = (mount: WorkspaceMount) => {
    if (locked) {
      return
    }
    const checked = boundIds.includes(mount.id)
    if (!checked && mount.status !== 'ok') {
      showToast('该文件夹授权不可用，请先点「重新选择」')
      return
    }
    onBindChange(
      checked ? boundIds.filter((id) => id !== mount.id) : [...boundIds, mount.id]
    )
  }

  return (
    <div className={styles.panel}>
      <div className={styles.explanation}>
        项目可同时挂载多个手机文件夹（只读），项目内所有会话共享；不会写入、删除或移动手机文件，也不会获得其他目录的访问权限。已授权的文件夹会保留在列表中，方便其他项目或后续复用。
      </div>

      {!available ? (
        <div className={styles.notice}>手机文件夹挂载仅在 Android App 中可用。</div>
      ) : error ? (
        <div className={styles.error} role="alert">
          <span>无法读取手机文件夹授权：{error}</span>
          <button type="button" onClick={() => void refreshMounts()}>
            重试
          </button>
        </div>
      ) : loading && !loaded ? (
        <div className={styles.empty}>正在读取手机文件夹授权…</div>
      ) : mounts.length === 0 ? (
        <div className={styles.empty}>
          还没有授权的手机文件夹。点击下方“添加手机文件夹”，通过系统选择器选择一个文件夹；授权会保留在列表中。
        </div>
      ) : (
        <div className={styles.list}>
          {mounts.map((mount) => {
            const checked = boundIds.includes(mount.id)
            const ok = mount.status === 'ok'
            const removeBusy = busy === `remove:${mount.id}`
            const reauthBusy = busy === `reauth:${mount.id}`
            return (
              <div key={mount.id} className={styles.item}>
                <div className={styles.identity}>
                  <div className={styles.nameRow}>
                    <strong className={styles.name}>{mount.name}</strong>
                    <span className={clsx(styles.status, !ok && styles.statusBad)}>
                      {statusLabel[mount.status]}
                    </span>
                  </div>
                  <code className={styles.path}>phone-folders/{mount.id}</code>
                </div>
                <div className={styles.actions}>
                  <label className={styles.check}>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={locked || (!ok && !checked)}
                      onChange={() => toggleMount(mount)}
                    />
                    项目可用
                  </label>
                  <div className={styles.rowButtons}>
                    {!ok ? (
                      <Button
                        variant="outlined"
                        size="s"
                        disabled={locked}
                        onClick={() => void reauthMount(mount)}
                      >
                        {reauthBusy ? '正在选择…' : '重新选择'}
                      </Button>
                    ) : null}
                    <Button
                      variant={pendingRemoveId === mount.id ? 'danger' : 'outlined'}
                      size="s"
                      disabled={locked}
                      onClick={() => void removeAuthorization(mount)}
                    >
                      {removeBusy
                        ? '正在移除…'
                        : pendingRemoveId === mount.id
                          ? '确认移除授权'
                          : '移除授权'}
                    </Button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <div className={styles.footer}>
        <Button
          variant="outlined"
          size="s"
          disabled={!available || locked}
          onClick={() => void addMount()}
        >
          {busy === 'add' ? '正在选择…' : '添加手机文件夹'}
        </Button>
      </div>

      <div className={styles.hint}>
        Android 系统可能不允许选择内部存储根目录、Download 根目录或 Android/data；请选择其中的子文件夹。文件夹被移动、删除或系统清理授权后，状态会变为失效，点“重新选择”即可恢复。移除授权不会删除手机文件。
      </div>
    </div>
  )
}
