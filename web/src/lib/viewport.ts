const KEYBOARD_MIN_HEIGHT = 120

export function followViewport(): () => void {
  const viewport = window.visualViewport
  if (!viewport) return () => {}
  const root = document.documentElement
  const update = () => {
    if (viewport.scale !== 1) return
    const covered = root.clientHeight - Math.round(viewport.height + viewport.offsetTop)
    const keyboard = covered > KEYBOARD_MIN_HEIGHT
    if (keyboard) {
      root.style.setProperty('--app-height', `${viewport.height}px`)
      root.style.setProperty('--app-top', `${viewport.offsetTop}px`)
      root.style.setProperty('--app-bottom', 'auto')
      root.style.setProperty('--app-bottom-inset', '0px')
    } else {
      for (const name of ['--app-height', '--app-top', '--app-bottom', '--app-bottom-inset']) root.style.removeProperty(name)
    }
  }
  update()
  viewport.addEventListener('resize', update)
  viewport.addEventListener('scroll', update)
  window.addEventListener('resize', update)
  return () => {
    viewport.removeEventListener('resize', update)
    viewport.removeEventListener('scroll', update)
    window.removeEventListener('resize', update)
    for (const name of ['--app-height', '--app-top', '--app-bottom', '--app-bottom-inset']) root.style.removeProperty(name)
  }
}
