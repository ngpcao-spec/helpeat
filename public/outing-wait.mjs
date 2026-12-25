import { appName } from './copy.mjs'

const videoUrl = new URL('./assets/helpeat-mascotte.mp4', import.meta.url)
const posterUrl = new URL('./assets/helpeat-mascotte.webp', import.meta.url)
const motion = matchMedia('(prefers-reduced-motion: reduce)')
const stages = [0, 5000, 12000, 20000, 30000]
const revealDelay = 180
const exitDuration = 850
const successExitDuration = 1300
let preloadScheduled = false
let videoPreloaded = false

export function preloadOutingVideo() {
  if (preloadScheduled || videoPreloaded || motion.matches || navigator.connection?.saveData
    || !navigator.serviceWorker?.controller) return
  preloadScheduled = true
  const preload = () => {
    preloadScheduled = false
    if (document.hidden || motion.matches || !document.querySelector('#outing-v12-form')) return
    videoPreloaded = true
    void fetch(videoUrl).then(response => {
      if (!response.ok) throw new Error('Mascot video unavailable')
      return response.arrayBuffer()
    }).catch(() => { videoPreloaded = false })
  }
  if ('requestIdleCallback' in window) window.requestIdleCallback(preload, { timeout: 800 })
  else setTimeout(preload, 320)
}

function showSearchHalo(button) {
  if (!button || document.hidden || motion.matches) return null
  const { left, top, width, height } = button.getBoundingClientRect()
  const halo = document.createElement('span')
  halo.className = 'outing-wait-halo'
  halo.setAttribute('aria-hidden', 'true')
  halo.style.left = left + width / 2 + 'px'
  halo.style.top = top + height / 2 + 'px'
  halo.addEventListener('animationend', () => halo.remove(), { once: true })
  document.body.append(halo)
  return halo
}

export function revealOutingCards(results, navigation) {
  const viewportBottom = Math.min(window.innerHeight, navigation.getBoundingClientRect().top || window.innerHeight)
  let visible = 0
  for (const card of results.querySelectorAll('.outing-restaurant')) {
    const { top, bottom } = card.getBoundingClientRect()
    if (top >= viewportBottom || bottom <= 0) continue
    card.style.setProperty('--outing-card-delay', 80 * ++visible + 'ms')
    card.classList.add('outing-card-reveal')
  }
}

export function startOutingWait(messages, button) {
  const started = performance.now()
  const halo = showSearchHalo(button)
  let screen, video, message, messageTimer, messageFade, entryFrame
  let covered = []
  let stage = -1
  let closed = false
  let posterOnly = false

  function showPoster() {
    if (closed) return
    posterOnly = true
    video?.pause()
    video?.classList.remove('is-playing')
  }

  function syncVideo() {
    if (!video || closed || posterOnly) return
    if (document.hidden || motion.matches) {
      video.pause()
      video.classList.remove('is-playing')
      return
    }
    if (!video.hasAttribute('src')) video.src = videoUrl.href
    void video.play().catch(() => {
      if (!closed && !document.hidden && !motion.matches) showPoster()
    })
  }

  function updateMessage() {
    clearTimeout(messageTimer)
    const elapsed = performance.now() - started
    const next = stages.findIndex(time => time > elapsed)
    const current = next === -1 ? stages.length - 1 : next - 1
    if (stage !== current) {
      const animate = stage !== -1 && !motion.matches
      stage = current
      message.textContent = messages[stage]
      if (animate) messageFade = message.animate?.([{ opacity: .25 }, { opacity: 1 }], { duration: 320 })
    }
    if (!document.hidden && next !== -1) messageTimer = setTimeout(updateMessage, stages[next] - elapsed)
  }

  function show() {
    if (closed || screen || document.hidden) return
    screen = document.createElement('section')
    screen.className = 'outing-wait'
    screen.setAttribute('aria-label', appName + ' AI')
    screen.tabIndex = -1
    screen.innerHTML = '<div class="outing-wait-stage"><img class="outing-wait-poster" alt="">'
      + '<video autoplay muted loop playsinline preload="none" disablepictureinpicture aria-hidden="true"></video>'
      + '<h2>' + appName + ' AI</h2><p role="status" aria-atomic="true"></p></div>'
    screen.querySelector('img').src = posterUrl.href
    video = screen.querySelector('video')
    video.muted = true
    video.addEventListener('playing', () => {
      if (!closed && !posterOnly && !document.hidden && !motion.matches) video.classList.add('is-playing')
    })
    video.addEventListener('error', showPoster)
    message = screen.querySelector('[role="status"]')
    covered = [...document.querySelectorAll('#skip, #header, #nav, #content, #toast')].filter(element => !element.inert)
    for (const element of covered) element.inert = true
    document.body.classList.add('outing-wait-active')
    document.body.append(screen)
    screen.focus({ preventScroll: true })
    updateMessage()
    syncVideo()
    entryFrame = requestAnimationFrame(() => {
      entryFrame = requestAnimationFrame(() => screen.classList.add('is-entered'))
    })
  }

  function visibilityChanged() {
    if (!screen) {
      if (performance.now() - started >= revealDelay) show()
      return
    }
    if (document.hidden) clearTimeout(messageTimer)
    else updateMessage()
    syncVideo()
  }

  const revealTimer = setTimeout(show, revealDelay)
  document.addEventListener('visibilitychange', visibilityChanged)
  motion.addEventListener?.('change', syncVideo)
  return (foundMessage) => {
    if (closed) return false
    closed = true
    halo?.remove()
    cancelAnimationFrame(entryFrame)
    clearTimeout(revealTimer)
    clearTimeout(messageTimer)
    messageFade?.cancel()
    document.removeEventListener('visibilitychange', visibilityChanged)
    motion.removeEventListener?.('change', syncVideo)
    if (!screen) return false
    video.pause()
    document.body.classList.remove('outing-wait-active')
    for (const element of covered) element.inert = false
    function removeScreen() {
      video.removeAttribute('src')
      video.load()
      screen.remove()
    }
    if (motion.matches || document.hidden || !screen.classList.contains('is-entered')) {
      removeScreen()
      return false
    }
    if (foundMessage) {
      message.textContent = foundMessage
      screen.classList.add('is-found')
    }
    screen.inert = true
    screen.setAttribute('aria-hidden', 'true')
    screen.classList.add('is-leaving')
    setTimeout(removeScreen, foundMessage ? successExitDuration : exitDuration)
    return Boolean(foundMessage)
  }
}
