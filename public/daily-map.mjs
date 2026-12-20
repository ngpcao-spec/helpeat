import { LngLatBounds, Map as LibreMap, Marker, NavigationControl, setWorkerUrl } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import 'maplibre-gl/dist/maplibre-gl.css'
import './daily-map.css'

const libertyStyle = 'https://tiles.openfreemap.org/styles/liberty'
const lngLat = ({ lng, lat }) => [lng, lat]
const samePosition = (a, b) => a?.lat === b?.lat && a?.lng === b?.lng

export function createRestaurantMap({ t, name, icon, photos, card, onCard, locate, listAction,
  selectMessage = 'dailyMapSelect', keepSelection = true, stackPins = false }) {
  setWorkerUrl(workerUrl)
  const root = document.createElement('div')
  root.className = 'daily-map'
  root.innerHTML = '<div class="daily-map-scene"><div class="daily-map-canvas"></div>'
    + '<div class="daily-map-tools"><button type="button" data-fit>' + icon('map') + '</button>'
    + '<button type="button" data-locate>' + icon('near') + '</button></div>'
    + '<div class="daily-map-status" role="status"><strong></strong><p></p><div class="daily-map-actions">'
    + '<button type="button" class="button secondary" data-map-retry></button>'
    + '<button type="button" class="button secondary" data-map-list></button></div></div></div>'
    + '<div class="daily-map-credits"><a href="https://openfreemap.org/" target="_blank" rel="noopener noreferrer">OpenFreeMap</a>'
    + '<span>·</span><a href="https://openmaptiles.org/" target="_blank" rel="noopener noreferrer">© OpenMapTiles</a>'
    + '<span>·</span><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a></div>'
    + '<p class="daily-map-notice" hidden></p><p class="daily-map-location" role="status" hidden></p>'
    + '<section class="daily-map-selection"><div class="daily-map-dish-choice"></div><div class="daily-map-card"></div></section>'
  const find = selector => root.querySelector(selector)
  const canvas = find('.daily-map-canvas')
  const status = find('.daily-map-status')
  const fitButton = find('[data-fit]')
  const locateButton = find('[data-locate]')
  const choice = find('.daily-map-dish-choice')
  const info = find('.daily-map-card')
  const notice = find('.daily-map-notice')
  const locationStatus = find('.daily-map-location')
  const retry = find('[data-map-retry]')
  const back = find('[data-map-list]')
  back.dataset.action = listAction
  const pins = new Map()
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  let map, places, suggestions, selected, selectedDish, locale, timer, userMarker, userPosition, liveCoordinates, appCoordinates
  let locating = false
  let locationMessage = ''

  function setStage(stage) {
    root.dataset.state = stage
    status.hidden = stage === 'ready'
    status.querySelector('strong').textContent = t(stage === 'error' ? 'dailyMapError' : 'dailyMapLoading')
    status.querySelector('p').textContent = stage === 'error' ? t('dailyMapErrorHelp') : ''
    status.querySelector('.daily-map-actions').hidden = stage !== 'error'
    fitButton.disabled = stage !== 'ready'
    locateButton.disabled = stage !== 'ready' || locating
  }

  function loadTimeout() {
    clearTimeout(timer)
    timer = setTimeout(() => setStage('error'), 16_000)
  }

  function updateLocationMessage() {
    locationStatus.hidden = !locationMessage
    locationStatus.textContent = locationMessage ? t(locationMessage) : ''
  }

  function showUser() {
    if (!map) return
    const position = appCoordinates ?? liveCoordinates
    if (!samePosition(userPosition, position)) {
      userMarker?.remove()
      userMarker = null
      userPosition = position
    }
    if (!userMarker && position) {
      const element = document.createElement('div')
      element.className = 'daily-map-user'
      userMarker = new Marker({ element }).setLngLat(lngLat(position)).addTo(map)
    }
    userMarker?.getElement().setAttribute('aria-label', t('dailyMapUser'))
  }

  function spacePins() {
    if (!root.isConnected || !pins.size) return
    const occupied = []
    const reserve = pins.values().next().value.button.offsetWidth + 4
    const margin = reserve / 2
    const width = canvas.clientWidth
    const rows = stackPins ? [0, -reserve, -2 * reserve, -3 * reserve] : [0]
    for (const { group, element } of pins.values()) {
      const { x, y } = map.project(lngLat(group.restaurant.mapPosition))
      let shift = 0
      let rise = 0
      for (const rowOffset of rows) {
        if (rowOffset && y + rowOffset < reserve + 10) continue
        const row = occupied.filter(point => Math.abs(y + rowOffset - point.y) < reserve)
        const offsets = [0, ...row.flatMap(point => [
          Math.floor(point.x - x - reserve), Math.ceil(point.x - x + reserve),
        ])].sort((a, b) => Math.abs(a) - Math.abs(b))
        const available = offsets.find(offset => x + offset >= margin && x + offset <= width - margin
          && row.every(point => Math.abs(x + offset - point.x) >= reserve))
        if (available === undefined) continue
        shift = available
        rise = rowOffset
        break
      }
      occupied.push({ x: x + shift, y: y + rise })
      element.style.setProperty('--pin-shift', shift + 'px')
      element.style.setProperty('--pin-rise', rise + 'px')
      element.style.setProperty('--pin-stem', Math.hypot(10 - rise, shift) + 'px')
      element.style.setProperty('--pin-angle', Math.atan2(shift, 10 - rise) + 'rad')
    }
  }

  function fit() {
    const bounds = new LngLatBounds()
    for (const { restaurant } of places) bounds.extend(lngLat(restaurant.mapPosition))
    map.stop()
    map.fitBounds(bounds, { padding: { top: 82, right: 49, bottom: 38, left: 36 }, maxZoom: 16, duration: 0 })
    spacePins()
  }

  function renderCard() {
    if (selected) info.innerHTML = card(selected.restaurant, selectedDish, appCoordinates ?? liveCoordinates)
    else {
      const hint = document.createElement('p')
      hint.className = 'daily-map-hint'
      hint.textContent = t(selectMessage)
      info.replaceChildren(hint)
    }
    onCard?.()
  }

  function select(group) {
    selected = group
    selectedDish = group?.dishes.find(dish => dish.id === selectedDish?.id) ?? group?.dishes[0]
    choice.replaceChildren()
    for (const { group: pinGroup, button, element } of pins.values()) {
      const active = group === pinGroup
      button.setAttribute('aria-pressed', String(active))
      element.style.zIndex = active ? '1' : ''
    }
    if (group?.dishes.length > 1) {
      const label = document.createElement('label')
      label.append(t('dailyMapDishes'))
      const menu = document.createElement('select')
      for (const dish of group.dishes) menu.add(new Option(name(dish.name), dish.id, false, dish === selectedDish))
      menu.addEventListener('change', () => {
        selectedDish = group.dishes.find(dish => dish.id === menu.value)
        renderCard()
      })
      label.append(menu)
      choice.append(label)
    }
    renderCard()
  }

  function pinLabel({ restaurant, dishes }) {
    return dishes.length ? name(restaurant.name) + ' · ' + dishes.map(dish => name(dish.name)).join(', ')
      : name(restaurant.name)
  }

  function clearPins() {
    for (const { marker } of pins.values()) marker.remove()
    pins.clear()
  }

  function addPins() {
    for (const [index, group] of places.entries()) {
      const element = document.createElement('div')
      element.className = 'daily-map-pin'
      const button = document.createElement('button')
      button.type = 'button'
      button.dataset.restaurantMarker = group.restaurant.id
      button.setAttribute('aria-label', pinLabel(group))
      const number = document.createElement('span')
      number.textContent = group.number ?? index + 1
      button.append(number)
      const urls = [...new Set(photos(group))]
      if (urls.length) {
        const image = new Image()
        image.alt = ''
        image.decoding = 'async'
        image.referrerPolicy = 'no-referrer'
        image.addEventListener('error', () => {
          if (urls.length) image.src = urls.shift()
          else image.remove()
        })
        image.src = urls.shift()
        button.prepend(image)
      }
      button.addEventListener('click', () => select(group))
      element.append(button)
      const marker = new Marker({ element, anchor: 'bottom' })
        .setLngLat(lngLat(group.restaurant.mapPosition)).addTo(map)
      pins.set(group.restaurant.id, { marker, button, element, group })
    }
  }

  function makeMap() {
    clearPins()
    userMarker = null
    map?.remove()
    map = null
    setStage('loading')
    loadTimeout()
    try {
      map = new LibreMap({
        container: canvas, style: libertyStyle, attributionControl: false,
        center: lngLat(places[0].restaurant.mapPosition), zoom: 14, maxZoom: 19, maxPitch: 0,
        cooperativeGestures: true, dragRotate: false, pitchWithRotate: false,
        locale: {
          'Map.Title': t('dailyMap'),
          'NavigationControl.ZoomIn': t('dailyMapZoomIn'), 'NavigationControl.ZoomOut': t('dailyMapZoomOut'),
          'CooperativeGesturesHandler.MobileHelpText': t('dailyMapTouchPan'),
        },
      })
    } catch {
      clearTimeout(timer)
      setStage('error')
      return
    }
    const current = map
    const fail = () => {
      if (!root.isConnected || current !== map) return
      clearTimeout(timer)
      setStage('error')
    }
    current.getCanvas().addEventListener('webglcontextlost', fail)
    current.on('error', event => {
      if (!event.sourceId && !current.getStyle()?.layers?.length) fail()
    })
    current.on('idle', () => {
      if (current !== map || !root.isConnected || root.dataset.state !== 'loading' || !current.areTilesLoaded()
        || !current.queryRenderedFeatures().some(feature => feature.source === 'openmaptiles')) return
      clearTimeout(timer)
      setStage('ready')
      spacePins()
    })
    current.addControl(new NavigationControl({ showCompass: false }), 'top-right')
    for (const event of ['zoom', 'moveend', 'resize']) current.on(event, spacePins)
    addPins()
    fit()
    showUser()
    select(selected)
  }

  async function recenter() {
    if (locating) return
    if (!appCoordinates && !liveCoordinates) {
      locating = locateButton.disabled = true
      locationMessage = 'locating'
      updateLocationMessage()
      try {
        const { coords } = await locate()
        liveCoordinates = { lat: coords.latitude, lng: coords.longitude }
        locationMessage = ''
      } catch (error) {
        locationMessage = error.code === 1 ? 'geoDenied' : error.code === 3 ? 'geoTimeout' : 'geoError'
      } finally {
        locating = false
        locateButton.disabled = root.dataset.state !== 'ready'
        updateLocationMessage()
      }
    }
    const position = appCoordinates ?? liveCoordinates
    if (!position || !root.isConnected || root.dataset.state !== 'ready') return
    showUser()
    if (selected && !selectedDish) renderCard()
    map.easeTo({ center: lngLat(position), zoom: Math.max(14.5, map.getZoom()), duration: reducedMotion.matches ? 0 : 260 })
  }

  fitButton.addEventListener('click', fit)
  locateButton.addEventListener('click', () => void recenter())
  retry.addEventListener('click', makeMap)

  return {
    mount(outlet, update) {
      const changed = suggestions !== update.suggestions
      const newLanguage = locale !== update.locale
      const reattach = root.parentNode !== outlet
      if (reattach) outlet.replaceChildren(root)
      if (changed) {
        suggestions = update.suggestions
        places = update.places
        selected = keepSelection ? places.find(group => group.restaurant.id === selected?.restaurant.id) : undefined
      }
      appCoordinates = update.coordinates
      if (appCoordinates) locationMessage = ''
      if (newLanguage) {
        locale = update.locale
        for (const [button, key] of [[fitButton, 'dailyMapFit'], [locateButton, 'dailyMapLocate']]) {
          button.title = t(key)
          button.setAttribute('aria-label', t(key))
        }
        retry.textContent = t('retry')
        back.textContent = t('dailyList')
        notice.textContent = t('dailyMapMissing')
        if (root.dataset.state) setStage(root.dataset.state)
        for (const { group, button } of pins.values()) button.setAttribute('aria-label', pinLabel(group))
        for (const [selector, key] of [['.maplibregl-ctrl-zoom-in', 'dailyMapZoomIn'],
          ['.maplibregl-ctrl-zoom-out', 'dailyMapZoomOut']]) {
          const button = find(selector)
          if (button) {
            button.title = t(key)
            button.setAttribute('aria-label', t(key))
          }
        }
      }
      notice.hidden = !update.missing
      updateLocationMessage()
      if (!root.dataset.state) return makeMap()
      if (reattach && root.dataset.state === 'loading') loadTimeout()
      map?.resize()
      if (map && changed) {
        clearPins()
        addPins()
        fit()
      }
      if (changed || newLanguage) select(selected)
      showUser()
    },
    suspend() {
      clearTimeout(timer)
      map?.stop()
    },
  }
}
