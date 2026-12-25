import { useEffect, useState, type CSSProperties } from 'react'
import { useClawd } from './clawdState.js'
import { IconCatCourier64 } from './icons.js'
import styles from './ClawdCourier.module.css'

export const ClawdCourier = () => {
  const courier = useClawd((state) => state.courier)
  const clearCourier = useClawd((state) => state.clearCourier)
  const [traveling, setTraveling] = useState(false)

  useEffect(() => {
    if (!courier) {
      return
    }
    setTraveling(false)
    const frame = requestAnimationFrame(() => setTraveling(true))
    const timer = window.setTimeout(clearCourier, 780)
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(timer)
    }
  }, [courier, clearCourier])

  if (!courier) {
    return null
  }
  const hopX = courier.x - window.innerWidth / 2
  const hopY = courier.y - window.innerHeight * 0.44
  const style = {
    '--hop-x': `${hopX}px`,
    '--hop-y': `${hopY}px`,
    '--hop-x-35': `${hopX * 0.35}px`,
    '--hop-y-15': `${hopY * 0.15}px`,
    '--hop-x-92': `${hopX * 0.92}px`,
    '--hop-y-92': `${hopY * 0.92}px`,
  } as CSSProperties
  return (
    <div
      key={courier.id}
      className={`${styles.courier}${traveling ? ` ${styles.traveling}` : ''}`}
      style={style}
      aria-hidden="true"
    >
      <IconCatCourier64 />
    </div>
  )
}
