import { memo } from 'react'
import styles from './BackgroundRipple.module.css'

/**
 * Ambient warm-paper backdrop (CSS-only, no WebGL canvas or pointer listeners).
 * The static layered gradients keep the surface calm and cheap on mobile GPUs.
 */
export const BackgroundRipple = memo(function BackgroundRipple() {
  return <div className={styles.layer} aria-hidden="true" />
})
