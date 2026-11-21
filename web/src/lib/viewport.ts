export function followViewport(): () => void {
  const viewport = window.visualViewport
  if (!viewport) return () => {}
  const root = document.documentElement
  const update = () => {
    if (viewport.scale !== 1) return
    root.style.setProperty('--app-height', `${viewport.height}px`)
    root.style.setProperty('--app-top', `${viewport.offsetTop}px`)
    root.style.setProperty(
      '--app-bottom-inset',
      Math.round(viewport.height + viewport.offsetTop) < root.clientHeight ? '0px' : 'var(--app-safe-bottom)',
    )
  }
  update()
  viewport.addEventListener('resize', update)
  viewport.addEventListener('scroll', update)
  window.addEventListener('resize', update)
  return () => {
    viewport.removeEventListener('resize', update)
    viewport.removeEventListener('scroll', update)
    window.removeEventListener('resize', update)
    for (const name of ['--app-height', '--app-top', '--app-bottom-inset']) root.style.removeProperty(name)
  }
}
