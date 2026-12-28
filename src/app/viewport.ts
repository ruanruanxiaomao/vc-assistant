import { useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { detectCapabilities } from './platform.js'

/** 窄于 1024px 仅决定 UI 排版（抽屉 vs 常驻），不再代表键盘/触控能力 */
const query = window.matchMedia('not all and (min-width: 1024px)')

const subscribe = (onChange: () => void) => {
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

export const useIsMobile = () => useSyncExternalStore(subscribe, () => query.matches)

/** 仅非原生移动 Web 浏览器使用 visualViewport 兜底；Android 原生端由系统 adjustResize 负责。 */
export const useMobileViewport = (enabled: boolean) => {
  const frameRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const frame = frameRef.current
    const caps = detectCapabilities()
    if (!enabled || !frame || caps.isNativeAndroid) {
      return
    }
    const viewport = window.visualViewport
    const inputSelector = 'textarea, input:not([type="file"])'
    let animationFrame = 0
    const reset = () => {
      frame.style.removeProperty('--app-viewport-height')
      frame.style.removeProperty('--app-viewport-top')
    }
    const update = () => {
      // 双指缩放由浏览器处理，保持当前布局尺寸。
      if (viewport && viewport.scale !== 1) {
        return
      }
      // 失焦后直接恢复 CSS 的全高布局，不等 Safari 收键盘后的 resize。
      if (!document.activeElement?.matches(inputSelector)) {
        reset()
        return
      }
      frame.style.setProperty(
        '--app-viewport-height',
        `${viewport?.height ?? window.innerHeight}px`
      )
      frame.style.setProperty('--app-viewport-top', `${viewport?.offsetTop ?? 0}px`)
    }
    const scheduleFrame = () => {
      cancelAnimationFrame(animationFrame)
      animationFrame = requestAnimationFrame(update)
    }

    update()
    viewport?.addEventListener('resize', scheduleFrame)
    viewport?.addEventListener('scroll', scheduleFrame)
    window.addEventListener('resize', scheduleFrame)
    document.addEventListener('focusin', scheduleFrame)
    document.addEventListener('focusout', scheduleFrame)
    return () => {
      cancelAnimationFrame(animationFrame)
      viewport?.removeEventListener('resize', scheduleFrame)
      viewport?.removeEventListener('scroll', scheduleFrame)
      window.removeEventListener('resize', scheduleFrame)
      document.removeEventListener('focusin', scheduleFrame)
      document.removeEventListener('focusout', scheduleFrame)
      reset()
    }
  }, [enabled])

  return frameRef
}
