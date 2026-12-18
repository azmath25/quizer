// The Studio host survives SPA navigation. Bind its two splitters only once.
export function bindStudioPanels(host: HTMLElement) {
  const shell = host.querySelector<HTMLElement>('#shell')!
  const app = host.querySelector<HTMLElement>('#app')!
  const toggle = host.querySelector<HTMLButtonElement>('[data-act="sidebar"]')!
  const key = 'quizer.studio.widths.v1'
  const defaults = [304, 288]
  const preferred = [...defaults]
  try {
    const saved = JSON.parse(localStorage.getItem(key) || 'null')
    if (Array.isArray(saved)) defaults.forEach((_, i) => {
      if (Number.isFinite(saved[i]) && saved[i] > 0) preferred[i] = saved[i]
    })
  } catch { /* Storage is optional. */ }
  const save = () => {
    try { localStorage.setItem(key, JSON.stringify(preferred)) } catch { /* Private browsing */ }
  }
  const panels = ['studio-history', 'ai-related-panel'].map(id => host.querySelector<HTMLElement>('#' + id)!)
  const handles = panels.map(panel => panel.querySelector<HTMLElement>('[role="separator"]')!)
  const widths = [...defaults]
  const minimum = [232, 216]
  const maximum = [...defaults]
  function layout(moving = -1) {
    const width = shell.clientWidth
    if (!width) return
    const overlay = [matchMedia('(max-width:760px)').matches, matchMedia('(max-width:1100px)').matches]
    const collapsed = !overlay[0] && app.classList.contains('sidebar-collapsed')
    const expanded = overlay[0] ? app.classList.contains('show-sidebar') : !collapsed
    toggle.setAttribute('aria-expanded', String(expanded))
    toggle.title = expanded ? 'Close chats and documents' : 'Open chats and documents'
    toggle.setAttribute('aria-label', toggle.title)
    const split = !overlay[1] && app.classList.contains('show-related')
    // Keep the center usable. Narrowing the window must not change saved preferences.
    const available = width - 440
    for (const i of moving === 0 ? [1, 0] : [0, 1]) {
      const reserved = split && !collapsed ? (i === moving || (moving < 0 && i === 1) ? widths[1-i] : minimum[1-i]) : 0
      const cap = overlay[i] ? width - 40 : available - reserved
      widths[i] = Math.min(Math.max(minimum[i], preferred[i]), Math.max(minimum[i], cap))
    }
    handles.forEach((handle, i) => {
      maximum[i] = Math.max(minimum[i], overlay[i] ? width - 40 : available - (split && !collapsed ? widths[1-i] : 0))
      shell.style.setProperty(i ? '--linked-width' : '--history-width', widths[i] + 'px')
      handle.setAttribute('aria-valuemin', String(minimum[i]))
      handle.setAttribute('aria-valuemax', String(maximum[i]))
      handle.setAttribute('aria-valuenow', String(widths[i]))
      handle.setAttribute('aria-valuetext', widths[i] + ' pixels')
    })
  }
  handles.forEach((handle, i) => {
    const sign = i ? -1 : 1
    let start = 0, initial = 0
    function resize(value: number) {
      preferred[i] = Math.min(maximum[i], Math.max(minimum[i], Math.round(value)))
      layout(i)
    }
    handle.onpointerdown = event => {
      if (!event.isPrimary || event.button !== 0) return
      start = event.clientX
      initial = widths[i]
      handle.setPointerCapture(event.pointerId)
      handle.classList.add('dragging')
    }
    handle.onpointermove = event => {
      if (handle.hasPointerCapture(event.pointerId)) resize(initial + sign * (event.clientX - start))
    }
    handle.onlostpointercapture = () => {
      handle.classList.remove('dragging')
      save()
    }
    handle.ondblclick = () => { preferred[i] = defaults[i]; layout(i); save() }
    handle.onkeydown = event => {
      const step = (event.shiftKey ? 40 : 12) * sign
      if (event.key === 'ArrowLeft') resize(widths[i] - step)
      else if (event.key === 'ArrowRight') resize(widths[i] + step)
      else if (event.key === 'Home') resize(minimum[i])
      else if (event.key === 'End') resize(maximum[i])
      else if (event.key === 'Enter') { preferred[i] = defaults[i]; layout(i) }
      else return
      event.preventDefault()
      save()
    }
  })
  new ResizeObserver(() => layout()).observe(shell)
  new MutationObserver(() => layout()).observe(app, { attributes: true, attributeFilter: ['class'] })
  layout()
}
