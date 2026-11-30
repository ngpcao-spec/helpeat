const videoUrl = new URL('./assets/helpeat-mascotte.mp4', import.meta.url)
const posterUrl = new URL('./assets/helpeat-mascotte.webp', import.meta.url)
const motion = matchMedia('(prefers-reduced-motion: reduce)')
const stages = [0, 5000, 12000, 20000, 30000]
const revealDelay = 180
const fadeDuration = 150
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

export function startOutingWait(messages) {
  const started = performance.now()
  let screen, video, message, messageTimer
  let stage = -1
  let closed = false
  let posterOnly = false

  function showPoster() {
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
      if (animate) message.animate?.([{ opacity: .25 }, { opacity: 1 }], { duration: 320 })
    }
    if (!document.hidden && next !== -1) messageTimer = setTimeout(updateMessage, stages[next] - elapsed)
  }

  function show() {
    if (closed || screen || document.hidden) return
    screen = document.createElement('section')
    screen.className = 'outing-wait'
    screen.setAttribute('aria-label', 'Helpeat AI')
    screen.tabIndex = -1
    screen.innerHTML = '<div class="outing-wait-stage"><img class="outing-wait-poster" alt="">'
      + '<video autoplay muted loop playsinline preload="none" disablepictureinpicture aria-hidden="true"></video>'
      + '<h2>Helpeat AI</h2><p role="status" aria-atomic="true"></p></div>'
    screen.querySelector('img').src = posterUrl.href
    video = screen.querySelector('video')
    video.muted = true
    video.addEventListener('playing', () => {
      if (!closed && !posterOnly && !document.hidden && !motion.matches) video.classList.add('is-playing')
    })
    video.addEventListener('error', showPoster)
    message = screen.querySelector('[role="status"]')
    document.body.classList.add('outing-wait-active')
    document.body.append(screen)
    screen.focus({ preventScroll: true })
    updateMessage()
    syncVideo()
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
  return () => {
    if (closed) return
    closed = true
    clearTimeout(revealTimer)
    clearTimeout(messageTimer)
    document.removeEventListener('visibilitychange', visibilityChanged)
    motion.removeEventListener?.('change', syncVideo)
    if (!screen) return
    video.pause()
    video.classList.remove('is-playing')
    video.removeAttribute('src')
    video.load()
    document.body.classList.remove('outing-wait-active')
    screen.inert = true
    screen.setAttribute('aria-hidden', 'true')
    if (motion.matches || document.hidden) screen.remove()
    else {
      screen.classList.add('is-leaving')
      setTimeout(() => screen.remove(), fadeDuration)
    }
  }
}
