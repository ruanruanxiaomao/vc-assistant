import { memo, useEffect, useRef } from 'react'
import Ripples from 'ripples-js'
import styles from './BackgroundRipple.module.css'

const INTERACTIVE =
  'button, a, input, textarea, select, label, [role="button"], [contenteditable="true"]'

const isDarkTheme = () =>
  document.body.hasAttribute('data-ds-dark-theme') || document.body.classList.contains('dark')

/**
 * ripples-js rasterizes CSS backgrounds poorly when they contain color-mix();
 * give it one real SVG built from the "warm paper" palette (layered ambient
 * glows + film grain), so the ripples refract the exact surface behind the UI.
 */
const buildSurface = () => {
  const style = getComputedStyle(document.body)
  const paper = style.getPropertyValue('--bg-app').trim() || '#f4f0e7'
  const deep = style.getPropertyValue('--bg-sidebar').trim() || '#ebe4d6'
  const dark = isDarkTheme()
  const glow = (id: string, cx: string, cy: string, r: string, color: string, opacity: string) =>
    `<radialGradient id="${id}" cx="${cx}" cy="${cy}" r="${r}">
      <stop offset="0" stop-color="${color}" stop-opacity="${opacity}"/>
      <stop offset="1" stop-color="${color}" stop-opacity="0"/>
    </radialGradient>`
  const layer = (id: string) =>
    `<rect width="1600" height="1100" fill="url(#${id})"/>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1100" viewBox="0 0 1600 1100" preserveAspectRatio="xMidYMid slice">
<defs>
  <linearGradient id="base" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="${paper}"/>
    <stop offset="0.55" stop-color="${paper}"/>
    <stop offset="1" stop-color="${deep}"/>
  </linearGradient>
  ${glow('g1', '0.08', '-0.12', '0.78', dark ? '#406696' : '#e2ae82', dark ? '0.34' : '0.4')}
  ${glow('g2', '0.96', '0.02', '0.68', dark ? '#684a8c' : '#9eb89e', dark ? '0.26' : '0.26')}
  ${glow('g3', '0.84', '0.46', '0.66', dark ? '#684a8c' : '#9eb89e', dark ? '0.16' : '0.18')}
  ${glow('g4', '0.18', '0.62', '0.58', dark ? '#96743c' : '#e4b2ac', dark ? '0.2' : '0.3')}
  ${glow('g5', '0.5', '1.12', '0.86', dark ? '#96743c' : '#e4b2ac', dark ? '0.14' : '0.24')}
  <filter id="grain" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" stitchTiles="stitch"/>
    <feColorMatrix type="saturate" values="0"/>
  </filter>
</defs>
<rect width="1600" height="1100" fill="url(#base)"/>
${layer('g1')}${layer('g2')}${layer('g3')}${layer('g4')}${layer('g5')}
<rect width="1600" height="1100" filter="url(#grain)" opacity="0.035"/>
</svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

/**
 * Real water ripples powered by the open-source `ripples-js` (WebGL2, MIT).
 * We let the library own the simulation/refraction and only feed it drops from
 * background taps — interactive controls never trigger it.
 */
export const BackgroundRipple = memo(function BackgroundRipple() {
  const layerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const layer = layerRef.current
    if (!layer || !Ripples.isSupported()) {
      return
    }
    let imageUrl = buildSurface()
    // Paint the exact same surface under the canvas. Without this, the CSS
    // gradient shows before the lazy canvas activates and the canvas image
    // replaces it on the first tap, which read as "the page got darker".
    const paintSurface = (url: string) => {
      layer.style.backgroundImage = `url("${url}")`
      layer.style.backgroundSize = 'cover'
      layer.style.backgroundRepeat = 'no-repeat'
      layer.style.backgroundPosition = 'center'
    }
    paintSurface(imageUrl)
    const [ripples] = Ripples.init(layer, {
      imageUrl,
      preset: 'calm',
      interactive: false,
      lazy: false,
      autoPause: true,
      releaseOnIdle: true,
      releaseDelay: 10000,
      watchTheme: false,
      dropRadius: 55,
      perturbance: 0.14,
      specular: 0.12,
      damping: 0.985,
      speed: 1,
      resolution: 256,
    })
    if (!ripples?.supported) {
      return
    }

    const themeObserver = new MutationObserver(() => {
      const next = buildSurface()
      if (next !== imageUrl) {
        imageUrl = next
        paintSurface(next)
        ripples.set('imageUrl', next)
      }
    })
    themeObserver.observe(document.body, {
      attributes: true,
      attributeFilter: ['class', 'data-ds-dark-theme'],
    })

    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType === 'mouse' && event.button !== 0) {
        return
      }
      const target = event.target
      if (target instanceof Element && target.closest(INTERACTIVE)) {
        return
      }
      const rect = layer.getBoundingClientRect()
      const strength = event.pointerType === 'touch' ? 0.04 : 0.05
      ripples.drop(event.clientX - rect.left, event.clientY - rect.top, undefined, strength)
    }

    window.addEventListener('pointerdown', onPointerDown, { passive: true })
    return () => {
      themeObserver.disconnect()
      window.removeEventListener('pointerdown', onPointerDown)
      ripples.destroy()
    }
  }, [])

  return <div ref={layerRef} className={styles.layer} aria-hidden="true" />
})
