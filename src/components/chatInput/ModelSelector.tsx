import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import clsx from 'clsx'
import {
  IconCheckOutline16,
  IconChevronDownOutline14,
  IconClawd64,
  IconSettingsOutline16,
} from '../base/icons.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { showToast } from '../base/toastState.js'
import {
  profileDifficultyLabel,
  setActiveModel,
  setMcpModel,
  useSettings,
} from '../../services/settings.js'
import { resolveMcpModelAvailability } from '../../services/mcp/model.js'
import styles from './ModelSelector.module.css'

export const ModelSelector = ({ compact = false }: { compact?: boolean } = {}) => {
  const profiles = useSettings((state) => state.modelProfiles)
  const activeId = useSettings((state) => state.activeModelId)
  const apiProtocol = useSettings((state) => state.apiProtocol)
  const mcpModel = useSettings((state) => state.mcpModel)
  const mcpEnabled = useSettings((state) => state.mcpEnabled)
  const mcpServers = useSettings((state) => state.mcpServers)
  const active = profiles.find((profile) => profile.id === activeId) ?? profiles[0]
  const mcpActive = Boolean(mcpModel)
  const mcpUnavailable =
    mcpModel !== null &&
    resolveMcpModelAvailability(mcpModel, mcpEnabled, mcpServers).status === 'disabled'
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState<{ left: number; top: number; maxHeight: number } | null>(
    null
  )

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current
    if (!trigger) {
      return
    }
    const rect = trigger.getBoundingClientRect()
    const width = Math.min(300, window.innerWidth - 24)
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12))
    const desired = Math.min(420, 80 + profiles.length * 54 + 52)
    const above = rect.top - 12
    const below = window.innerHeight - rect.bottom - 12
    const openAbove = above >= desired || above >= below
    const height = Math.max(160, Math.min(desired, openAbove ? above : below))
    const top = openAbove ? Math.max(12, rect.top - height - 8) : rect.bottom + 8
    setPosition({ left, top, maxHeight: height })
  }, [profiles.length])

  const toggle = () => {
    if (open) {
      setOpen(false)
      return
    }
    updatePosition()
    setOpen(true)
  }

  useLayoutEffect(() => {
    if (!open) {
      return
    }
    updatePosition()
    const onResize = () => updatePosition()
    window.addEventListener('resize', onResize)
    window.addEventListener('scroll', onResize, true)
    return () => {
      window.removeEventListener('resize', onResize)
      window.removeEventListener('scroll', onResize, true)
    }
  }, [open, updatePosition])

  useEffect(() => {
    if (!open) {
      return
    }
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target
      if (!(target instanceof Node)) {
        return
      }
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return
      }
      setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  if (!active) {
    return null
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={clsx(styles.trigger, compact && styles.compactTrigger)}
        aria-haspopup="listbox"
        aria-expanded={open}
        data-open={open}
        onClick={toggle}
      >
        <span className={styles.brandIcon}>
          <IconClawd64 />
        </span>
        <span className={styles.text}>
          <span className={styles.name}>
            {mcpActive ? mcpModel?.modelName : active.name || active.model}
          </span>
          <span className={styles.meta}>
            {mcpActive
              ? mcpUnavailable
                ? 'MCP · 不可用（MCP 已关闭或服务器停用）'
                : 'MCP · 电脑端模型'
              : profileDifficultyLabel(active.difficulty)}
          </span>
        </span>
        <span className={styles.chevron}>
          <IconChevronDownOutline14 />
        </span>
      </button>
      {open && position
        ? createPortal(
            <div
              ref={menuRef}
              className={styles.menu}
              role="listbox"
              style={{ left: position.left, top: position.top, maxHeight: position.maxHeight }}
            >
              <div className={styles.menuTitle}>选择模型与协议</div>
              <div className={styles.options}>
                {mcpActive && mcpModel ? (
                  <button
                    type="button"
                    role="option"
                    aria-selected
                    className={clsx(styles.option, styles.selected)}
                    onClick={() => {
                      setOpen(false)
                      openSettings('mcp')
                    }}
                  >
                    <span className={styles.optionText}>
                      <span className={styles.optionName}>{mcpModel.modelName}</span>
                      <span className={styles.optionMeta}>
                        {mcpUnavailable
                          ? 'MCP 模型 · 当前不可用（MCP 已关闭或服务器停用）'
                          : 'MCP 模型 · 由电脑端 MCP 服务器提供'}
                      </span>
                      <span className={styles.optionBadge}>MCP</span>
                    </span>
                    <IconCheckOutline16 />
                  </button>
                ) : null}
                {profiles.map((profile) => {
                  const selected = !mcpActive && profile.id === activeId
                  return (
                    <button
                      key={profile.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      className={clsx(styles.option, selected && styles.selected)}
                      onClick={() => {
                        setMcpModel(null)
                        setActiveModel(profile.id)
                        setOpen(false)
                        showToast(`已切换至 ${profile.name || profile.model}`)
                      }}
                    >
                      <span className={styles.optionText}>
                        <span className={styles.optionName}>{profile.name || profile.model}</span>
                        <span className={styles.optionMeta}>
                          {profile.model} ·{' '}
                          {apiProtocol === 'deepseek' ? 'DeepSeek 协议' : 'OpenAI 兼容'}
                        </span>
                        <span className={styles.optionBadge}>
                          {profileDifficultyLabel(profile.difficulty)}
                        </span>
                      </span>
                      {selected ? <IconCheckOutline16 /> : null}
                    </button>
                  )
                })}
              </div>
              <button
                type="button"
                className={styles.manage}
                onClick={() => {
                  setOpen(false)
                  openSettings('model')
                }}
              >
                <IconSettingsOutline16 />
                管理模型配置
              </button>
            </div>,
            document.body
          )
        : null}
    </>
  )
}
