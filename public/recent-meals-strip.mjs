import { icon } from './icons.mjs'

export function createRecentMealsStrip(items, labels, { paused, onPause, onOpen }) {
  const lifetime = new AbortController()
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  const photos = items.map(item => [...item.photos])
  const strip = document.createElement('section')
  strip.className = 'recent-meals'
  strip.setAttribute('aria-label', labels.title)
  strip.innerHTML = '<div class="recent-meals-viewport"></div>'
    + '<button type="button" class="button secondary recent-meals-toggle" hidden></button>'
  const viewport = strip.firstElementChild
  const toggle = strip.lastElementChild
  const original = makeGroup(false)
  viewport.append(original)

  let copies = []
  let period = 0
  let offset = 0
  let visible = false
  let hovered = false
  let focused = false
  let modal = false
  let pointer = null
  let resumeAt = 0
  let frame = 0
  let timer

  function listen(target, name, handler, options) {
    target.addEventListener(name, handler, { signal: lifetime.signal, ...options })
  }

  function makeGroup(copy) {
    const group = document.createElement('div')
    group.className = 'recent-meals-group'
    if (copy) group.setAttribute('aria-hidden', 'true')
    items.forEach(({ dish }, index) => {
      if (!photos[index].length) return
      const tile = document.createElement(copy ? 'span' : 'button')
      tile.className = 'recent-meals-tile'
      tile.dataset.mealIndex = index
      if (!copy) {
        tile.type = 'button'
        tile.setAttribute('aria-label', labels.open + ' · ' + dish.name)
      }
      const image = new Image()
      image.loading = 'lazy'
      image.decoding = 'async'
      image.fetchPriority = 'low'
      image.referrerPolicy = 'no-referrer'
      image.alt = ''
      image.src = photos[index][0].url
      image.draggable = false
      tile.append(image)
      group.append(tile)
    })
    return group
  }

  function scrollTo(left) {
    viewport.scrollLeft = left
    offset = viewport.scrollLeft
  }

  function sync() {
    cancelAnimationFrame(frame)
    clearTimeout(timer)
    if (!period || !visible || document.hidden || paused || hovered || focused || modal || pointer !== null) return
    if (performance.now() < resumeAt) {
      timer = setTimeout(sync, resumeAt - performance.now())
      return
    }
    let position = period + viewport.scrollLeft % period
    let previous = performance.now()
    scrollTo(position)
    function advance(now) {
      // Moving the scroll position left moves the pictures to the right.
      position -= Math.min(now - previous, 64) * .016
      previous = now
      if (position < period) position += period
      scrollTo(position)
      frame = requestAnimationFrame(advance)
    }
    frame = requestAnimationFrame(advance)
  }

  function measure() {
    const width = original.getBoundingClientRect().width
    const spacing = parseFloat(getComputedStyle(original).paddingRight)
    const loop = !motion.matches && original.children.length > 1
      && strip.clientWidth > 0 && width - spacing > strip.clientWidth
    toggle.hidden = !loop
    const position = period ? offset % period : offset
    if (loop && !copies.length) {
      copies = [makeGroup(true), makeGroup(true)]
      viewport.prepend(copies[0])
      viewport.append(copies[1])
    } else if (!loop && copies.length) {
      copies.forEach(copy => copy.remove())
      copies = []
      scrollTo(position)
    }
    if (loop && period !== width) scrollTo(width + position % width)
    period = loop ? width : 0
    sync()
  }

  function updateToggle() {
    const title = paused ? labels.resume : labels.pause
    toggle.innerHTML = icon(paused ? 'play' : 'pause')
    toggle.setAttribute('aria-label', title)
    toggle.title = title
  }

  function defer() {
    resumeAt = performance.now() + 2400
    sync()
  }

  updateToggle()
  listen(toggle, 'click', () => {
    paused = !paused
    onPause(paused)
    updateToggle()
    sync()
  })
  listen(viewport, 'click', event => {
    const tile = event.target.closest('[data-meal-index]')
    if (!tile) return
    const index = Number(tile.dataset.mealIndex)
    onOpen({ ...items[index], photos: photos[index] })
  })
  listen(viewport, 'error', event => {
    const image = event.target
    const tile = image.closest('[data-meal-index]')
    if (!tile) return
    const index = Number(tile.dataset.mealIndex)
    const candidates = photos[index]
    if (!image.isConnected || image.getAttribute('src') !== candidates[0]?.url) return
    candidates.shift()
    for (const matching of viewport.querySelectorAll('[data-meal-index="' + index + '"]')) {
      if (candidates.length) matching.firstElementChild.src = candidates[0].url
      else matching.remove()
    }
    strip.hidden = !original.children.length
    measure()
  }, { capture: true })
  listen(viewport, 'scroll', () => {
    const current = viewport.scrollLeft
    if (Math.abs(current - offset) < .5) return
    offset = current
    defer()
  }, { passive: true })
  listen(viewport, 'pointerdown', event => {
    pointer = event.pointerId
    defer()
  }, { passive: true })
  for (const event of ['pointerup', 'pointercancel']) listen(window, event, ({ pointerId }) => {
    if (pointer !== pointerId) return
    pointer = null
    defer()
  }, { passive: true })
  for (const event of ['pointerenter', 'pointerleave']) listen(viewport, event, ({ pointerType }) => {
    if (pointerType !== 'mouse') return
    hovered = event === 'pointerenter'
    sync()
  })
  listen(viewport, 'focusin', () => {
    focused = true
    sync()
  })
  listen(viewport, 'focusout', event => {
    focused = viewport.contains(event.relatedTarget)
    sync()
  })
  listen(document, 'visibilitychange', sync)
  listen(motion, 'change', measure)

  const visibility = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    sync()
  })
  const size = new ResizeObserver(measure)
  visibility.observe(strip)
  size.observe(strip)

  return {
    placeAfter(anchor) {
      if (anchor.nextElementSibling === strip) return
      anchor.after(strip)
      viewport.scrollLeft = offset
      measure()
    },
    setModalOpen(open) {
      modal = open
      sync()
    },
    destroy() {
      lifetime.abort()
      visibility.disconnect()
      size.disconnect()
      cancelAnimationFrame(frame)
      clearTimeout(timer)
      strip.remove()
    },
  }
}
