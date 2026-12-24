import { memo, useEffect, useRef, useState } from 'react'
import { useTheme } from '../../app/theme.js'
import { useTranslate } from '../../i18n/index.js'
import { registerEditorialThemes } from '../../services/markdown/editorialTheme.js'
import styles from './ChartBlock.module.css'

/**
 * ```chart / ```echarts 围栏 → 交互式图表（Open WebUI / andagent 同思路）。
 * 内容是 ECharts option JSON；库按需动态加载，只有消息里出现图表块才会拉取。
 */
export const ChartBlock = memo(function ChartBlock({
  code,
  loading = false,
}: {
  code: string
  loading?: boolean
}) {
  const t = useTranslate()
  const dark = useTheme() === 'dark'
  const holderRef = useRef<HTMLDivElement>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (loading) {
      return
    }
    setError('')
    let option: Record<string, unknown>
    try {
      const parsed: unknown = JSON.parse(code)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('图表配置需要是 JSON 对象（ECharts option）')
      }
      option = parsed as Record<string, unknown>
    } catch (parseError) {
      setError(parseError instanceof Error ? parseError.message : String(parseError))
      return
    }
    let disposed = false
    let chart: import('echarts').ECharts | null = null
    let observer: ResizeObserver | null = null
    void import('echarts')
      .then((echarts) => {
        const holder = holderRef.current
        if (disposed || !holder) {
          return
        }
        registerEditorialThemes(echarts)
        chart = echarts.init(holder, dark ? 'editorial-dark' : 'editorial-light', {
          renderer: 'svg',
        })
        chart.setOption({ backgroundColor: 'transparent', ...option })
        observer = new ResizeObserver(() => chart?.resize())
        observer.observe(holder)
      })
      .catch((loadError: unknown) => {
        if (!disposed) {
          setError(
            `图表库加载失败：${loadError instanceof Error ? loadError.message : String(loadError)}`
          )
        }
      })
    return () => {
      disposed = true
      observer?.disconnect()
      chart?.dispose()
    }
  }, [code, loading, dark])

  if (loading) {
    return <div className={styles.placeholder}>{t('chartLoading')}</div>
  }
  if (error) {
    return <div className={styles.error}>{error}</div>
  }
  return (
    <div className={styles.shell}>
      <div ref={holderRef} className={styles.chart} />
    </div>
  )
})
