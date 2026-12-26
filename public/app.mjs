import { dailyCandidateLimit, dishIllustrations, distance } from './catalog.mjs'
import { dailyMapPlaces, outingMapPlaces } from './daily-map-positions.mjs'
import { icon } from './icons.mjs'
import { appName, outingSpecialties, outingWaitMessages, slots, translations } from './copy.mjs'
import { createDemoApi, samplePhoto, staticDemo } from './demo.mjs'
import { journalCatalogue, journalDishPhotos, recentConfirmedDishes, recentMealLimit } from './journal.mjs'
import { addOutingPage, findOutingRestaurant, lastOutingPage, moreOutingRequest, readOutingHistory, readSavedOutingHistory, saveOutingHistory } from './outing-history.mjs'
import { defaultOutingVisit, outingDateLabel, outingMoments, outingVisit, outingVisitLabel } from './outing-time.mjs'
import { preloadOutingVideo, revealOutingCards, startOutingWait } from './outing-wait.mjs'
import { createRecentMealsStrip } from './recent-meals-strip.mjs'
import { nextMeal, notificationMeal, vietnamTime } from './time.mjs'

const main = document.querySelector('#content')
const header = document.querySelector('#header')
const nav = document.querySelector('#nav')
const dialog = document.querySelector('#dialog')
const toast = document.querySelector('#toast')
const search = new URLSearchParams(location.search)
const config = typeof __HELPEAT_REAL_CONFIG__ === 'undefined' ? null : __HELPEAT_REAL_CONFIG__
const onExpectedOrigin = !config?.origin || config.origin === location.origin
const realConfig = onExpectedOrigin ? config : null
const outingMode = typeof __HELPEAT_OUTING_V12__ === 'undefined' ? null : __HELPEAT_OUTING_V12__
const outingPilot = outingMode === 'pilot'
const mapValidation = typeof __HELPEAT_DAILY_MAP_PREVIEW__ !== 'undefined' && __HELPEAT_DAILY_MAP_PREVIEW__
const dailyMapEnabled = typeof __HELPEAT_DAILY_MAP__ !== 'undefined' && __HELPEAT_DAILY_MAP__
const outingMapEnabled = typeof __HELPEAT_OUTING_MAP__ !== 'undefined' && __HELPEAT_OUTING_MAP__
const realMode = mapValidation || Boolean(realConfig && (outingPilot || search.get('mode') !== 'demo'))
const localOuting = outingMode === 'local' && ['localhost', '127.0.0.1'].includes(location.hostname)
const productionOuting = outingMode === 'production' && realMode
const formerStorageLink = productionOuting && search.get('catalogue') === 'storage'
const onIOS = /\b(iPhone|iPad|iPod)\b/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const locationPreference = mapValidation ? 'helpeat-map-validation-language' : outingPilot ? 'helpeat-light-v12-language'
  : staticDemo && !realMode ? 'helpeat-demo-language' : 'helpeat-language'
const pushInstallationKey = mapValidation ? 'helpeat-map-validation-push-installation' : 'helpeat-push-installation'
const pushOwnerKey = mapValidation ? 'helpeat-map-validation-push-owner' : 'helpeat-push-owner'
const demoApi = staticDemo && !realMode ? createDemoApi(localStorage) : null
let realClient
let appleDevelopment
let simulatedAppleLogin
let startupPreferences
let journalHeadRequest
let recentMealsRequest
let recentMealsView
let streetFoodQualityRequest
const slotIcons = { breakfast: 'sun', lunch: 'sun', dinner: 'moon' }
const journalIcons = { ...slotIcons, lunch: 'cloche' }
const pages = { today: 'navToday', outing: 'navOuting', journal: 'navJournal', account: 'navAccount' }
const state = {
  locale: localStorage.getItem(locationPreference) === 'fr' ? 'fr' : 'vi',
  session: null, preferences: null, preferencesStatus: '', target: null, coordinates: null, position: null, locating: null, locationError: '',
  daily: null, dailyDetail: null, dailyView: 'list', exclude: [], journal: null, outing: null, outingInput: null, form: null,
  outingAccess: 'idle', outingZones: null, outingPending: false, stopOutingWait: null, outingHistory: null, outingError: '',
  outingHistoryFormerPilot: false, outingOtherSaved: false,
  outingView: 'list', outingDetail: false, outingCoordinates: null,
  loading: '', toastTimer: 0, dailyRequest: 0, notificationLink: null, notificationTarget: false, checkedAt: 0, habits: null,
  push: null, pushSync: null, pushInviteShown: false,
  recommendationOrigin: null,
  journalCatalogue: null, journalCatalogueRequest: null, journalAddress: null, journalReturn: null,
  recentMeals: null, recentMealsPaused: false,
}
const recordedViews = new Map()
let viewObserver
let discoveryObserver
let discoveryViewTimer
let dailyRoundTimer
const queuedDiscoveryViews = new Map()
const recordedDiscoveryViews = new Set()
const t = key => translations[state.locale][key] ?? translations[state.locale].unexpected
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[ch])
const lang = () => state.locale === 'fr' ? 'fr-FR' : 'vi-VN'
const name = item => item?.[state.locale] || item?.vi || item?.fr || ''
const price = value => new Intl.NumberFormat(lang(), { style: 'currency', currency: 'VND' }).format(value)
const priceRange = place => place.maxPrice > place.price
  ? price(place.price) + ' – ' + price(place.maxPrice) : price(place.price)
const signedIn = () => Boolean(state.session?.account)
const among = (value, list) => list.includes(value)
const shiftDay = (day, shift) => new Date(Date.parse(day) + shift * 86_400_000).toISOString().slice(0, 10)

function route() {
  if (outingPilot) return { screen: 'outing' }
  const [screen, id, slot, position, from] = location.hash.slice(1).split('/')
  return { screen: among(screen, [...Object.keys(pages), 'dish', 'addresses', 'journal-restaurants'])
    ? screen : 'today', id, slot, position, from }
}

function formatDate(date) {
  return new Intl.DateTimeFormat(lang(), {
    weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC',
  }).format(new Date(date))
}

async function api(path, method = 'GET', body) {
  if (realClient) return realClient.api(path, method, body)
  if (demoApi) return demoApi(path, method, body)
  let response
  try {
    response = await fetch('/api/' + path, {
      method, cache: 'no-store', ...(method === 'GET' ? {} : {
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}),
      }),
    })
  } catch {
    throw new Error('offline')
  }
  const result = await response.json()
  if (!response.ok) throw new Error(result.error)
  return result
}

function announce(message, error = false) {
  clearTimeout(state.toastTimer)
  toast.textContent = message
  toast.classList.toggle('error', error)
  toast.classList.add('visible')
  state.toastTimer = setTimeout(() => toast.classList.remove('visible'), 4200)
}

function errorMessage(error) {
  if (dialog.open) {
    dialog.querySelector('.dialog-error')?.remove()
    const message = document.createElement('p')
    message.setAttribute('role', 'alert')
    message.className = 'dialog-error inline-error'
    message.textContent = t(error.message)
    dialog.querySelector('form')?.append(message)
  } else announce(t(error.message), true)
}

function button(action, text, symbol = '', kind = 'secondary', attributes = '') {
  return '<button type="button" class="button ' + kind + '" data-action="' + action + '" ' + attributes + '>'
    + (symbol ? icon(symbol) : '') + '<span>' + esc(text) + '</span></button>'
}

function heading(title, description, symbol) {
  return '<section class="page-heading"><div class="heading-icon">' + icon(symbol) + '</div>'
    + '<h1>' + esc(title) + '</h1><p>' + esc(description) + '</p></section>'
}

function empty(symbol, title, copy, action = '') {
  return '<div class="empty"><div class="empty-icon">' + icon(symbol) + '</div>'
    + '<h3>' + esc(title) + '</h3>' + (copy ? '<p>' + esc(copy) + '</p>' : '') + action + '</div>'
}

function demoTag() {
  return state.session.demo ? '<span class="demo-tag">' + t('demoTag') + '</span>' : ''
}

function renderChrome() {
  document.documentElement.lang = state.locale
  document.querySelector('#skip').textContent = t('skip')
  header.innerHTML = '<div class="header-inner"><a class="brand" href="#today">'
    + '<img class="brand-icon" src="./icon-192.png" width="44" height="44" alt="">'
    + '<span lang="vi">' + appName + '</span></a><div class="header-actions">'
    + (outingPilot ? '<span class="preview-label">Light V12</span>'
      : state.session?.demo ? '<span class="demo-mode">' + t('demoMode') + '</span>'
      : state.session?.preview ? '<span class="preview-label">' + t(mapValidation ? 'dailyMapPreview' : 'preview') + '</span>' : '')
    + (signedIn() && !outingPilot ? button('area', state.preferences.zone || (state.coordinates ? t('near') : t('chooseArea')), 'pin', 'location-button')
      : button('language', state.locale === 'fr' ? 'Tiếng Việt' : 'Français', 'language', 'location-button'))
    + '</div></div>'
  nav.hidden = outingPilot || !signedIn()
  if (nav.hidden) return
  const { screen, from } = route()
  const active = screen === 'journal-restaurants' && from === 'today' ? 'today' : screen
  nav.setAttribute('aria-label', appName)
  nav.innerHTML = Object.entries(pages).map(([key, symbol]) => {
    const chosen = key === active || (key === 'today' && among(active, ['dish', 'addresses']))
      || (key === 'journal' && active === 'journal-restaurants')
    return '<a href="#' + key + '"' + (chosen ? ' aria-current="page"' : '') + '>'
      + '<span class="tab-icon">' + icon(symbol) + '</span><span>' + t(key) + '</span></a>'
  }).join('')
}

function hero(signed) {
  const target = state.target
  return '<section class="hero"><div class="hero-body">'
    + (signed ? '<p class="eyebrow"><span class="date-dot"></span>' + esc(formatDate(target.date)) + '</p>' : '')
    + '<h1>' + t('hero') + '</h1><p class="hero-copy">' + t(signed
      ? state.session.demo ? 'demoHeroCopy' : 'heroCopy' : 'signInCopy') + '</p>'
    + (signed ? '<div class="meal-badge">' + icon(slotIcons[target.meal]) + '<span>' + t('upcoming') + '</span>'
      + '<strong>' + t(target.meal) + '</strong></div>' : '')
    + '</div></section>'
}

function signIn() {
  const authError = state.session.authenticationError
  const error = authError ? t(authError)
    : search.get('auth') === 'failed' || search.has('error') || search.has('error_code') || search.has('code') ? t('authFailed') : ''
  return (outingPilot ? heading(t('outingTitle'), t('outingPilotSignIn'), 'group') : hero(false))
    + '<section class="panel sign-in"><h2>' + t(appleDevelopment || simulatedAppleLogin ? 'account' : 'google') + '</h2>'
    + (error ? '<p class="inline-error">' + esc(error) + '</p>' : '')
    + (appleDevelopment ? '<button type="button" data-action="apple" class="apple-sign-in"><img width="280" height="44" src="'
      + esc(appleDevelopment.appleButton(state.locale)) + '" alt="' + esc(t('apple')) + '"></button>'
      : simulatedAppleLogin ? button('apple', t('appleTest'), '', 'primary')
      : state.session.google ? button('google', t('google'), '', 'primary')
      : '<p>' + t('googleUnavailable') + '</p>') + '</section>'
    + '<div class="action-row">' + privacyLink() + (outingPilot ? '' : modeLink()) + '</div>'
}

function currentMeal() {
  const entry = state.daily?.entry
  const type = entry ? entry.status + 'Title' : 'journal'
  return '<aside class="panel journal-card"><span class="heading-icon">' + icon('book') + '</span>'
    + '<h2>' + t(type) + '</h2>'
    + '<p>' + (entry ? esc(entry.dishes.map(dish => dish.name).join(' · ')) : t('journalCopy')) + '</p>'
    + (entry?.status === 'planned'
      ? '<div class="action-row">' + button('confirm-current', t('confirmYes'), 'check', 'primary',
        !state.session.demo && entry.date > state.session.today ? 'disabled' : '')
        + button('replace-current', t('confirmOther'), '', 'secondary',
          !state.session.demo && entry.date > state.session.today ? 'disabled' : '')
        + button('skip-current', t('ignore'), 'close', 'secondary') + '</div>'
      : entry ? button('edit-current', t('edit'), 'book', 'primary')
      : button('add-current', t('add'), 'plus', 'primary'))
    + '</aside>'
}

function suggestionMedia(dish, detail = false) {
  return dishMedia(dishIllustrations(dish), detail)
}

function dishMedia([image, ...backups], detail, link) {
  if (!image) return ''
  const thumbnail = link ? '<a class="suggestion-thumbnail recent-meal-restaurant-link" href="'
    + esc(link.href) + '" aria-label="' + esc(link.label) + '">' : '<div class="suggestion-thumbnail">'
  return '<div class="suggestion-media' + (detail ? ' detail-dish-media' : '') + '">' + thumbnail
    + '<span class="dish-placeholder" aria-hidden="true">' + icon('bowl') + '</span>'
    + '<img class="suggestion-image" src="' + esc(image.url) + '" alt="" decoding="async"'
      + (detail ? ' fetchpriority="high"' : ' loading="lazy"')
      + ' referrerpolicy="no-referrer"' + (backups.length ? ' data-backup="' + esc(JSON.stringify(backups)) + '"' : '') + '>'
    + (link ? '</a>' : '</div>') + (image.caption || backups.some(source => source.caption)
      ? '<small class="suggestion-photo-label"' + (image.caption ? '' : ' hidden') + '>'
        + (image.caption ? t(image.caption) : '') + '</small>' : '')
    + '</div>'
}

function handleDishImageError({ target: image }) {
  if (image.matches?.('.journal-dish-image')) {
    const [next, ...rest] = JSON.parse(image.dataset.images ?? '[]')
    if (next) {
      image.dataset.images = JSON.stringify(rest)
      image.src = next
    } else image.remove()
    return
  }
  if (image.matches?.('.dish-detail-restaurant-photo, .outing-map-photo')) {
    image.remove()
    return
  }
  if (!image.matches?.('.suggestion-image')) return
  const media = image.closest('.suggestion-media')
  const label = media.querySelector('.suggestion-photo-label')
  const [backup, ...remaining] = JSON.parse(image.dataset.backup ?? '[]')
  if (backup) {
    if (remaining.length) image.dataset.backup = JSON.stringify(remaining)
    else delete image.dataset.backup
    if (label) {
      label.textContent = backup.caption ? t(backup.caption) : ''
      label.hidden = !backup.caption
    }
    image.src = backup.url
  } else {
    media.remove()
  }
}

main.addEventListener('error', handleDishImageError, true)
dialog.addEventListener('error', handleDishImageError, true)

function journalRestaurantHref(date, slot, position) {
  return '#journal-restaurants/' + date + '/' + slot + '/' + position
}

function showRecentMeal({ meal, dish, position, photos }) {
  const media = state.session.demo ? photos.map(photo => photo.caption === 'recentMealCataloguePhoto'
    ? { ...photo, caption: 'dishIllustration' } : photo) : photos
  const link = {
    href: journalRestaurantHref(meal.date, meal.meal, position) + '/today',
    label: t(dish.restaurantId ? 'recentMealRestaurant' : 'journalViewRestaurant'),
  }
  const dishes = meal.dishes.length > 1 ? '<ul class="recent-meal-dishes">'
    + meal.dishes.map(item => '<li>' + esc(item.name) + '</li>').join('') + '</ul>' : ''
  showDialog(dish.name, formatDate(meal.date) + ' · ' + t(meal.meal), dishMedia(media, true, link) + dishes)
}

function renderRecentMeals() {
  const recommendations = signedIn() && route().screen === 'today'
    ? main.querySelector('.daily-recommendations') : null
  const items = state.recentMeals
  if (!recommendations || !items?.length) {
    recentMealsView?.strip.destroy()
    recentMealsView = null
    return
  }
  if (recentMealsView?.items !== items || recentMealsView.locale !== state.locale) {
    recentMealsView?.strip.destroy()
    const strip = createRecentMealsStrip(items, {
      title: t('recentMeals'), open: t('recentMealOpen'), pause: t('recentMealsPause'), resume: t('recentMealsResume'),
    }, {
      paused: state.recentMealsPaused,
      onPause: paused => { state.recentMealsPaused = paused },
      onOpen: showRecentMeal,
    })
    recentMealsView = { items, locale: state.locale, strip }
    strip.setModalOpen(dialog.open)
  }
  recentMealsView.strip.placeBefore(recommendations)
}

function recommendationTracking(dish, restaurant, target) {
  return target ? ' data-recommendation="' + esc(JSON.stringify({
    date: target.date, slot: target.meal, dish: dish.id, venue: restaurant.id,
  })) + '"' : ''
}

function dailyDishLink(dish, screen = 'dish') {
  return '#' + screen + '/' + esc(dish.id) + (dish.discovery ? '/discovery' : '')
}

function dailyDishTracking(dish, restaurant, target) {
  return dish.discovery ? ' data-discovery="' + esc(dish.discovery) + '"'
    : recommendationTracking(dish, restaurant, target)
}

function suggestionCard(dish, target) {
  const first = dish.restaurants[0]
  const km = dish.discovery && Number.isFinite(first.distanceKm) ? new Intl.NumberFormat(lang(), {
    style: 'unit', unit: 'kilometer', maximumFractionDigits: 1,
  }).format(first.distanceKm) : ''
  return '<a class="suggestion" href="' + dailyDishLink(dish) + '"'
    + dailyDishTracking(dish, first, target) + '>'
    + suggestionMedia(dish)
    + '<div class="suggestion-info"><h3>' + esc(name(dish.name)) + '</h3>'
    + '<p class="suggestion-restaurant">' + esc(name(first.name)) + '</p>'
    + reviewRating(first)
    + (first.dishSource === 'restaurant_name' ? '<small>' + t('namedSpecialtyAvailability') + '</small>' : '')
    + (first.price == null ? '' : '<strong class="suggestion-price">' + esc(priceRange(first)) + '</strong>')
    + (km ? '<small>' + esc(km) + '</small>' : '')
    + (dish.reason ? '<p class="suggestion-reason">' + esc(dish.reason) + '</p>' : '')
    + (realMode && first.score == null ? '<small>' + t('scoreUnavailable') + '</small>' : '') + demoTag() + '</div></a>'
}

function discoverySectionContents(data) {
  if (!data.discoveries && !data.discoveryError) return ''
  return '<div class="section-heading"><h2 id="discovery-heading">' + t('discoveries') + '</h2></div>'
    + (data.discoveryError ? '<p role="status">' + t('discoveriesUnavailable') + '</p>'
      + button('discovery-retry', t('retry'), 'redo')
      : data.discoveries.length ? '<div class="suggestions">'
        + data.discoveries.map(dish => suggestionCard(dish)).join('') + '</div>'
        : '<p class="muted">' + t('discoveriesEmpty') + '</p>')
}

function discoverySection(data) {
  if (!currentDiscoveryContext(data)) return ''
  const content = discoverySectionContents(data)
  return '<section class="daily-discoveries" data-discovery-section aria-labelledby="discovery-heading"'
    + (content ? '' : ' hidden') + '>' + content + '</section>'
}

function dailySuggestions() {
  const data = state.daily
  if (state.preferencesStatus === 'loading') return empty('clock', t('loading'), '')
  if (state.preferencesStatus === 'unavailable') {
    return empty('clock', t('preferencesUnavailable'), '', button('retry-preferences', t('retry')))
  }
  if (!state.preferences.zone && !state.coordinates) {
    if (state.locating) return empty('pin', t('locating'), '', button('area', t('chooseArea'), 'pin'))
    if (realMode) return empty('pin', t('noAreaTitle'), t('noArea'),
      (state.locationError ? '<p class="inline-error" role="alert">' + esc(t(state.locationError)) + '</p>' : '')
      + '<div class="action-row">' + button('position', t('position'), 'near', 'primary')
      + button('area', t('chooseArea'), 'pin') + '</div>')
  }
  if (state.loading === 'today' && !data?.hasArea) return empty('clock', t('loading'), '')
  if (data?.error) return empty('bowl', t(data.error), '', button('daily-retry', t('retry'), 'redo'))
  if (!data || data.status !== 'ready') return empty('bowl', t('catalogTitle'), t(data?.status || state.session.catalog),
    data?.status === 'unavailable' ? button('daily-retry', t('retry'), 'redo') : '')
  if (data.hasCatalog === false) return empty('bowl', t('catalogTitle'), t('catalogEmpty')) + discoverySection(data)
  if (!data.hasArea) return empty('pin', t('noAreaTitle'), t('noArea'), button('area', t('chooseArea'), 'pin'))
  if (data.source === 'pending') return empty('clock', t('dailyPending'), '', button('daily-retry', t('retry'), 'redo'))
  const noSuggestions = !data.suggestions.length ? empty('bowl', t('catalogTitle'), t(data.exhausted ? 'noMoreDishes' : 'empty'),
    realMode ? button('area', t('changeArea'), 'pin') : '') : ''
  if (noSuggestions && !(currentDiscoveryContext(data) && data.discoveries?.length)) {
    return noSuggestions + discoverySection(data)
  }
  const notice = (data.exhausted ? '<p role="status">' + t('noMoreDishes') + '</p>' : '')
    + (data.roundPending ? '<p role="status">' + t('dailyPending') + '</p>' : '')
    + (data.source === 'fallback' && realMode ? '<p role="status">' + t('classicSuggestions') + '</p>' : '')
  const switcher = dailyMapEnabled && realMode ? restaurantViewControl('daily', state.dailyView, 'dailyView') : ''
  if (switcher && state.dailyView === 'map') return switcher + notice + '<div data-daily-map></div>'
  return switcher + notice + (noSuggestions || '<div class="suggestions">'
    + data.suggestions.map(dish => suggestionCard(dish, data.recommendationTarget)).join('') + '</div>')
    + discoverySection(data)
}

function setDailyView(view) {
  if (state.dailyView !== view) {
    state.dailyView = view
    render()
  }
  main.querySelector('[data-action="daily-' + view + '"]')?.focus({ preventScroll: true })
}

function restaurantViewControl(prefix, selected, label) {
  return '<div class="daily-view-control" data-' + prefix + '-view role="group" aria-label="' + esc(t(label)) + '">'
    + ['list', 'map'].map(view => button(prefix + '-' + view, t(view === 'map' ? 'dailyMap' : 'dailyList'),
      view, 'secondary', 'aria-pressed="' + (selected === view) + '"')).join('') + '</div>'
}

function dailyMapPhotos(dish) {
  return dishIllustrations(dish).filter(asset => {
    const url = new URL(asset.url)
    return Boolean(asset.caption) && (
      url.origin === realConfig?.url && url.pathname.startsWith('/storage/v1/object/public/dish-images/')
      || mapValidation && url.origin === 'https://ngpcao-spec.github.io'
        && url.pathname.startsWith('/helpeat-openfreemap-test/assets/'))
  })
}

function dailyMapCard(dish, restaurant) {
  const distance = Number.isFinite(restaurant.distanceKm) ? new Intl.NumberFormat(lang(), {
    style: 'unit', unit: 'kilometer', maximumFractionDigits: 1,
  }).format(restaurant.distanceKm) : ''
  return '<div class="daily-map-dish" data-daily-map-dish="' + esc(dish.id) + '"'
    + (dish.discovery ? dailyDishTracking(dish, restaurant) : '') + '>'
    + dishMedia(dailyMapPhotos(dish), false) + '<div><h3>' + esc(name(dish.name)) + '</h3>'
    + '<p class="suggestion-restaurant">' + esc(name(restaurant.name)) + '</p>'
    + reviewRating(restaurant) + (restaurant.price == null && !distance ? '' : '<p class="daily-map-facts">'
      + (restaurant.price == null ? '' : '<strong>' + esc(priceRange(restaurant)) + '</strong>')
      + (distance ? '<span>' + icon('near') + esc(distance + ' ' + t('dailyMapDistance')) + '</span>' : '') + '</p>')
    + '</div></div><div class="daily-map-actions"><a class="button primary" href="' + dailyDishLink(dish) + '"'
    + dailyDishTracking(dish, restaurant, state.daily.recommendationTarget) + '>' + esc(t('dailyMapDetail')) + '</a>'
    + mapDirectionsButton(restaurant.maps) + '</div>'
}

function mapDirectionsButton(maps) {
  return maps ? '<a class="button secondary" href="' + esc(maps)
    + '" target="_blank" rel="noopener noreferrer">' + icon('external') + esc(t('dailyMapDirections')) + '</a>' : ''
}

function mapOutlet(selector, options, refresh) {
  let view
  let loading
  return {
    mount(outlet, update) {
      if (view) return view.mount(outlet, update)
      outlet.innerHTML = empty('map', t('dailyMapLoading'), '')
      loading ??= import('./daily-map.mjs').then(({ createRestaurantMap }) => {
        view = createRestaurantMap({ t, icon, locate: () => readPosition({ timeout: 8000, maximumAge: 60_000 }),
          ...options })
        refresh()
      }).catch(() => {
        loading = null
        const current = main.querySelector(selector)
        if (current) current.innerHTML = empty('map', t('dailyMapError'), t('dailyMapErrorHelp'),
          button(options.listAction, t('dailyList'), 'list'))
      })
    },
    suspend() { view?.suspend() },
  }
}

const dailyMapView = dailyMapEnabled ? mapOutlet('[data-daily-map]', {
  name, photos: ({ dishes }) => dishes.flatMap(dish => dailyMapPhotos(dish).map(image => image.url)),
  card: (_restaurant, dish) => dailyMapCard(dish, dish.restaurants[0]),
  onCard: watchDailyViews, listAction: 'daily-list',
}, renderDailyMap) : null

function renderDailyMap() {
  const outlet = main.querySelector('[data-daily-map]')
  if (!outlet) return dailyMapView?.suspend()
  const data = state.daily
  const suggestions = currentDiscoveryContext(data) && data.discoveries?.length
    ? (data.mapSuggestions ??= [...data.suggestions, ...data.discoveries]) : data.suggestions
  const { places, missing } = dailyMapPlaces(suggestions)
  if (!places.length) {
    dailyMapView?.suspend()
    if (mapValidation && state.daily.mapAccess !== 'ready') {
      const signIn = state.daily.mapAccess === 'signInRequired'
      outlet.innerHTML = empty('pin', t(signIn ? 'dailyMapPreviewSignIn' : 'dailyMapPreviewUnavailable'),
        t('dailyMapPreviewAccessHelp'), '<div class="action-row"><a class="button secondary" href="/helpeat/#account">'
        + esc(t('dailyMapPreviewOpen')) + '</a>' + button('daily-retry', t('retry'), 'redo')
        + button('daily-list', t('dailyList'), 'list') + '</div>')
      return
    }
    outlet.innerHTML = empty('pin', t('dailyMapNoPositions'), '', button('daily-list', t('dailyList'), 'list'))
    return
  }
  dailyMapView.mount(outlet, { places, missing, suggestions, coordinates: state.coordinates, locale: state.locale })
}

function today() {
  const waitingForArea = realMode && !state.preferences.zone && !state.coordinates
  return hero(true) + '<div class="daily-grid"><section class="daily-recommendations" aria-label="'
    + esc(t('recommendations')) + '"><div class="panel recommendation-panel">' + dailySuggestions() + '</div></section>'
    + currentMeal() + '<div class="daily-refresh"><small>' + t(state.session.demo ? 'demoSource' : 'source') + '</small>'
    + button('refresh', t(realMode ? 'aiRefresh' : 'refresh'), 'redo', 'secondary',
      state.loading === 'today' || state.daily?.roundPending || waitingForArea ? 'disabled' : '')
    + '</div></div>'
}

function weeklyHours(hours, summary = t('weeklyHours')) {
  const weekday = new Intl.DateTimeFormat(lang(), { weekday: 'long', timeZone: 'UTC' })
  const time = minutes => {
    const hour = minutes === 1440 ? 24 : Math.floor(minutes / 60) % 24
    return String(hour).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0')
  }
  return '<details><summary>' + summary + '</summary><ul>'
    + hours.map(day => '<li>' + esc(weekday.format(new Date(Date.UTC(2023, 0, 1 + day.day)))) + ' · '
      + (day.status === 'closed' ? t('closedDay') : day.intervals.map(slot => time(slot.start) + '–' + time(slot.end)).join(', '))
      + '</li>').join('') + '</ul></details>'
}

function directionsLink(maps, label, usePosition = true) {
  return '<a class="button secondary" href="' + esc(maps) + '" rel="noreferrer"'
    + (usePosition ? ' data-directions' : '') + '>' + icon('external') + esc(label) + '</a>'
}

function restaurantDirections(maps, label = t('directions')) {
  if (!realMode || !onIOS) return directionsLink(maps, label, realMode)
  const directions = new URL('comgooglemaps://')
  directions.searchParams.set('saddr', '')
  directions.searchParams.set('daddr', new URL(maps).searchParams.get('destination'))
  return directionsLink(directions.href, label, false)
}

function restaurantIssues(place) {
  return place.issues?.length ? '<details><summary>' + t('issues') + '</summary><ul>'
    + place.issues.map(issue => '<li>' + esc(name(issue)) + '</li>').join('') + '</ul></details>' : ''
}

function streetFoodQualitySlot(place) {
  return realClient && !mapValidation && place.venueType === 'street_food'
    ? '<div class="street-food-quality" data-street-food-quality="' + esc(place.id) + '" hidden></div>' : ''
}

function streetFoodQualityPanel(report) {
  if (!among(report?.language, ['fr', 'vi']) || typeof report.summary !== 'string' || !report.summary.trim()) return ''
  const format = new Intl.NumberFormat(lang(), { maximumFractionDigits: 2 })
  const google = Number.isFinite(report.googleAverage) && report.googleAverage >= 0 && report.googleAverage <= 5
    && Number.isSafeInteger(report.googleCount) && report.googleCount > 0
  const date = typeof report.generatedAt === 'string' ? new Date(report.generatedAt) : null
  return '<section aria-labelledby="street-food-quality-title">'
    + '<h3 id="street-food-quality-title">' + t('qualityReportTitle') + '</h3>'
    + '<small>HOME Reviews' + (date && Number.isFinite(+date)
      ? ' · ' + esc(new Intl.DateTimeFormat(lang(), { dateStyle: 'medium', timeZone: 'Asia/Ho_Chi_Minh' }).format(date)) : '') + '</small>'
    + (google ? '<p class="street-food-quality-score"><strong>' + esc(format.format(report.googleAverage))
      + '</strong> / 5</p>' : '')
    + (report.language !== state.locale ? '<small>' + t('qualityReportOtherLanguage') + '</small>' : '')
    + '<p class="street-food-quality-summary" lang="' + report.language + '">' + esc(report.summary) + '</p></section>'
}

function renderStreetFoodQuality() {
  const slot = main.querySelector('[data-street-food-quality]')
  if (!slot) {
    streetFoodQualityRequest = null
    return
  }
  const id = slot.dataset.streetFoodQuality
  const locale = state.locale
  const key = JSON.stringify([state.session.account.id, id, locale])
  if (streetFoodQualityRequest?.key !== key) {
    streetFoodQualityRequest = { key, promise: api('street-food-quality', 'GET', { id, locale }).catch(() => null) }
  }
  const request = streetFoodQualityRequest
  void request.promise.then(report => {
    if (!slot.isConnected || request !== streetFoodQualityRequest) return
    const panel = streetFoodQualityPanel(report)
    if (panel) {
      slot.innerHTML = panel
      slot.hidden = false
    }
  })
}

function restaurantCard(place, isGroup = false, detail = false) {
  const distance = place.distanceKm == null ? '' : new Intl.NumberFormat(lang(), {
    style: 'unit', unit: 'kilometer', maximumFractionDigits: 1,
  }).format(place.distanceKm)
  const location = [place.address || place.zone, distance].filter(Boolean).join(' · ')
  const specialty = name(place.specialty)
  return '<article class="panel restaurant">'
    + (place.photo ? '<img class="detail-photo" loading="lazy" referrerpolicy="no-referrer" src="'
      + esc(place.photo) + '" alt="' + esc(name(place.name)) + '">' : '')
    + '<div class="section-heading"><div><h3>' + esc(name(place.name)) + '</h3>'
    + '<p>' + esc(location) + '</p>'
    + (place.venueType === 'street_food' ? '<p>' + t('streetFood') + '</p>' : '')
    + (specialty ? '<p>' + t('specialty') + ' · ' + esc(specialty) + '</p>' : '')
    + (place.specialtySource === 'restaurant_name' ? '<p>' + t('namedSpecialtyAvailability') + '</p>' : '')
    + (realMode && place.score == null ? '<p>' + t('scoreUnavailable') + '</p>' : '') + demoTag() + '</div>'
    + (realMode ? reviewRating(place) : place.score == null ? '' : '<span class="score" title="' + t('demoScore') + '">'
      + icon('star') + esc(place.score) + '/' + esc(place.scoreMax ?? 100) + '</span>') + '</div>'
    + (place.price == null ? '' : '<p>' + esc(priceRange(place)) + (isGroup ? ' ' + t('perPerson') : '') + '</p>')
    + (place.hours?.length ? weeklyHours(place.hours)
      : realMode && place.mealSlotsKnown === false ? '<p>' + t('serviceUnknown') + '</p>' : '')
    + (isGroup ? (place.total == null ? '<p>' + t('budgetUnknown') + '</p>'
      : '<p>' + t(state.session.demo ? 'demoTotal' : 'estimatedTotal') + ' · <strong>' + esc(price(place.total)) + '</strong></p>')
      + (place.capacity == null ? '<p>' + t('capacityUnknown') + '</p>' : '<p>' + t('capacity') + ' · ' + esc(place.capacity) + '</p>')
      + '<details><summary>' + t('menu') + '</summary><ul>'
      + place.menu.map(item => '<li>' + esc(name(item)) + '</li>').join('') + '</ul></details>' : '')
    + restaurantIssues(place) + (detail ? streetFoodQualitySlot(place) : '')
    + (place.maps ? restaurantDirections(place.maps) : '') + '</article>'
}

function dishDetailRestaurant(place) {
  const address = place.address || place.zone
  const distance = Number.isFinite(place.distanceKm) ? new Intl.NumberFormat(lang(), {
    style: 'unit', unit: 'kilometer', maximumFractionDigits: 1,
  }).format(place.distanceKm) : ''
  const specialty = name(place.specialty)
  const row = (symbol, value) => value ? '<p>' + icon(symbol) + '<span>' + esc(value) + '</span></p>' : ''
  return '<section class="dish-detail-restaurant">'
    + '<div class="dish-detail-restaurant-media"><span class="dish-placeholder">' + icon('pin') + '</span>'
    + (place.photo ? '<img class="dish-detail-restaurant-photo" loading="lazy" decoding="async" referrerpolicy="no-referrer" src="'
      + esc(place.photo) + '" alt="">' : '') + '</div>'
    + '<div class="dish-detail-restaurant-info"><h2>' + esc(name(place.name)) + '</h2>'
    + (realMode ? reviewRating(place) : Number.isFinite(place.score) ? '<span class="dish-detail-score" title="' + t('demoScore')
      + '">' + icon('star') + esc(formatHomeScore(place.score, place.scoreMax ?? 100)) + '</span>' : '') + demoTag()
    + '<div class="dish-detail-facts">' + row('pin', address) + row('near', distance)
    + row('cloche', specialty ? t('specialty') + ' · ' + specialty : '')
    + (place.hours?.length ? weeklyHours(place.hours, icon('clock') + '<span>' + t('dishHours') + '</span>' + icon('chevron'))
      : realMode && place.mealSlotsKnown === false ? row('clock', t('serviceUnknown')) : '')
    + (place.price == null ? '' : row('wallet', priceRange(place))) + '</div>'
    + (place.specialtySource === 'restaurant_name' ? '<small>' + t('namedSpecialtyAvailability') + '</small>' : '')
    + restaurantIssues(place) + '</div>' + streetFoodQualitySlot(place) + '</section>'
}

function dishContext(id) {
  const detail = state.dailyDetail
  const discovery = route().slot === 'discovery'
  if (detail?.id === id && detail.target === state.target && detail.discovery === discovery) return detail.data
  if (discovery) {
    const data = state.daily
    return currentDiscoveryContext(data) ? { ...data, suggestions: data.discoveries } : null
  }
  return state.daily
}

function dishPage(id, addresses) {
  const dish = dishContext(id)?.suggestions?.find(item => item.id === id)
  if (state.loading === 'today' && !dish) return empty('clock', t('loading'), '')
  if (!dish) return '<a class="back" href="#today">' + icon('back') + t('back') + '</a>'
    + empty('bowl', t('dishUnavailable'), '')
  const [restaurant, ...alternatives] = dish.restaurants
  const back = '<a class="back" href="' + (addresses ? dailyDishLink(dish) : '#today') + '">' + icon('back') + t('back') + '</a>'
  if (addresses) return back + heading(t('other'), name(dish.name), 'pin')
    + (alternatives.length ? alternatives.map(place => restaurantCard(place)).join('') : empty('pin', t('otherEmpty'), ''))

  const dishAction = 'data-id="' + esc(id) + '"'
  return '<article class="dish-detail">' + back
    + '<div class="dish-detail-heading"><span class="heading-icon">' + icon('bowl') + '</span><div><h1>'
    + esc(name(dish.name)) + '</h1><p>' + t('best') + '</p></div></div>'
    + suggestionMedia(dish, true) + dishDetailRestaurant(restaurant)
    + '<div class="dish-detail-actions">' + button('confirm-dish', t('confirm'), 'check', 'primary', dishAction)
    + '<div class="dish-detail-secondary">' + (restaurant.maps ? restaurantDirections(restaurant.maps) : '')
    + button('plan-dish', t('plan'), 'clock', 'secondary', dishAction) + '</div>'
    + '<a class="dish-detail-alternatives" href="' + dailyDishLink(dish, 'addresses') + '">' + icon('pin')
    + '<span>' + t('other') + '</span>' + icon('chevron') + '</a></div></article>'
}

function journal() {
  const data = state.journal
  const entriesByDate = new Map()
  if (data?.entries) {
    entriesByDate.set(state.session.today, new Map())
    for (const entry of data.entries) {
      if (!entriesByDate.has(entry.date)) entriesByDate.set(entry.date, new Map())
      entriesByDate.get(entry.date).set(entry.meal, entry)
    }
  }
  const lookup = journalCatalogue(state.journalCatalogue?.restaurants ?? [], state.preferences.zone, state.coordinates)
  return '<div class="journal-screen">' + heading(t('journal'), state.session.demo ? t('demoJournal') : '', 'book')
    + '<div class="journal-actions">' + button('photo', t('photo'), 'camera', 'primary',
      state.session.journalPhoto || state.session.photo ? '' : 'disabled title="' + t('photoUnavailable') + '"')
    + '</div>'
    + (data?.error ? empty('book', t(data.error), '', button('journal-retry', t('retry'), 'redo')) : '')
    + (!data ? '<p role="status">' + t('loading') + '</p>' : '')
    + [...entriesByDate].sort(([a], [b]) => b.localeCompare(a)).map(([date, slotsOnDate]) =>
      '<section class="journal-day"><h2>' + esc(formatDate(date)) + '</h2>'
      + slots.map(meal => {
        const entry = slotsOnDate.get(meal)
        if (!entry) return date === state.session.today ? '<div class="journal-missing">' + icon(journalIcons[meal])
          + '<span>' + t(meal) + '</span><span class="status">' + t('missing') + '</span></div>' : ''
        return '<article class="panel journal-meal">' + entry.dishes.map((dish, index) => {
          const { images: [image, ...backups], restaurant } = lookup(dish)
          const restaurantName = name(restaurant?.name)
          const href = journalRestaurantHref(date, meal, index)
          return '<div class="journal-dish"><a class="journal-media" href="' + href + '" aria-label="'
            + esc(t('journalViewRestaurant') + ' · ' + dish.name) + '">'
            + '<span class="dish-placeholder">' + icon('bowl') + '</span>'
            + (image ? '<img class="journal-dish-image" src="' + esc(image) + '" alt="" loading="lazy" decoding="async"'
              + ' referrerpolicy="no-referrer" data-images="' + esc(JSON.stringify(backups)) + '">' : '')
            + '</a>'
            + '<button class="journal-edit" type="button" data-action="edit-meal" data-date="' + date
            + '" data-meal="' + meal + '"><span class="journal-meal-slot">' + icon(journalIcons[meal]) + t(meal) + '</span>'
            + '<strong>' + esc(dish.name) + '</strong>'
            + (restaurantName ? '<small class="journal-restaurant-name">' + esc(restaurantName) + '</small>' : '')
            + (index === 0 && entry.status !== 'confirmed' ? '<span class="status planned">' + t(entry.status) + '</span>' : '')
            + '</button></div>'
        }).join('') + '</article>'
      }).join('') + '</section>').join('')
    + (data?.from ? '<div class="journal-actions">' + button('older', t('older'), 'clock') + '</div>' : '') + '</div>'
}

function journalRestaurants() {
  const fromToday = route().from === 'today'
  const back = '<a class="back" href="#' + (fromToday ? 'today' : 'journal') + '">' + icon('back') + t('back') + '</a>'
  const selected = state.journalAddress
  if (selected?.key !== location.hash) return back + empty('clock', t('loading'), '')
  if (selected.error) return back + empty('pin', t(selected.error), '',
    button('journal-address-retry', t('retry'), 'redo'))
  if (!selected.dish) return back + empty('bowl', t('dishUnavailable'), '')
  const title = back + heading(selected.dish.name,
    fromToday && !selected.dish.restaurantId ? t('recentMealRestaurantChoices') : '', 'pin')
  const catalogue = state.journalCatalogue
  if (!catalogue) return title + empty('clock', t('loading'), '')
  if (catalogue.status !== 'ready') return title + empty('pin', t(catalogue.status), '',
    button('journal-address-retry', t('retry'), 'redo'))
  const { restaurant, restaurants } = journalCatalogue(catalogue.restaurants,
    state.preferences.zone, state.coordinates)(selected.dish)
  if (selected.dish.restaurantId) return title + (restaurant ? restaurantCard(restaurant, false, true)
    : empty('pin', t('journalVenueUnavailable'), ''))
  const hasArea = state.preferences.zone || state.coordinates
  return title + (restaurants.length ? restaurants.map(place => restaurantCard(place)).join('')
    : empty('pin', t(hasArea ? 'journalNoRestaurants' : 'noAreaTitle'), hasArea ? '' : t('noArea'),
      button('area', t(hasArea ? 'changeArea' : 'chooseArea'), 'pin')))
}

function outing() {
  if (productionOuting && state.outingAccess === 'denied') {
    return heading(t('outingTitle'), t('outingIntro'), 'group') + empty('group', t('forbidden'), '')
  }
  if (localOuting || outingPilot && realMode || productionOuting && state.outingAccess === 'granted') return outingV12()
  if (productionOuting && state.outingAccess !== 'denied') {
    return heading(t('outingTitle'), t('outingIntro'), 'group')
      + (state.outingAccess === 'unavailable'
        ? empty('group', t('outingUnavailable'), '', button('outing-retry', t('retry'), 'redo'))
        : '<p role="status">' + t('loading') + '</p>')
  }
  const values = state.outingInput ?? { party: 2, budget: '', zone: state.preferences.zone, wish: '' }
  const data = state.outing
  return heading(t('outingTitle'), t('outingIntro'), 'group')
    + '<form id="outing-form" class="panel form-panel"><div class="form-grid"><label>' + t('party')
    + '<input name="party" type="number" min="2" max="100" required value="' + esc(values.party) + '"></label><label>' + t('budget')
    + '<input name="budget" type="number" min="1" max="100000000" inputmode="numeric" required value="' + esc(values.budget) + '"></label>'
    + '<label>' + t('region') + '<input name="zone" list="known-zones" maxlength="150" value="' + esc(values.zone)
    + '" placeholder="' + t(state.coordinates ? 'near' : 'areaExample') + '"' + (state.coordinates ? '' : ' required') + '></label>'
    + '<label>' + t('wish') + '<input name="wish" maxlength="180" value="' + esc(values.wish) + '" placeholder="' + t('wishExample') + '"></label>'
    + '</div><datalist id="known-zones">' + zoneOptions() + '</datalist>'
    + '<button class="button primary"' + (state.loading === 'outing' ? ' disabled' : '') + '>'
    + icon('search') + t(state.loading === 'outing' ? 'loading' : 'find') + '</button></form>'
    + (data ? '<section class="outing-results"><h2>' + t('outingResults') + '</h2>'
      + (data.error ? empty('group', t(data.error), '')
        : data.status !== 'ready' ? empty('group', t('catalogTitle'), t(data.status))
          : data.hasCatalog === false ? empty('group', t('catalogTitle'), t('catalogEmpty'))
          : !data.suggestions.length ? empty('group', t('groupEmpty'), '',
            realMode ? button('outing-area', t('changeArea'), 'pin') : '')
            : data.suggestions.map(place => restaurantCard(place, true)).join('')) + '</section>' : '')
}

function formatHomeScore(score, scale = 6) {
  return new Intl.NumberFormat(lang(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(score) + '/' + scale
}

function outingReportDate(report) {
  const date = new Date(report.date ?? '')
  return Number.isFinite(+date) ? '<p class="outing-analysis-date">' + t('outingReportDate')
    + ' · <time datetime="' + date.toISOString() + '">' + esc(new Intl.DateTimeFormat(lang(), {
      dateStyle: 'medium', timeZone: 'Asia/Ho_Chi_Minh',
    }).format(date)) + '</time></p>' : ''
}

function outingScores(report) {
  if (!report) return ''
  return '<ul class="outing-scores" aria-label="' + t('score') + '">'
    + [['quality', 'chef'], ['service', 'cloche'], ['ambiance', 'chair']].map(([key, symbol]) =>
      '<li>' + icon(symbol) + '<div><span>' + t('outingReport_' + key) + '</span>'
      + '<strong>' + esc(formatHomeScore(report.scores[key])) + '</strong></div></li>').join('') + '</ul>'
}

function outingReportPoints(title, points, full = false) {
  if (!points.length) return ''
  return '<section class="outing-points"><h4>' + t(title) + '</h4><ul>'
    + points.map(point => '<li>' + icon('quote') + '<div>'
      + (full && ['quality', 'service', 'ambiance', 'price'].includes(point.category)
        ? '<small>' + t('outingReport_' + point.category) + '</small>' : '')
      + '<p>' + esc(point.text) + '</p></div>'
      + (Number.isSafeInteger(point.reviews) && point.reviews > 0
        ? '<span class="outing-review-count">' + icon('comment') + esc(point.reviews)
          + ' ' + t('outingReportReviews') + '</span>' : '') + '</li>').join('') + '</ul></section>'
}

function openOutingReport(id) {
  const place = findOutingRestaurant(state.outingHistory, id)
  const report = place?.report
  if (!report) return
  const hasValue = [...report.positive, ...report.negative].some(point => point.category === 'price')
  showDialog(place.name, '', '<div class="outing-report-body">' + outingReportDate(report) + outingScores(report)
    + (hasValue ? '' : '<p class="outing-analysis-date">' + t('outingValueUnknown') + '</p>')
    + outingReportPoints('outingPositive', report.positive, true)
    + outingReportPoints('outingNegative', report.negative, true) + '</div>')
}

function reviewRating({ score, scoreMax, reviewCount }) {
  if (scoreMax !== 5 || !Number.isFinite(score) || score < 1 || score > 5 || !(reviewCount > 0)) return ''
  // Match the HOME Reviews establishment header before localizing the decimal separator.
  const number = formatHomeScore(Number(score.toFixed(1)), 5)
  const star = icon('star')
  const stars = Array.from({ length: 5 }, (_, index) => {
    const fill = Math.round(100 * Math.max(0, Math.min(1, score - index)))
    return '<span class="review-star" style="--star-fill:' + fill + '%">' + star + '<span>' + star + '</span></span>'
  }).join('')
  return '<div class="review-rating"><div><b>' + esc(number) + '</b>'
    + '<span class="review-stars" aria-hidden="true">' + stars + '</span></div>'
    + '<small>HOME Reviews · ' + esc(reviewCount) + ' ' + t('outingReportReviews') + '</small></div>'
}

function outingDirectionsUrl(place) {
  const destination = place.coordinates ? place.coordinates.latitude + ',' + place.coordinates.longitude
    : [place.name, place.address].filter(Boolean).join(', ')
  if (!destination) return ''
  const maps = new URL('https://www.google.com/maps/dir/')
  maps.searchParams.set('api', '1')
  maps.searchParams.set('destination', destination)
  if (place.placeId) maps.searchParams.set('destination_place_id', place.placeId)
  return maps.href
}

function outingV12Card(place) {
  const distance = place.distanceKm == null ? '' : new Intl.NumberFormat(lang(), {
    style: 'unit', unit: 'kilometer', maximumFractionDigits: 1,
  }).format(place.distanceKm)
  const labels = outingSpecialties[state.locale]
  const specialties = [...new Set(place.specialties.map(value => {
    const key = value.trim().toLowerCase()
    return Object.hasOwn(labels, key) ? labels[key] : value
  }))]
  const suggestedDishes = Array.isArray(place.suggestedDishes)
    ? [...new Set(place.suggestedDishes.filter(dish => typeof dish === 'string').map(dish => dish.trim()).filter(Boolean))]
    : []
  const scheduledOpen = place.opening === 'scheduled_open'
  const hoursLabel = icon('clock') + '<span class="' + (scheduledOpen ? 'outing-scheduled-open' : '') + '">'
    + t(scheduledOpen ? 'outingScheduledOpen' : 'outingHoursUnknown') + '</span>'
  const maps = outingDirectionsUrl(place)
  return '<article class="outing-restaurant"'
    + (outingMapEnabled ? ' id="outing-restaurant-' + esc(place.id) + '"' : '')
    + '><div class="outing-cover' + (place.photo ? ' has-photo' : '') + '">'
    + (place.photo ? '<img class="outing-photo" loading="lazy" decoding="async" referrerpolicy="no-referrer" src="'
      + esc(place.photo) + '" alt="">' : '') + '<h3>' + esc(place.name) + '</h3></div>'
    + '<div class="outing-card-body"><div class="outing-overview"><div class="outing-overview-top">'
    + '<div class="outing-ratings">' + reviewRating(place) + '</div>'
    + '<div class="outing-location">'
    + (distance ? '<p>' + icon('pin') + '<strong>' + esc(distance) + '</strong></p>' : '')
    + (place.address ? '<p>' + icon('map') + '<span>' + esc(place.address) + '</span></p>' : '')
    + (maps ? '<div class="outing-directions">' + restaurantDirections(maps, t('outingDirections')) + '</div>' : '')
    + '</div></div><div class="outing-overview-bottom">'
    + (specialties.length ? '<p>' + icon('utensils') + '<span>' + t('specialty') + ' · '
      + esc(specialties.join(', ')) + '</span></p>' : '')
    + '<div class="outing-hours">' + (place.hours.length ? weeklyHours(place.hours, hoursLabel
      + icon('chevron')) : '<p>' + hoursLabel + '</p>') + '</div></div></div>'
    + (place.reason ? '<section class="outing-why"><h4>' + t('outingWhy') + ' <span class="outing-ai-badge">'
      + icon('sparkles') + t('outingAiBadge') + '</span></h4><div class="outing-why-body">'
      + icon('sparkles') + '<p>' + esc(place.reason) + '</p></div></section>' : '')
    + (suggestedDishes.length ? '<section class="outing-suggested-dishes"><h4>' + icon('utensils')
      + t('outingSuggestedDishes') + '</h4><ul>'
      + suggestedDishes.map(dish => '<li>' + esc(dish) + '</li>').join('') + '</ul></section>' : '')
    + outingScores(place.report)
    + (place.report ? outingReportPoints('outingPositive', place.report.positive.slice(0, 3))
      + '<div class="outing-report-access">' + outingReportDate(place.report)
      + '<button type="button" class="outing-report-link" data-action="outing-report" data-id="' + esc(place.id)
      + '" aria-haspopup="dialog">' + t('outingReport') + icon('chevron') + '</button></div>'
      : '<p class="outing-analysis-date">' + t('outingNoReport') + '</p>')
    + '<div class="outing-practical">'
    + '<p>' + icon('group') + '<span>' + (place.capacity == null ? t('capacityUnknown')
      : t('capacity') + ' · ' + esc(place.capacity)) + '</span></p>'
    + (place.match === 'name_hint' ? '<p>' + icon('utensils') + '<span>' + t('namedSpecialtyAvailability') + '</span></p>' : '')
    + (place.unmet.length ? '<p>' + icon('info') + '<span><strong>' + t('outingUnmet') + '</strong> · '
      + esc(place.unmet.join(' · ')) + '</span></p>' : '') + '</div>'
    + (place.phone && /^\+?[\d ().-]{7,24}$/.test(place.phone)
      ? '<div class="action-row outing-actions"><a class="button secondary" href="tel:'
        + esc(place.phone.replace(/[^+\d]/g, '')) + '">' + icon('phone') + esc(place.phone) + '</a></div>' : '')
    + '</div></article>'
}

function outingMapCard(place, _dish, coordinates) {
  const km = place.distanceKm ?? distance(coordinates, place.mapPosition)
  const distanceLabel = Number.isFinite(km) && km >= 0 ? new Intl.NumberFormat(lang(), {
    style: 'unit', unit: 'kilometer', maximumFractionDigits: 1,
  }).format(km) : ''
  const budget = place.budgetPerPersonVnd ?? realClient?.catalogueBudget?.(place.id)
  const budgetLabel = Number.isFinite(budget) && budget > 0 ? t('outingMapBudget').replace('{price}', price(budget)) : ''
  const rating = reviewRating(place) || '<small>' + esc(place.reviewCount > 0
    ? 'HOME Reviews · ' + place.reviewCount + ' ' + t('outingReportReviews') : t('scoreUnavailable')) + '</small>'
  return '<div class="daily-map-dish outing-map-restaurant" data-outing-map-restaurant="' + esc(place.id) + '">'
    + (place.photo ? '<img class="outing-map-photo" src="' + esc(place.photo)
      + '" alt="" decoding="async" referrerpolicy="no-referrer">' : '')
    + '<div><h3>' + esc(place.name) + '</h3>' + rating
    + (place.address ? '<p class="outing-map-address">' + icon('pin') + '<span>' + esc(place.address) + '</span></p>' : '')
    + (distanceLabel || budgetLabel ? '<p class="daily-map-facts">'
      + (distanceLabel ? '<span>' + icon('near') + esc(distanceLabel + ' ' + t('dailyMapDistance')) + '</span>' : '')
      + (budgetLabel ? '<strong>' + esc(budgetLabel) + '</strong>' : '') + '</p>' : '')
    + '</div></div><div class="daily-map-actions">'
    + button('outing-map-detail', t('dailyMapDetail'), '', 'primary', 'data-id="' + esc(place.id) + '"')
    + mapDirectionsButton(outingDirectionsUrl(place)) + '</div>'
}

const outingMapView = outingMapEnabled ? mapOutlet('[data-outing-map]', {
  name: value => value, photos: ({ restaurant }) => restaurant.photo ? [restaurant.photo] : [],
  card: outingMapCard, listAction: 'outing-list', selectMessage: 'outingMapSelect', keepSelection: false,
}, renderOutingMap) : null

function renderOutingMap() {
  const outlet = main.querySelector('[data-outing-map]')
  if (!outlet) return outingMapView?.suspend()
  const pages = state.outingHistory.pages
  const { places, missing } = outingMapPlaces(pages)
  if (!places.length) {
    outingMapView.suspend()
    outlet.innerHTML = empty('pin', t('dailyMapNoPositions'), '', button('outing-list', t('dailyList'), 'list'))
    return
  }
  outingMapView.mount(outlet, { places, missing, suggestions: pages,
    coordinates: state.outingCoordinates ?? state.coordinates, locale: state.locale })
}

function setOutingView(view, id) {
  if (id || state.outingDetail || state.outingView !== view) {
    state.outingDetail = Boolean(id)
    if (!id) state.outingView = view
    render()
  }
  const place = id && document.getElementById('outing-restaurant-' + id)
  if (place) {
    place.tabIndex = -1
    place.focus({ preventScroll: true })
    place.scrollIntoView({ block: 'start' })
    return
  }
  main.querySelector('[data-outing-view] [data-action="outing-' + view + '"]')?.focus({ preventScroll: true })
}

function outingResultBatch(page) {
  const section = (label, places) => places.length ? '<section class="outing-result-group"><h2>' + t(label) + '</h2>'
    + places.map(outingV12Card).join('') + '</section>' : ''
  return '<div class="outing-result-batch">'
    + (page.source==='ai'||page.source==='cache'?'':'<p class="muted">' + t('outingPresel') + '</p>')
    + (page.radius > 5 ? '<p class="muted">' + t('outingExpanded').replace('{km}',esc(page.radius)) + '</p>' : '')
    + section('outingMain', page.main) + section('outingAlternatives', page.alternatives) + '</div>'
}

function outingMoreActions(page, busy) {
  return page.more ? '<div class="action-row">'
    + button('outing-more', t(busy ? 'loading' : 'outingMore'), '', 'secondary', busy ? 'disabled' : '') + '</div>'
    : '<p class="muted" role="status">' + t('outingNoMore') + '</p>'
}

function outingResultsContent(history, page, busy) {
  if (page.unresolved) return empty('group', t('outingRephrase'), '')
  if (!page.main.length && !page.alternatives.length) return empty('group', t('outingEmptyV12'), '')
  const view = state.outingDetail ? 'list' : state.outingView
  const switcher = outingMapEnabled ? restaurantViewControl('outing', view, 'outingMapView') : ''
  return switcher + (switcher && view === 'map' ? '<div data-outing-map></div>'
    : history.pages.map(outingResultBatch).join(''))
    + '<div data-outing-more-controls>' + outingMoreActions(page, busy) + '</div>'
}

function outingV12() {
  const values = state.outingInput ?? { party: 2, mode: state.preferences.zone ? 'zone' : 'gps', zone: state.preferences.zone,
    ...defaultOutingVisit(), wish: '' }
  const visitDateTime = values.visitDateTime ?? outingVisit(values)?.visitDateTime
  const history = state.outingHistory
  const data = lastOutingPage(history)
  const busy = state.outingPending
  const options = (name, valuesList) => valuesList.map(value=>'<option value="' + value + '"'
    + (values[name] === value ? ' selected' : '') + '>' + t('outing_' + value) + '</option>').join('')
  return heading(t('outingTitle'), t(mapValidation && outingMapEnabled ? 'outingMapPreviewIntro'
    : localOuting ? 'outingPreview' : 'outingIntro'), 'group')
    + '<form id="outing-v12-form" class="panel form-panel"><fieldset class="form-grid"' + (busy?' disabled':'') + '>'
    + '<label>' + t('party') + '<input name="party" type="number" min="2" max="100" required value="' + esc(values.party) + '"></label>'
    + '<label>' + t('region') + '<select name="mode">' + options('mode', ['gps','zone']) + '</select></label>'
    + '<label data-outing-field="zone"' + (values.mode==='zone'?'':' hidden') + '>' + t('outing_zone')
    + '<input name="zone" maxlength="150" list="outing-zones" value="' + esc(values.zone) + '"'
    + (values.mode==='zone'?' required':'') + '></label><datalist id="outing-zones">'
    + [...new Set([...(state.outingZones ?? []),...state.session.zones])].map(zone=>'<option value="' + esc(zone) + '"></option>').join('')
    + '</datalist><div class="outing-schedule"><label>' + t('outingDate')
    + '<span class="outing-date-control"><input type="date" name="date" value="' + esc(values.date) + '"'
    + (values.moment==='now'?' readonly':' required') + '>'
    + '<span class="outing-date-display" aria-hidden="true"><span data-outing-date>'
    + esc(displayOutingDate(values.date)) + '</span>' + icon('today') + '</span></span></label>'
    + '<label>' + t('outingMoment') + '<select name="moment">'
    + options('moment', outingMoments) + '</select></label>'
    + '<label data-outing-field="time"' + (values.moment==='custom'?'':' hidden') + '>' + t('outingCustomTime')
    + '<input type="time" name="time" value="' + esc(values.time) + '"'
    + (values.moment==='custom'?' required':'') + '></label></div>'
    + '<input type="hidden" name="visitDateTime" value="' + esc(visitDateTime) + '">'
    + '<output class="outing-wish" data-outing-visit aria-live="polite">' + outingTimeSummary(visitDateTime) + '</output>'
    + '<label class="outing-wish">' + t('wish') + '<textarea name="wish" maxlength="500" rows="2" placeholder="'
    + esc(t('outingWishExample')) + '">' + esc(values.wish) + '</textarea></label></fieldset>'
    + '<button class="button primary"' + (busy?' disabled':'') + '>' + icon('search')
    + t('find') + '</button></form>'
    + (state.outingError ? '<div class="outing-results" role="alert">' + empty('group', t(state.outingError),
      state.outingError === 'dailyMapPreviewSignIn' ? t('dailyMapPreviewAccessHelp') : '',
      state.outingError === 'dailyMapPreviewSignIn' ? '<a class="button secondary" href="/helpeat/#account">'
        + esc(t('dailyMapPreviewOpen')) + '</a>' : '') + '</div>' : '')
    + (data ? '<div class="outing-results" aria-live="polite">'
      + outingResultsContent(history, data, busy) + '</div>' : '')
    + (state.outingOtherSaved ? '<div class="action-row">'
      + button('outing-other-saved', t('outingOtherSaved'), '', 'secondary', busy ? 'disabled' : '') + '</div>' : '')
    + (outingPilot ? '<div class="action-row">' + button('outing-logout', t('logout')) + '</div>' : '')
}

function outingTimeSummary(visitDateTime) {
  return visitDateTime ? t('outingVisitSummary').replace('{visit}', outingVisitLabel(visitDateTime, lang())) : t('invalidOutingTime')
}

function displayOutingDate(date) {
  return outingDateLabel(date, lang()) || t('outingChooseDate')
}

function updateOutingVisit(form) {
  const { date, moment, time, visitDateTime } = form.elements
  const visit = outingVisit({ date: date.value, moment: moment.value, time: time.value })
  date.readOnly = moment.value === 'now'
  date.required = !date.readOnly
  if (date.readOnly && visit) date.value = visit.date
  time.required = moment.value === 'custom'
  time.closest('label').hidden = !time.required
  const timeField = time.required ? time : date
  date.setCustomValidity('')
  time.setCustomValidity('')
  if (!visit) timeField.setCustomValidity(t('invalidOutingTime'))
  visitDateTime.value = visit?.visitDateTime ?? ''
  form.querySelector('[data-outing-date]').textContent = displayOutingDate(date.value)
  form.querySelector('[data-outing-visit]').textContent = outingTimeSummary(visitDateTime.value)
}

async function requestOuting(body) {
  if (!localOuting) return api('outing-v12', 'POST', body)
  const response = await fetch('./api/outing-v12', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, client: 'helpeat' }),
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error ?? 'outingUnavailable')
  return data
}

async function loadOutingZones() {
  if (!productionOuting && !localOuting && !outingPilot || state.outingZones || state.outingAccess === 'loading'
    || state.outingAccess === 'denied') return
  state.outingAccess = 'loading'
  try {
    state.outingZones = (await requestOuting({ action: 'zones', locale: state.locale })).zones
    state.outingAccess = 'granted'
  } catch (error) {
    state.outingAccess = error.message === 'forbidden' ? 'denied' : 'unavailable'
  }
  if (route().screen !== 'outing') return
  if (productionOuting) render()
  else if (state.outingZones) {
    const list = document.querySelector('#outing-zones')
    if (list) list.innerHTML = [...new Set([...state.outingZones, ...state.session.zones])]
      .map(zone=>'<option value="' + esc(zone) + '"></option>').join('')
  }
}

function outingHistoryKey() {
  return 'helpeat-outing-history-v1:' + location.pathname + ':' + state.session.account.id
}

function restoreOutingHistory(preferFormerPilot = false) {
  const key = outingHistoryKey()
  const saved = productionOuting ? readSavedOutingHistory(key, preferFormerPilot)
    : { history: readOutingHistory(key), formerPilot: false, hasOther: false }
  state.outingHistory = saved.history
  state.outingHistoryFormerPilot = saved.formerPilot
  state.outingOtherSaved = saved.hasOther
  state.outingInput = saved.history?.criteria ?? null
}

function updateOutingHistory(history, continuing = false) {
  state.outingHistory = history
  if (!signedIn()) return
  const key = outingHistoryKey()
  if (!continuing) {
    state.outingHistoryFormerPilot = false
    state.outingOtherSaved = Boolean(history && productionOuting && readOutingHistory(key + ':storage'))
  }
  saveOutingHistory(key + (state.outingHistoryFormerPilot ? ':storage' : ''), history)
}

function showOutingResults(reveal = false, append = false) {
  const results = main.querySelector('.outing-results')
  const batch = results?.querySelector('[data-outing-more-controls]')?.previousElementSibling
  const switcher = !append || results?.querySelector('[data-outing-map]')
    ? results?.querySelector('[data-outing-view]') : null
  const target = switcher ?? batch?.querySelector('h2') ?? results
  if (!target) return
  target.tabIndex = -1
  target.focus({ preventScroll: true })
  target.scrollIntoView({ block: 'start' })
  if (reveal) revealOutingCards(results, nav)
}

function updateOutingMore(append = false) {
  const controls = main.querySelector('[data-outing-more-controls]')
  if (!controls) return render()
  const page = lastOutingPage(state.outingHistory)
  if (append) {
    if (main.querySelector('[data-outing-map]')) renderOutingMap()
    else controls.insertAdjacentHTML('beforebegin', outingResultBatch(page))
  }
  controls.innerHTML = outingMoreActions(page, state.outingPending)
  for (const input of main.querySelectorAll('#outing-v12-form fieldset, #outing-v12-form button.primary, [data-action="outing-other-saved"]')) {
    input.disabled = state.outingPending
  }
}

async function searchOutingV12(values, trigger) {
  if (state.outingPending) return
  const previous = state.outingHistory
  const more = !values
  let request = more ? moreOutingRequest(previous) : null
  if (more && !request) return
  const locale = state.locale
  if (!more) {
    state.outingInput = values
    state.outingDetail = false
  }
  state.outingPending = true
  state.outingError = ''
  state.stopOutingWait = more ? null : startOutingWait(outingWaitMessages[locale], trigger)
  let addedResults = false
  try {
    if (more) updateOutingMore()
    else {
      render()
      let origin = null
      if (values.mode === 'gps') {
        try {
          const { coords } = await readPosition({ enableHighAccuracy: true, maximumAge: 30_000, timeout: 8_000 })
          origin = { latitude: coords.latitude, longitude: coords.longitude }
          if (outingMapEnabled) state.outingCoordinates = { lat: coords.latitude, lng: coords.longitude }
        } catch { throw new Error('outingGpsUnavailable') }
      }
      request = { ...values, origin, locale }
    }
    const data = await requestOuting(more ? request : { ...request, seen: [] })
    if (!more && previous && (['fallback', 'pending'].includes(data.source)
      || data.source === 'presel' && (data.main?.length || data.alternatives?.length))) throw Error('outingUnavailable')
    const history = addOutingPage(more ? previous : null, request, data)
    updateOutingHistory(history, more)
    addedResults = !more || history.pages.length > previous.pages.length
  } catch (error) {
    if (previous) announce(t(error.message), true)
    else state.outingError = error.message
  } finally {
    const onOuting = route().screen === 'outing'
    const result = lastOutingPage(state.outingHistory)
    const found = onOuting && addedResults && !more && result && !result.unresolved
      && (result.main.length > 0 || result.alternatives.length > 0)
    const reveal = state.stopOutingWait?.(found ? t('outingFound') : undefined)
    state.stopOutingWait = null
    state.outingPending = false
    if (onOuting) {
      if (more) updateOutingMore(addedResults)
      else render()
      if (addedResults && !dialog.open) showOutingResults(reveal, more)
    }
  }
}

function modeLink() {
  if (!realConfig) return ''
  const url = new URL(location.pathname, location.origin)
  if (realMode) url.searchParams.set('mode', 'demo')
  return '<a class="button secondary" href="' + esc(url.pathname + url.search) + '">'
    + t(realMode ? 'openDemo' : 'openReal') + '</a>'
}

function privacyLink() {
  return '<a class="button secondary" href="./privacy.html#' + state.locale + '">' + t('privacy') + '</a>'
}

function habitsPanel() {
  if (!realMode) return ''
  const habits = state.habits
  const list = (items, getName) => '<ul>' + items.map(item => '<li>' + esc(getName(item))
    + ' · ' + esc(item.count) + '</li>').join('') + '</ul>'
  let content = '<p role="status">' + t('loading') + '</p>'
  if (habits?.error) content = '<p>' + t(habits.error) + '</p>'
  else if (habits && !habits.dishes.length) content = '<p>' + t('habitsEmpty') + '</p>'
  else if (habits) {
    content = list(habits.dishes, item => item.name)
      + (habits.families.length ? '<h3>' + t('families') + '</h3>' + list(habits.families, item => t(item.family)) : '')
      + slots.filter(slot => habits.byMeal[slot]?.length).map(slot =>
        '<h3>' + t(slot) + '</h3>' + list(habits.byMeal[slot], item => item.name)).join('')
      + '<h3>' + t('recentMeals') + '</h3><ul>'
      + habits.recent.map(meal => '<li>' + esc(formatDate(meal.date)) + ' · ' + t(meal.meal)
        + ' · ' + esc(meal.dishes.join(', ')) + '</li>').join('') + '</ul>'
  }
  return '<section id="habits" class="panel form-panel"><h2>' + t('habits') + '</h2>' + content + '</section>'
}

function notificationsPanel() {
  const push = state.push
  const support = pushSupport()
  const enabled = Boolean(push?.enabled)
  const active = pushActive()
  const note = state.session.demo ? 'demoPush' : support === 'install' ? '' : !push?.publicKey ? 'notifyUnavailable'
    : support === 'blocked' ? 'notifyDenied' : support !== 'available' ? 'notifyUnavailable'
      : active ? (push.sending ? 'notifyDeviceActive' : 'notifySchedulePaused') : enabled ? 'notifyDeviceInactive' : ''
  return '<section id="meal-notifications" class="panel form-panel"><h2>' + t('notify') + '</h2><p>' + t('notifyCopy') + '</p>'
    + (support === 'install' ? pushInstallSteps() : '')
    + (note ? '<p class="muted">' + t(note) + '</p>' : '')
    + (push?.publicKey && (enabled || support === 'available')
      ? '<div class="action-row">' + button('push', t(enabled ? 'disablePush' : 'enablePush'), 'bell', 'primary',
        'role="switch" aria-checked="' + enabled + '"')
        + (enabled && !active && support === 'available' ? button('push-enable', t('notifyEnableDevice'), 'bell') : '')
        + (active && push.testAllowed ? button('push-test', t('notifyTest')) : '') + '</div>' : '')
    + (enabled ? '<form id="times-form"><div class="form-grid times">' + slots.map(meal => '<label>' + t(meal)
      + '<input type="time" name="' + meal + '" value="' + esc(state.preferences.times[meal]) + '" required></label>').join('')
      + '</div><div class="action-row"><button class="button secondary">' + t('save') + '</button></div></form>' : '')
    + '</section>'
}

function account() {
  return heading(state.session.account.name || t('account'), appName, 'person')
    + '<section class="panel form-panel"><h2>' + t('language') + '</h2>'
    + '<div class="language-switch">' + ['vi', 'fr'].map(locale =>
      button('select-language', locale === 'vi' ? 'Tiếng Việt' : 'Français', '', 'secondary',
        'data-locale="' + locale + '" aria-pressed="' + (state.locale === locale) + '"')).join('') + '</div></section>'
    + notificationsPanel()
    + habitsPanel() + '<div class="action-row">' + (!state.session.preview ? button('logout', t('logout')) : '')
    + privacyLink() + modeLink() + '</div>'
    + (realMode ? '<div class="action-row">' + button('erase-data', t('eraseData'), '', 'danger') + '</div>' : '')
}

function recommendationView(link) {
  const key = link.dataset.recommendation
  if (!realMode || !key || document.hidden || !link.isConnected) return null
  const suggestion = JSON.parse(key)
  if (!recordedViews.has(key)) {
    if (recordedViews.size >= 120) recordedViews.delete(recordedViews.keys().next().value)
    recordedViews.set(key, api('recommendation-views', 'POST', {
      date: suggestion.date, slot: suggestion.slot, pairs: [{ dish: suggestion.dish, venue: suggestion.venue }],
    }).catch(() => { recordedViews.delete(key) }))
  }
  return suggestion
}

function visibleRecommendation(link) {
  const { top, left, bottom, right, height, width } = link.getBoundingClientRect()
  const visibleHeight = Math.min(innerHeight, bottom) - Math.max(0, top)
  const visibleWidth = Math.min(innerWidth, right) - Math.max(0, left)
  return visibleHeight > 0 && visibleWidth > 0 && visibleHeight * visibleWidth >= height * width * 0.25
}

function watchRecommendationViews() {
  viewObserver?.disconnect()
  if (!realMode || document.hidden || !('IntersectionObserver' in window) || route().screen !== 'today') return
  viewObserver = new IntersectionObserver((entries, observer) => {
    for (const entry of entries) {
      if (entry.isIntersecting && entry.intersectionRatio >= 0.25 && recommendationView(entry.target)) {
        observer.unobserve(entry.target)
      }
    }
  }, { threshold: 0.25 })
  main.querySelectorAll('[data-recommendation]').forEach(link => viewObserver.observe(link))
}

function dailyScope() {
  return JSON.stringify([state.preferences.zone, state.coordinates, state.locale])
}

function discoveryArea() {
  return JSON.stringify([state.preferences.zone, state.coordinates])
}

function currentDiscoveryContext(data) {
  return Boolean((data?.loadDiscoveries || data?.familyRefresh) && data.recommendationTarget === state.target
    && data.discoveryAccount === state.session?.account?.id && data.discoveryArea === discoveryArea())
}

function flushDiscoveryViews() {
  clearTimeout(discoveryViewTimer)
  for (const [batch, view] of queuedDiscoveryViews) {
    queuedDiscoveryViews.delete(batch)
    if (view.account !== state.session?.account?.id) continue
    const keys = [...view.keys]
    for (let offset = 0; offset < keys.length; offset += 5) {
      const chunk = keys.slice(offset, offset + 5)
      void api('discovery-views', 'POST', { date: view.date, meal: view.meal, keys: chunk }).catch(() => {
        if (view.account !== state.session?.account?.id || view.date < vietnamTime().date) return
        const pending = queuedDiscoveryViews.get(batch) ?? { ...view, keys: new Set() }
        for (const key of chunk) pending.keys.add(key)
        queuedDiscoveryViews.set(batch, pending)
      })
    }
  }
}

function discoveryView(card) {
  const account = state.session?.account?.id
  const data = state.daily
  const key = card.dataset.discovery
  if (!account || !key || document.hidden || !card.isConnected || !currentDiscoveryContext(data)) return false
  const { date, meal } = data.recommendationTarget
  const batch = JSON.stringify([account, date, meal, vietnamTime().date])
  const id = JSON.stringify([batch, key])
  if (!recordedDiscoveryViews.has(id)) {
    recordedDiscoveryViews.add(id)
    const pending = queuedDiscoveryViews.get(batch) ?? { account, date, meal, keys: new Set() }
    pending.keys.add(key)
    queuedDiscoveryViews.set(batch, pending)
    clearTimeout(discoveryViewTimer)
    discoveryViewTimer = setTimeout(flushDiscoveryViews, 650)
  }
  return true
}

function watchDiscoveryViews() {
  discoveryObserver?.disconnect()
  if (!state.daily?.discoveries?.length || document.hidden || !('IntersectionObserver' in window)
    || route().screen !== 'today') return
  const cards = main.querySelectorAll('.suggestion[data-discovery], .daily-map-dish[data-discovery]')
  if (!cards.length) return
  discoveryObserver = new IntersectionObserver((entries, observer) => {
    for (const entry of entries) {
      if (entry.isIntersecting && entry.intersectionRatio >= 0.25 && discoveryView(entry.target)) {
        observer.unobserve(entry.target)
      }
    }
  }, { threshold: 0.25 })
  cards.forEach(card => discoveryObserver.observe(card))
}

function watchDailyViews() {
  watchRecommendationViews()
  watchDiscoveryViews()
}

function render() {
  if (!state.session) return
  renderChrome()
  if (!signedIn()) {
    streetFoodQualityRequest = null
    main.innerHTML = signIn()
    if (dailyMapEnabled) dailyMapView?.suspend()
    outingMapView?.suspend()
    renderRecentMeals()
    return
  }
  const { screen, id } = route()
  const page = screen === 'dish' || screen === 'addresses' ? dishPage(id, screen === 'addresses')
    : { today, outing, journal, 'journal-restaurants': journalRestaurants, account }[screen]()
  const preferencesNotice = state.preferencesStatus === 'unavailable' && screen !== 'today'
    ? '<section class="panel form-panel" role="status"><p>' + t('preferencesUnavailable') + '</p>'
      + button('retry-preferences', t('retry')) + '</section>' : ''
  main.innerHTML = preferencesNotice + page
  renderStreetFoodQuality()
  renderRecentMeals()
  if (dailyMapEnabled) renderDailyMap()
  if (outingMapEnabled) renderOutingMap()
  if (screen === 'outing' && main.querySelector('#outing-v12-form')) preloadOutingVideo()
  watchDailyViews()
}

function zoneOptions() {
  return (state.session.zones ?? []).map(zone => '<option value="' + esc(zone) + '"></option>').join('')
}

async function daily(exclude = false) {
  if (state.preferencesStatus) return
  clearTimeout(dailyRoundTimer)
  const request = ++state.dailyRequest
  const last = state.daily
  const previous = state.daily?.suggestions ?? []
  const familyRefresh = realMode && !mapValidation && !outingPilot && !state.session.preview
  if (exclude && familyRefresh) flushDiscoveryViews()
  if (exclude && !familyRefresh) {
    state.exclude = [...new Set([...state.exclude, ...previous.map(item => item.id)])].slice(-dailyCandidateLimit)
  }
  state.loading = 'today'
  render()
  const { screen, id, slot } = route()
  const detailId = ['dish', 'addresses'].includes(screen) ? id : ''
  const discovery = detailId && slot === 'discovery'
  const target = state.target
  const recommendationScope = dailyScope()
  const area = discoveryArea()
  let discoveryData
  try {
    const data = await api('today', 'POST', {
      ...target, coordinates: state.coordinates, zone: state.preferences.zone, detailId, notification: state.notificationTarget,
      ...(discovery ? { discovery: true } : {}),
      ...(familyRefresh ? { familyRefresh: true, generation: last?.generation } : {}),
      restaurantId: detailId ? (discovery ? last?.discoveries : previous)?.find(dish => dish.id === detailId)?.restaurants[0]?.id : null,
      exclude: detailId ? [] : state.exclude, locale: state.locale, refresh: exclude,
      refreshFrom: exclude ? last?.aiId : null, previousIds: exclude ? previous.map(dish => dish.id) : [],
      previousRestaurants: exclude ? Object.fromEntries(previous.map(dish => [dish.id, dish.restaurants[0]?.id])) : null,
    })
    if (request === state.dailyRequest) {
      if (!detailId && data.source === 'pending' && last?.source === 'ai' && last.recommendationTarget === target
        && last.recommendationScope === recommendationScope && last.revision && last.revision === data.revision) return
      if (data.preserveAI && last?.source === 'ai' && last.recommendationScope === recommendationScope) {
        const personalized = data.suggestions.map(dish => ({ ...dish, reason: previous.find(item =>
          item.id === dish.id && item.restaurants[0].id === dish.restaurants[0].id)?.reason })).filter(dish => dish.reason)
        if (personalized.length) {
          data.suggestions = personalized
          data.source = 'ai'
          data.aiId = last.aiId
        }
      }
      if (realMode && detailId) state.dailyDetail = { id: detailId, target, data, discovery: Boolean(discovery) }
      else {
        if (realMode) Object.assign(data, { recommendationTarget: target, recommendationScope,
          discoveryAccount: state.session.account?.id, discoveryArea: area })
        state.dailyDetail = null
        state.daily = data
        if (data.source !== 'pending' && data.loadDiscoveries) discoveryData = data
      }
    }
  } catch (error) {
    if (request === state.dailyRequest && !(realMode && detailId)) {
      state.daily = { entry: last?.entry, error: error.message }
    }
  } finally {
    if (request === state.dailyRequest) {
      if (state.loading === 'today') state.loading = ''
      if (among(route().screen, ['today', 'dish', 'addresses'])) render()
      if (discoveryData) void refreshDiscoveries(discoveryData)
      waitForDailyRound(state.daily)
    }
  }
}

function waitForDailyRound(data) {
  if (!data?.roundPending || document.hidden || route().screen !== 'today') return
  dailyRoundTimer = setTimeout(async () => {
    if (state.daily !== data || document.hidden || route().screen !== 'today') return
    try {
      const round = await api('daily-refresh-status', 'POST', data.recommendationTarget)
      if (state.daily !== data || document.hidden || route().screen !== 'today') return
      if (round.status !== 'pending' || round.recoverable) return daily()
    } catch {
      // Retry the status read while this list is still visible.
    }
    waitForDailyRound(data)
  }, 3500)
}

async function refreshDiscoveries(data = state.daily) {
  if (!data?.loadDiscoveries || data.discoveryLoading || !currentDiscoveryContext(data)) return
  data.discoveryLoading = true
  try {
    data.discoveries = await data.loadDiscoveries(data.suggestions)
    data.discoveryError = false
    delete data.mapSuggestions
  } catch {
    data.discoveryError = true
  } finally {
    data.discoveryLoading = false
  }
  if (state.daily !== data || !currentDiscoveryContext(data) || route().screen !== 'today') return
  if (dailyMapEnabled && !data.suggestions.length && data.discoveries?.length) return render()
  const section = main.querySelector('[data-discovery-section]')
  if (section) {
    section.innerHTML = discoverySectionContents(data)
    section.hidden = false
    watchDiscoveryViews()
  } else if (dailyMapEnabled && state.dailyView === 'map') renderDailyMap()
}

async function returnToDaily() {
  const current = state.daily
  if (!realMode || !current?.revision || current.familyRefresh || current.recommendationTarget !== state.target) return daily()
  const revision = await api('catalog-revision').catch(() => null)
  if (route().screen === 'today' && state.daily === current && revision !== current.revision) await daily()
}

function readJournalHead(refresh = false) {
  if (refresh || !journalHeadRequest) {
    const request = api('journal')
    journalHeadRequest = request
    const clear = () => { if (journalHeadRequest === request) journalHeadRequest = null }
    request.then(clear, clear)
  }
  return journalHeadRequest
}

async function recentJournalDishes(today, refresh) {
  const first = !refresh && !journalHeadRequest && state.journal?.entries ? state.journal : await readJournalHead(refresh)
  const recent = recentConfirmedDishes(first.entries, today)
  if (recent.length === recentMealLimit || !first.from) return recent
  const query = new URLSearchParams({ before: first.from, limit: recentMealLimit - recent.length })
  const older = await api('journal-confirmed-dates?' + query).catch(() => [])
  const requests = []
  let from = first.from
  for (const date of older) {
    if (date >= from) continue
    const before = shiftDay(date, 1)
    from = shiftDay(before, -16)
    requests.push(api('journal?before=' + before).catch(() => ({ entries: [] })))
  }
  const pages = await Promise.all(requests)
  return recentConfirmedDishes([...first.entries, ...pages.flatMap(page => page.entries)], today)
}

async function loadRecentMeals(refresh = false) {
  if (!signedIn() || outingPilot || !refresh && (state.recentMeals || recentMealsRequest)) return
  const { id } = state.session.account
  const request = (async () => {
    const recent = await recentJournalDishes(state.session.today, refresh)
    if (!recent.length) return []
    const catalogue = state.journalCatalogue?.status === 'ready' ? state.journalCatalogue
      : await api('journal-catalog', 'GET', { allowCached: true }).catch(() => null)
    const photosFor = journalDishPhotos(catalogue?.restaurants ?? [])
    return recent.map(item => ({ ...item, photos: photosFor(item) })).filter(item => item.photos.length)
  })()
  recentMealsRequest = request
  try {
    const items = await request
    if (recentMealsRequest === request && signedIn() && state.session.account.id === id) {
      state.recentMeals = items
      renderRecentMeals()
    }
  } catch {
    // The home page remains available when the journal cannot be loaded.
  } finally {
    if (recentMealsRequest === request) recentMealsRequest = null
  }
}

async function loadJournal(older = false, refresh = false) {
  const previous = state.journal
  if (older && !previous?.from) return
  try {
    const data = older ? await api('journal?before=' + previous.from) : await readJournalHead(refresh)
    state.journal = older ? { ...data, before: previous.before, entries: [...previous.entries, ...data.entries] } : data
  } catch (error) {
    state.journal = previous?.entries ? previous : { error: error.message }
    if (previous?.entries && route().screen === 'journal') errorMessage(error)
  }
  if (route().screen === 'journal') {
    render()
    if (state.journal?.entries?.length) void loadJournalCatalogue()
  }
}

async function loadJournalCatalogue() {
  state.journalCatalogueRequest ??= api('journal-catalog').then(data => {
    if (data.status === 'ready' || !state.journalCatalogue) state.journalCatalogue = data
  }).catch(() => {
    if (state.journalCatalogue?.status !== 'ready') state.journalCatalogue = { status: 'unavailable' }
  }).finally(() => {
    state.journalCatalogueRequest = null
    if (among(route().screen, ['journal', 'journal-restaurants'])) render()
  })
  return state.journalCatalogueRequest
}

async function loadJournalAddress() {
  const key = location.hash
  const { id: date, slot, position, from } = route()
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date ?? '') && Number.isFinite(Date.parse(date))
    && new Date(date).toISOString().startsWith(date) && slots.includes(slot)
    && /^(?:[0-9]|1[01])$/.test(position ?? '')
  if (!valid) state.journalAddress = { key, dish: null }
  else {
    try {
      const matches = entries => entries.find(entry => entry.date === date && entry.meal === slot)
      const recent = from === 'today' ? state.recentMeals?.find(({ meal }) => meal.date === date && meal.meal === slot) : null
      const entry = recent?.meal ?? matches(state.journal?.entries ?? [])
        ?? matches((await api('journal?before=' + shiftDay(date, 1))).entries)
      if (location.hash !== key) return
      state.journalAddress = { key, dish: entry?.dishes[Number(position)] }
      if (state.journalAddress.dish) void loadJournalCatalogue()
    } catch (error) {
      if (location.hash !== key) return
      state.journalAddress = { key, error: error.message }
    }
  }
  render()
}

async function loadHabits() {
  if (!realMode) return
  try {
    state.habits = await api('habits')
  } catch (error) {
    state.habits = { error: error.message }
  }
  const panel = document.querySelector('#habits')
  if (panel && route().screen === 'account') panel.outerHTML = habitsPanel()
}

async function savePreferences(update) {
  if (state.preferencesStatus) throw new Error('preferencesUnavailable')
  state.preferences = await api('preferences', 'PUT', { ...state.preferences, ...update })
  state.locale = state.preferences.locale
  localStorage.setItem(locationPreference, state.locale)
  render()
}

function readPosition(options) {
  return new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, options))
}

function gpsPreferenceKey() {
  return 'helpeat-use-gps:' + state.session.account.id
}

async function locateAtStartup() {
  if (onIOS && localStorage.getItem(gpsPreferenceKey()) !== 'yes') {
    // iOS may report "prompt" even after permission was granted. Wait for a tap on the first visit.
    try {
      const permission = await navigator.permissions?.query({ name: 'geolocation' })
      if (permission?.state !== 'granted') return
    } catch {
      return
    }
  }
  if (!state.preferences.zone && !state.coordinates && !state.locating && !state.locationError && !dialog.open) {
    await geolocate()
  }
}

async function geolocate(selectPosition = false) {
  if (selectPosition && state.preferencesStatus) throw new Error('preferencesUnavailable')
  if (state.locating) {
    state.locating.selectPosition ||= selectPosition
    return
  }
  const zone = state.preferences.zone
  const request = { selectPosition }
  state.locating = request
  state.locationError = ''
  dialog.querySelector('.dialog-error')?.remove()
  try {
    if (!navigator.geolocation) throw new Error('geoError')
    const firstFix = readPosition({ timeout: selectPosition ? 8000 : 15_000, maximumAge: 60_000 })
    if (route().screen === 'today') render()
    const position = await firstFix.catch(error => {
      if (!request.selectPosition || ![2, 3].includes(error.code) || state.preferences.zone !== zone
        || document.hidden) throw error
      return readPosition({ enableHighAccuracy: true, timeout: 12_000, maximumAge: 0 })
    }).catch(error => {
      if (error.code === 1) throw new Error(onIOS ? 'geoAppleDenied' : 'geoDenied')
      throw new Error(error.code === 3 ? 'geoTimeout' : 'geoError')
    })
    if (state.preferences.zone !== zone) return
    const areaForm = dialog.open && dialog.querySelector('#area-form')
    if (areaForm && areaForm.querySelector('button[type="submit"]:disabled')) return
    if (request.selectPosition && zone) await savePreferences({ zone: '' })
    if (realMode && !outingPilot && request.selectPosition) localStorage.setItem(gpsPreferenceKey(), 'yes')
    if (!state.position || position.timestamp >= state.position.timestamp) state.position = position
    state.coordinates = { lat: Math.round(position.coords.latitude * 1000) / 1000,
      lng: Math.round(position.coords.longitude * 1000) / 1000 }
    if (areaForm?.isConnected && dialog.open && (request.selectPosition || !areaForm.elements.zone.value.trim())) dialog.close()
    state.exclude = []
  } catch (error) {
    if (state.preferences.zone !== zone) return
    if (realMode && !zone && !state.coordinates && route().screen === 'today' && !dialog.open) {
      state.locationError = error.message
    } else if (request.selectPosition) errorMessage(error)
    return
  } finally {
    state.locating = null
    if (!state.coordinates && route().screen === 'today') render()
  }
  if (among(route().screen, ['today', 'dish', 'addresses'])) await daily()
  else render()
}

function showDialog(title, copy, content) {
  dialog.innerHTML = '<div class="dialog-title"><h2 id="dialog-title">' + esc(title)
    + '</h2><button type="button" class="icon-button" data-action="close" aria-label="' + t('close') + '">'
    + icon('close') + '</button></div>' + (copy ? '<p>' + esc(copy) + '</p>' : '') + content
  dialog.setAttribute('aria-labelledby', 'dialog-title')
  if (!dialog.open) dialog.showModal()
  recentMealsView?.strip.setModalOpen(true)
  sizeDialog()
}

function precisePosition() {
  const position = state.position
  if (!position) return null
  const age = Date.now() - position.timestamp
  return age >= 0 && age <= 60_000 && position.coords.accuracy <= 50 ? position.coords : null
}

async function locateForDirections(maps) {
  showDialog(t('directions'), '', '<p role="status" id="directions-status">' + t('directionsLocating')
    + '</p><div class="action-row dialog-actions" id="directions-actions">'
    + directionsLink(maps, t('directionsChooseOrigin'), false) + '</div>')
  const status = dialog.querySelector('#directions-status')
  const actions = dialog.querySelector('#directions-actions')
  let position
  try {
    position = await readPosition({ enableHighAccuracy: true, maximumAge: 0, timeout: 8000 })
  } catch {
    // The link remains usable when location is unavailable.
  }
  if (!dialog.open || !status.isConnected) return
  if (position) state.position = position
  if (precisePosition()) {
    status.textContent = t('directionsLocated')
    actions.innerHTML = directionsLink(maps, t('directions'))
  } else status.textContent = t('directionsNoOrigin')
}

function areaDialog() {
  showDialog(t('chooseArea'), '', '<form id="area-form"><label>' + t('manualArea')
    + '<input name="zone" required maxlength="150" list="dialog-zones" value="' + esc(state.preferences.zone)
    + '" placeholder="' + t('areaExample') + '"></label><datalist id="dialog-zones">' + zoneOptions()
    + '</datalist><div class="action-row"><button class="button primary" type="submit">' + t('save') + '</button>'
    + (state.session.demo ? '' : button('position', t('position'), 'near')) + '</div></form>')
}

const editorDishName = value => (value ?? '').replace(/\s+/g, ' ').trim()

function editorForm() {
  const form = state.form
  const rows = form.dishes.map((dish, index) =>
    '<div class="dish-input"><input name="dish" type="text" list="matching-' + index + '" maxlength="100" '
      + 'aria-label="' + t('search') + '" placeholder="' + t('dishExample') + '" value="' + esc(editorDishName(dish.name))
      + '"><datalist id="matching-' + index + '"></datalist>'
      + '<button class="icon-button" type="button" data-action="remove-dish" data-index="' + index
      + '" aria-label="' + t('deleteDish') + '"' + (form.dishes.length === 1 ? ' disabled' : '') + '>' + icon('close') + '</button></div>'
  ).join('')
  const title = form.fromPhoto ? (state.session.demo ? 'demoReview' : 'review') : form.existing ? 'edit' : 'add'
  const dateLimit = state.session.demo && form.date > state.session.today ? form.date : state.session.today
  showDialog(t(title), form.fromPhoto ? t(state.session.demo ? 'demoReviewCopy' : 'reviewCopy') : '',
    '<form id="meal-form"><div class="form-grid"><label>' + t('mealDate')
    + '<input name="date" type="date" required max="' + dateLimit + '" value="' + esc(form.date) + '"'
    + (form.existing ? ' readonly' : '') + '></label><label>'
    + t('mealSlot') + '<select name="meal"' + (form.existing ? ' disabled' : '') + '>' + slots.map(meal => '<option value="' + meal + '"'
      + (form.meal === meal ? ' selected' : '') + '>' + t(meal) + '</option>').join('') + '</select></label></div>'
    + '<div class="field-heading">' + t('dishes') + '</div>' + rows + '<div class="action-row">'
    + button('add-dish', t('addDish'), 'plus', 'secondary', form.dishes.length >= 12 ? 'disabled' : '')
    + (state.session.photo ? button('photo-editor', t('photo'), 'camera') : '')
    + '</div><div class="action-row dialog-actions"><button class="button primary">'
    + icon('check') + t(form.existing?.status === 'planned' ? 'confirm' : 'save') + '</button>'
    + (form.existing ? button('delete-meal', t('remove'), '', 'danger') : '') + '</div></form>')
}

function openEditor(target = state.target, entry = null, dishes = entry?.dishes, fromPhoto = false, origin = null) {
  state.form = {
    date: entry?.date ?? (target.date > state.session.today ? state.session.today : target.date),
    meal: entry?.meal ?? target.meal, dishes: (dishes?.length ? dishes : [{ name: '' }]).map(dish => ({ ...dish })),
    existing: entry, fromPhoto, addToMeal: target.addToMeal, origin,
  }
  editorForm()
}

function readEditor() {
  const element = dialog.querySelector('#meal-form')
  if (!element) return
  const draft = new FormData(element)
  state.form.date = draft.get('date')
  state.form.meal = draft.get('meal') ?? state.form.meal
  state.form.dishes = draft.getAll('dish').map((value, index) => {
    const name = value.trim()
    const previous = state.form.dishes[index]
    return previous && editorDishName(previous.name) === name ? previous : { name }
  })
}

function photoDialog() {
  const demo = state.session.demo
  showDialog(t('photoTitle'), t(demo ? 'demoPhotoCopy' : 'photoCopy'), '<form id="photo-form"><div class="form-grid photo-fields">'
    + '<label>' + t('photo') + '<input name="photo" type="file" accept="image/*" capture="environment" required></label>'
    + '<label>' + t('secondPhoto') + '<input name="second" type="file" accept="image/*" capture="environment"></label>'
    + '</div>' + (demo ? '<img class="sample-photo" src="' + esc(samplePhoto) + '" alt="' + t('demoSampleAlt') + '">' : '')
    + '<div class="action-row"><button class="button ' + (demo ? 'secondary' : 'primary') + '">' + icon('camera')
    + t(demo ? 'demoAnalyze' : 'analyze') + '</button>'
    + (demo ? button('demo-photo', t('demoSample'), 'camera', 'primary') : '') + '</div></form>')
}

async function resizedImage(file) {
  let bitmap
  let url
  try {
    try {
      bitmap = await createImageBitmap(file)
    } catch {
      url = URL.createObjectURL(file)
      bitmap = new Image()
      bitmap.src = url
      await bitmap.decode()
    }
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height))
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d', { alpha: false })
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const jpeg = canvas.toDataURL('image/jpeg', 0.78)
    if (!jpeg.startsWith('data:image/jpeg;base64,') || jpeg.length > 2_000_000) throw new Error('tooLarge')
    return jpeg
  } catch (error) {
    throw new Error(error.message === 'tooLarge' ? 'tooLarge' : 'imageFailed')
  } finally {
    bitmap?.close?.()
    if (url) URL.revokeObjectURL(url)
  }
}

async function finishPhoto(form, images) {
  const result = await api('photo', 'POST', state.session.demo ? {} : { images, language: state.locale })
  if (!dialog.open || !form.isConnected) return
  if (!result.dishes.length) throw new Error('noPhotoDishes')
  const draft = state.form
  openEditor(draft ?? state.target, draft?.existing, [...(draft?.dishes ?? []).filter(dish => dish.name),
    ...result.dishes.map(name => ({ name }))].slice(0, 12), true)
}

async function refreshAfterMeal() {
  state.habits = null
  state.exclude = []
  state.journal = null
  state.recentMeals = null
  recentMealsRequest = null
  if (route().screen === 'journal') return loadJournal(false, true)
  void loadRecentMeals(true)
  if (route().screen !== 'today') location.hash = 'today'
  else await daily()
}

async function submitMeal() {
  readEditor()
  const { date, meal, dishes, existing, addToMeal, origin } = state.form
  const complete = dishes.filter(dish => dish.name)
  if (!complete.length) throw new Error('addAtLeastOne')
  const known = state.journal?.entries?.find(entry => entry.date === date && entry.meal === meal)
    ?? (state.daily?.entry?.date === date && state.daily.entry.meal === meal ? state.daily.entry : null)
  let toSave = complete
  if (addToMeal) {
    const journal = await api('journal?before=' + shiftDay(date, 1))
    const recorded = journal.entries.find(entry => entry.date === date && entry.meal === meal && entry.status === 'confirmed')
    if (recorded) {
      const savedNames = new Set(recorded.dishes.map(dish => dish.name))
      toSave = [...recorded.dishes, ...complete.filter(dish => !savedNames.has(dish.name))]
    }
    if (toSave.length > 12) throw new Error('invalid')
  } else if (known?.status === 'confirmed' && (existing?.date !== date || existing?.meal !== meal)
      && !window.confirm(t('sameSlot'))) return
  await saveSuggestedMeal({ date, meal, status: 'confirmed', dishes: toSave }, origin)
  dialog.close()
  announce(t('saved'))
  await refreshAfterMeal()
}

function pushSupport() {
  if (onIOS && !navigator.standalone && !matchMedia('(display-mode: standalone)').matches) return 'install'
  if (!('Notification' in window && 'PushManager' in window && 'serviceWorker' in navigator)) return 'unavailable'
  return Notification.permission === 'denied' ? 'blocked' : 'available'
}

function pushInstallSteps() {
  return '<p>' + t('notifyInstall') + '</p><ol><li>' + t('notifyShare') + '</li><li>'
    + t('notifyHomeScreen') + '</li><li>' + t('notifyOpenIcon') + '</li></ol>'
}

function pushActive() {
  return Boolean(state.push?.enabled && state.push.registered && pushSupport() === 'available'
    && Notification.permission === 'granted')
}

function pushInstallation() {
  let installation = localStorage.getItem(pushInstallationKey)
  if (!installation) {
    installation = crypto.randomUUID()
    localStorage.setItem(pushInstallationKey, installation)
  }
  return installation
}

function requestPush(action, data) {
  return api('push', 'POST', { action, installation: pushInstallation(), ...data })
}

async function currentSubscription() {
  if (!('serviceWorker' in navigator && 'PushManager' in window)) return null
  const registration = await navigator.serviceWorker.getRegistration()
  return registration?.pushManager?.getSubscription()
}

function updatePushPanel() {
  const panel = document.querySelector('#meal-notifications')
  if (!panel) return
  const form = panel.querySelector('#times-form')
  if (form?.contains(document.activeElement)) return
  panel.outerHTML = notificationsPanel()
}

async function dismissPushInvite(action = 'later') {
  state.pushInviteShown = true
  if (state.push?.onboarding === 'pending') state.push = await requestPush(action)
  updatePushPanel()
}

function showPushInvite() {
  if (state.pushInviteShown || dialog.open || state.push?.onboarding !== 'pending' || !state.push.publicKey) return
  const support = pushSupport()
  if (!['available', 'install'].includes(support)) return
  state.pushInviteShown = true
  showDialog(t('notifyInviteTitle'), t('notifyInviteCopy'), (support === 'install' ? pushInstallSteps() : '')
    + '<div class="action-row dialog-actions">'
    + (support === 'available' ? button('push-enable', t('enablePush'), 'bell', 'primary') : '')
    + button('push-later', t('notifyLater')) + '</div>')
  dialog.dataset.pushInvite = 'true'
}

async function syncPush() {
  if (mapValidation || !realMode || !signedIn()) return
  if (state.pushSync) return state.pushSync
  state.pushSync = (async () => {
    try {
      let subscription = await currentSubscription()
      const previousOwner = localStorage.getItem(pushOwnerKey)
      if (previousOwner && previousOwner !== state.session.account.id) {
        if (subscription) await subscription.unsubscribe()
        localStorage.removeItem(pushOwnerKey)
        subscription = null
      }
      state.push = await requestPush('status', { endpoint: subscription?.endpoint })
      const support = pushSupport()
      if (support === 'blocked' && state.push.onboarding === 'pending') await dismissPushInvite('denied')
      if (support === 'blocked' && state.push.associated) {
        await requestPush('detach')
        localStorage.removeItem(pushOwnerKey)
        state.push = { ...state.push, associated: false, registered: false }
      }
      if (subscription && state.push.expired) {
        await subscription.unsubscribe()
        subscription = null
      }
      if (subscription && support === 'available' && Notification.permission === 'granted'
        && state.push.associated && !state.push.registered) {
        state.push = await requestPush('renew', { subscription: subscription.toJSON() })
      }
      if (state.push.registered) localStorage.setItem(pushOwnerKey, state.session.account.id)
      updatePushPanel()
      showPushInvite()
    } catch {
      // The notification service can recover on the next foreground check.
      updatePushPanel()
    }
  })().finally(() => { state.pushSync = null })
  return state.pushSync
}

async function enablePush() {
  if (!state.push?.publicKey || pushSupport() !== 'available') throw new Error('notifyUnavailable')
  // iOS requires the permission request to run inside the original click.
  const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
  if (permission !== 'granted') {
    await dismissPushInvite(permission === 'denied' ? 'denied' : 'later')
    if (dialog.dataset.pushInvite) dialog.close()
    if (permission === 'denied') announce(t('notifyDenied'), true)
    return
  }
  const registration = await navigator.serviceWorker.ready
  let subscription = await registration.pushManager.getSubscription()
  if (subscription && localStorage.getItem(pushOwnerKey) && localStorage.getItem(pushOwnerKey) !== state.session.account.id) {
    await subscription.unsubscribe()
    subscription = null
  }
  if (!subscription) {
    const key = state.push.publicKey.replace(/-/g, '+').replace(/_/g, '/')
    const applicationServerKey = Uint8Array.from(atob(key), character => character.charCodeAt(0))
    subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })
  }
  state.push = await requestPush('enable', { subscription: subscription.toJSON() })
  localStorage.setItem(pushOwnerKey, state.session.account.id)
  if (dialog.dataset.pushInvite) dialog.close()
  updatePushPanel()
  announce(t('saved'))
}

function saveSuggestedMeal(body, origin) {
  return api('meal', 'PUT', origin ? { ...body, suggestion: origin } : body)
}

async function togglePush() {
  if (!state.push?.enabled) return enablePush()
  const subscription = await currentSubscription()
  state.push = await requestPush('disable', { endpoint: subscription?.endpoint })
  updatePushPanel()
  announce(t('saved'))
}

async function detachPush() {
  if (!realMode || !localStorage.getItem(pushInstallationKey)) return
  const subscription = await currentSubscription().catch(() => null)
  try {
    await requestPush('detach')
  } catch (error) {
    if (localStorage.getItem(pushOwnerKey) && !await subscription?.unsubscribe()) throw error
  }
  await subscription?.unsubscribe().catch(() => {})
  localStorage.removeItem(pushOwnerKey)
}

async function action(element) {
  const { action, id, date, meal, index, locale } = element.dataset
  const context = id ? dishContext(id) : state.daily
  const entry = context?.entry
  const dish = context?.suggestions?.find(item => item.id === id)
  const chosen = dish && [{ id, name: name(dish.name), family: dish.family, restaurantId: dish.restaurants[0]?.id }]
  const origin = state.recommendationOrigin
  const attributed = origin?.dish === id && origin?.venue === dish?.restaurants[0]?.id
    ? origin : null
  const actions = {
    'retry-preferences': loadStartupPreferences,
    apple: async () => {
      element.disabled = true
      try {
        if (simulatedAppleLogin) await simulatedAppleLogin()
        else await realClient.signInApple(appleDevelopment.authorizeApple)
      } catch {
        announce(t('authFailed'))
      } finally {
        element.disabled = false
      }
    },
    google: () => realClient?.signIn(),
    'outing-logout': async () => {
      await api('logout', 'POST')
      updateOutingHistory(null)
      location.reload()
    },
    area: areaDialog,
    'outing-area': () => document.querySelector('#outing-form [name="zone"]')?.focus(),
    position: () => geolocate(true),
    'outing-more': () => searchOutingV12(),
    'outing-other-saved': () => {
      if (state.outingPending || !state.outingOtherSaved) return
      restoreOutingHistory(!state.outingHistoryFormerPilot)
      state.outingDetail = false
      state.outingError = ''
      const origin = state.outingHistory?.criteria.origin
      state.outingCoordinates = origin ? { lat: origin.latitude, lng: origin.longitude } : null
      render()
      showOutingResults()
    },
    ...(outingMapEnabled ? { 'outing-list': () => setOutingView('list'), 'outing-map': () => setOutingView('map'),
      'outing-map-detail': () => setOutingView('list', id) } : {}),
    'outing-report': () => openOutingReport(id),
    'outing-retry': async () => {
      state.outingAccess = 'idle'
      render()
      await loadOutingZones()
    },
    language: () => {
      state.locale = state.locale === 'fr' ? 'vi' : 'fr'
      localStorage.setItem(locationPreference, state.locale)
      render()
      if (realMode && route().screen === 'today') void daily()
    },
    'select-language': () => savePreferences({ locale }),
    'daily-retry': () => daily(),
    'discovery-retry': () => refreshDiscoveries(),
    ...(dailyMapEnabled ? { 'daily-list': () => setDailyView('list'), 'daily-map': () => setDailyView('map') } : {}),
    refresh: () => daily(true),
    'add-current': () => openEditor(),
    'confirm-current': async () => {
      await api('meal', 'PUT', { ...entry, status: 'confirmed' })
      announce(t('saved'))
      await refreshAfterMeal()
    },
    'replace-current': () => openEditor(state.target, entry, [{ name: '' }]),
    'skip-current': async () => {
      await api('plan', 'DELETE', { date: entry.date, meal: entry.meal })
      await refreshAfterMeal()
    },
    'edit-current': () => openEditor(state.target, entry),
    'confirm-dish': () => {
      if (state.target.date > state.session.today && !state.session.demo) {
        openEditor({ date: state.session.today, meal: 'dinner', addToMeal: true }, null, chosen, false, attributed)
        return
      }
      const existing = entry?.dishes ?? []
      const dishes = existing.some(item => item.id === id || item.name === chosen[0].name) ? existing : [...existing, ...chosen]
      openEditor(state.target, entry, dishes.slice(0, 12), false, attributed)
    },
    'plan-dish': async () => {
      await saveSuggestedMeal({ ...state.target, status: 'planned', dishes: chosen }, attributed)
      announce(t('saved'))
      location.hash = 'today'
    },
    'edit-meal': () => {
      const saved = state.journal?.entries?.find(row => row.date === date && row.meal === meal)
      if (saved) openEditor({ date, meal }, saved)
    },
    older: () => loadJournal(true),
    'journal-retry': () => loadJournal(),
    'journal-address-retry': () => loadJournalAddress(),
    'add-dish': () => {
      readEditor()
      if (state.form.dishes.length >= 12) return
      state.form.dishes.push({ name: '' })
      editorForm()
      ;[...dialog.querySelectorAll('[name="dish"]')].at(-1)?.focus()
    },
    'remove-dish': () => {
      readEditor()
      state.form.dishes.splice(Number(index), 1)
      editorForm()
    },
    'delete-meal': async () => {
      if (!window.confirm(t('deleteConfirm'))) return
      const { date, meal } = state.form.existing
      await api('meal', 'DELETE', { date, meal })
      dialog.close()
      await refreshAfterMeal()
    },
    photo: () => {
      state.form = null
      photoDialog()
    },
    'photo-editor': () => {
      readEditor()
      photoDialog()
    },
    'demo-photo': () => finishPhoto(dialog.querySelector('#photo-form')),
    close: () => dialog.close(),
    push: togglePush,
    'push-enable': enablePush,
    'push-later': async () => {
      await dismissPushInvite()
      dialog.close()
    },
    'push-test': async () => {
      const subscription = await currentSubscription()
      if (!pushActive() || !subscription) throw new Error('notifyUnavailable')
      await requestPush('test', { endpoint: subscription.endpoint })
      announce(t('notifyTestSent'))
    },
    'erase-data': async () => {
      if (!window.confirm(t('eraseDataConfirm'))) return
      await api('erase-data', 'DELETE')
      localStorage.removeItem(gpsPreferenceKey())
      await detachPush()
      await api('logout', 'POST')
      updateOutingHistory(null)
      location.replace(location.pathname)
    },
    logout: async () => {
      await detachPush()
      await api('logout', 'POST')
      updateOutingHistory(null)
      const url = new URL(location.pathname, location.href)
      location.replace(url.href)
    },
  }
  if (actions[action]) await actions[action]()
}

document.addEventListener('click', async event => {
  const journalLink = event.target.closest('.journal-media')
  if (journalLink && !event.defaultPrevented && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
    state.journalReturn = { hash: journalLink.hash, scroll: window.scrollY }
  }
  const suggestion = event.target.closest('a[data-recommendation]')
  if (suggestion && event.isTrusted && !event.defaultPrevented && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
    state.recommendationOrigin = visibleRecommendation(suggestion) ? recommendationView(suggestion) : null
  }
  const discovery = event.target.closest('a[data-discovery]')
  if (discovery && event.isTrusted && !event.defaultPrevented && !event.ctrlKey && !event.metaKey
    && !event.shiftKey && !event.altKey && visibleRecommendation(discovery) && discoveryView(discovery)) {
    const data = state.daily
    const dish = data.discoveries.find(item => item.discovery === discovery.dataset.discovery)
    const { date, meal: slot } = data.recommendationTarget
    state.recommendationOrigin = dish ? { date, slot, dish: dish.id, venue: dish.restaurants[0].id } : null
  }
  const directions = event.target.closest('a[data-directions]')
  if (directions && !event.defaultPrevented && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
    const maps = new URL(directions.href)
    maps.searchParams.delete('origin')
    const position = precisePosition()
    if (position) {
      maps.searchParams.set('origin', position.latitude + ',' + position.longitude)
      directions.href = maps.href
    } else {
      directions.href = maps.href
      event.preventDefault()
      await locateForDirections(maps.href)
    }
    return
  }
  const element = event.target.closest('button[data-action]')
  if (!element || element.disabled) return
  element.disabled = true
  try {
    await action(element)
  } catch (error) {
    errorMessage(error)
  } finally {
    element.disabled = false
  }
})

document.addEventListener('submit', async event => {
  event.preventDefault()
  const form = event.target
  const values = new FormData(form)
  const submitter = event.submitter
  if (submitter) submitter.disabled = true
  try {
    if (form.id === 'area-form') {
      await savePreferences({ zone: String(values.get('zone')).trim() })
      if (realMode && !outingPilot) localStorage.removeItem(gpsPreferenceKey())
      state.locationError = ''
      dialog.close()
      state.exclude = []
      state.outing = null
      if (!state.outingHistory) state.outingInput = null
      if (route().screen === 'today') await daily()
      else render()
    } else if (form.id === 'meal-form') {
      await submitMeal()
    } else if (form.id === 'photo-form') {
      if (state.session.demo) await finishPhoto(form)
      else {
        if (submitter) submitter.textContent = t('processing')
        const files = [values.get('photo'), values.get('second')].filter(file => file?.size)
        await finishPhoto(form, await Promise.all(files.map(resizedImage)))
      }
    } else if (form.id === 'outing-v12-form') {
      const visit = outingVisit({ date: values.get('date'), moment: values.get('moment'), time: values.get('time') })
      if (!visit || visit.visitDateTime !== values.get('visitDateTime')) {
        updateOutingVisit(form)
        form.reportValidity()
        return
      }
      await searchOutingV12({ ...Object.fromEntries(values), party: Number(values.get('party')) },
        submitter ?? form.querySelector('button.primary'))
    } else if (form.id === 'outing-form') {
      const party = Number(values.get('party'))
      const budget = Number(values.get('budget'))
      const zone = String(values.get('zone')).trim()
      const wish = String(values.get('wish')).trim()
      state.outingInput = { party, budget, zone, wish }
      state.loading = 'outing'
      render()
      try {
        state.outing = await api('outing', 'POST', { ...state.outingInput, coordinates: state.coordinates })
      } catch (error) {
        state.outing = { error: error.message }
      } finally {
        if (state.loading === 'outing') state.loading = ''
        if (route().screen === 'outing') render()
      }
    } else if (form.id === 'times-form') {
      await savePreferences({ times: Object.fromEntries(values) })
      announce(t('saved'))
    }
  } catch (error) {
    errorMessage(error)
  } finally {
    if (submitter) {
      submitter.disabled = false
      if (form.id === 'photo-form' && !state.session.demo) submitter.textContent = t('analyze')
    }
  }
})

document.addEventListener('change', event => {
  const field = event.target.closest('#outing-v12-form [name]')
  if (!field) return
  if (field.name === 'mode') {
    const zone = field.form.querySelector('[data-outing-field="zone"]')
    zone.hidden = field.value !== 'zone'
    zone.querySelector('input').required = !zone.hidden
  } else if (['date', 'moment', 'time'].includes(field.name)) {
    updateOutingVisit(field.form)
  }
  state.outingInput = Object.fromEntries(new FormData(field.form))
})

document.addEventListener('input', event => {
  const field = event.target.closest('#outing-v12-form [name]')
  if (!field) return
  if (['date', 'time'].includes(field.name)) updateOutingVisit(field.form)
  state.outingInput = Object.fromEntries(new FormData(field.form))
})

const lookupTimers = new WeakMap()
dialog.addEventListener('input', event => {
  const input = event.target
  if (input.name !== 'dish') return
  clearTimeout(lookupTimers.get(input))
  const query = input.value.trim()
  if (!query) return input.list?.replaceChildren()
  lookupTimers.set(input, setTimeout(async () => {
    try {
      const matches = await api('dishes?q=' + encodeURIComponent(query))
      if (!input.isConnected || input.value.trim() !== query) return
      input.list?.replaceChildren(...matches.map(dish => new Option('', dish.name)))
    } catch {
      // Free-text journal entry remains available.
    }
  }, 220))
})
function sizeDialog() {
  const viewport = window.visualViewport
  if (!dialog.open || !viewport) return
  const keyboardVisible = document.documentElement.clientHeight - viewport.height > 100
  dialog.classList.toggle('keyboard-open', keyboardVisible)
  dialog.style.setProperty('--visible-dialog-height', Math.max(120, viewport.height - 24) + 'px')
  dialog.style.setProperty('--visible-dialog-top', (viewport.offsetTop + 12) + 'px')
}

window.visualViewport?.addEventListener('resize', sizeDialog)
window.visualViewport?.addEventListener('scroll', sizeDialog)
dialog.addEventListener('close', () => {
  recentMealsView?.strip.setModalOpen(false)
  state.form = null
  if (dialog.dataset.pushInvite) {
    delete dialog.dataset.pushInvite
    if (state.push?.onboarding === 'pending') void dismissPushInvite().catch(errorMessage)
  }
})
document.querySelector('#skip').addEventListener('click', event => {
  event.preventDefault()
  main.focus()
  main.scrollIntoView()
})
window.addEventListener('hashchange', () => {
  if (!signedIn()) return
  const { screen, id } = route()
  if (screen !== 'outing') state.stopOutingWait?.()
  if (dialog.open) dialog.close()
  window.scrollTo(0, 0)
  render()
  main.focus({ preventScroll: true })
  if (!['dish', 'addresses'].includes(screen) || id !== state.recommendationOrigin?.dish) {
    state.recommendationOrigin = null
  }
  if (screen === 'today') {
    void returnToDaily()
    void loadRecentMeals()
  }
  if (['dish', 'addresses'].includes(screen)
    && (realMode || !state.daily?.suggestions?.some(item => item.id === id))) void daily()
  if (screen === 'journal') {
    const previous = state.journalReturn
    state.journalReturn = null
    if (previous) {
      main.querySelectorAll('.journal-media').forEach(link => {
        if (link.hash === previous.hash) link.focus({ preventScroll: true })
      })
      window.scrollTo(0, previous.scroll)
    } else void loadJournal()
  } else if (screen === 'journal-restaurants') void loadJournalAddress()
  else state.journalReturn = null
  if (screen === 'account') void loadHabits()
  if (screen === 'outing') void loadOutingZones()
})

function showStartupRetry(message, role) {
  renderChrome()
  const url = new URL(location.href)
  url.searchParams.set('helpeat-retry', String(Date.now()))
  main.innerHTML = '<div role="' + role + '">' + empty('bowl', t(message), '') + '</div>'
    + '<a class="button secondary" href="' + esc(url.href) + '">' + t('retry') + '</a>'
}

async function initialize() {
  if (realMode && !mapValidation && !outingPilot && search.get('mode') === 'pilot') document.querySelector('link[rel="manifest"]').href = './manifest-pilot.webmanifest'
  let callback
  let waiting
  try {
    if (outingPilot && !realMode) throw new Error('outingUnavailable')
    if (mapValidation) {
      const { createMapValidationApi } = await import('./daily-map-validation.mjs')
      realClient = createMapValidationApi(state.locale, realConfig, { outing: outingMapEnabled })
    } else if (realMode) {
      const { createRealApi, googleReturn } = await import('./supabase.mjs')
      callback = googleReturn(location.href)
      if (typeof __HELPEAT_APPLE_DEV__ !== 'undefined' && __HELPEAT_APPLE_DEV__) {
        appleDevelopment = await import('./apple-development.mjs')
      }
      const fixture = typeof __HELPEAT_SIMULATOR_SYNC__ !== 'undefined' && __HELPEAT_SIMULATOR_SYNC__
        ? await (await import('../ios/ci/password-session.mjs')).simulatorClient(realConfig) : undefined
      simulatedAppleLogin = fixture?.login
      realClient = createRealApi(realConfig, new URL(location.pathname, location.href), fixture?.client)
      waiting = setTimeout(() => showStartupRetry('serverSlow', 'status'), 8000)
    }
    state.session = await api(realMode && !outingPilot ? 'startup-session' : 'session')
    clearTimeout(waiting)
    if (callback) {
      history.replaceState(history.state, '', callback.href)
      if (!state.session.account && !state.session.authenticationError) {
        state.session.authenticationError = callback.hasCode ? 'authRestart' : 'authFailed'
      }
    }
    if (state.session.preview && !state.session.account) {
      await api('preview', 'POST')
      state.session = await api('session')
    }
    if (search.has('helpeat-retry') || formerStorageLink) {
      const url = new URL(location.href)
      url.searchParams.delete('helpeat-retry')
      if (formerStorageLink) url.searchParams.delete('catalogue')
      history.replaceState(history.state, '', url.href)
    }
    if (signedIn()) {
      state.preferences = state.session.account.preferences
      if (productionOuting || localOuting || outingPilot) {
        restoreOutingHistory(formerStorageLink)
      }
      state.preferencesStatus = state.session.preferencesDeferred ? 'loading' : ''
      if (!state.preferencesStatus) {
        state.locale = state.session.preview || outingPilot
          ? localStorage.getItem(locationPreference) || state.preferences.locale : state.preferences.locale
      }
      localStorage.setItem(locationPreference, state.locale)
      const date = search.get('date')
      const meal = search.get('meal')
      const validDate = /^\d{4}-\d{2}-\d{2}$/.test(date ?? '') && Number.isFinite(Date.parse(date))
        && new Date(date).toISOString().startsWith(date)
      if (realMode && validDate && slots.includes(meal)) state.notificationLink = { date, meal }
      const notified = outingPilot || state.preferencesStatus ? null : notificationMeal(state.notificationLink, state.preferences.times)
      state.notificationTarget = Boolean(notified)
      state.target = notified ?? state.session.upcoming
      state.checkedAt = Date.now()
    }
    render()
    realClient?.watch(id => {
      if (id !== (state.session.account?.id ?? null) && (!outingPilot || state.session.account)) location.reload()
    })
    if (signedIn()) {
      if (outingPilot) {
        void loadOutingZones()
        return
      }
      if (realMode) void loadAreaCatalogue()
      if (route().screen === 'today') void loadRecentMeals()
      if (state.preferencesStatus) void loadStartupPreferences()
      else if (['today', 'dish', 'addresses'].includes(route().screen)) void daily()
      if (route().screen === 'journal') void loadJournal()
      if (route().screen === 'journal-restaurants') void loadJournalAddress()
      if (route().screen === 'account') void loadHabits()
      if (route().screen === 'outing') void loadOutingZones()
      if (!realMode && !state.session.demo && !state.preferences.zone && state.session.catalog === 'ready'
        && state.session.zones.length) void geolocate()
    }
  } catch (error) {
    clearTimeout(waiting)
    if (callback && !['serverUnavailable', 'offline'].includes(error.message)) history.replaceState(history.state, '', callback.href)
    showStartupRetry(error.message, 'alert')
  }
}

async function loadStartupPreferences() {
  if (!signedIn() || !state.preferencesStatus) return
  if (!startupPreferences) {
    const account = state.session.account
    startupPreferences = realClient.preferences(account.id).then(preferences => {
      if (state.session.account?.id !== account.id) return
      account.preferences = state.preferences = preferences
      state.preferencesStatus = ''
      state.locale = preferences.locale
      localStorage.setItem(locationPreference, state.locale)
      const notified = notificationMeal(state.notificationLink, preferences.times)
      state.notificationTarget = Boolean(notified)
      state.target = notified ?? nextMeal()
      render()
      void syncPush()
      if (!preferences.zone && !state.coordinates) void locateAtStartup()
      if (['today', 'dish', 'addresses'].includes(route().screen)) void daily()
    }, () => {
      if (state.session.account?.id !== account.id) return
      state.preferencesStatus = 'unavailable'
      render()
    }).finally(() => { startupPreferences = null })
  }
  return startupPreferences
}

async function loadAreaCatalogue() {
  const account = state.session.account.id
  const metadata = await api('catalog-status')
  if (state.session?.account?.id !== account) return
  Object.assign(state.session, metadata)
  const choices = dialog.querySelector('#dialog-zones')
  if (choices) choices.innerHTML = zoneOptions()
}

async function syncVisibleApp() {
  if (outingPilot || document.hidden || !signedIn() || Date.now() - state.checkedAt < (realMode ? 8000 : 60_000)) return
  state.checkedAt = Date.now()
  if (state.preferencesStatus) return loadStartupPreferences()
  try {
    const fresh = await api('session')
    if (!fresh.account) {
      location.reload()
      return
    }
    if (realMode && fresh.account.id !== state.session.account.id) {
      location.reload()
      return
    }
    const changedDay = fresh.today !== state.session.today
    if (realMode) {
      fresh.catalog = state.session.catalog
      fresh.zones = state.session.zones
    }
    state.session = fresh
    if (realMode && fresh.catalog !== 'ready') void loadAreaCatalogue()
    const notified = notificationMeal(state.notificationLink, fresh.account.preferences.times)
    state.notificationTarget = Boolean(notified)
    const upcoming = notified ?? fresh.upcoming
    const changedMeal = upcoming.date !== state.target.date || upcoming.meal !== state.target.meal
    if (changedMeal) {
      state.target = upcoming
      state.exclude = []
      state.daily = null
    }
    if ((changedMeal || (realMode && state.loading !== 'today')) && route().screen === 'today' && !dialog.open) await daily()
    if ((changedDay || realMode) && route().screen === 'journal' && !dialog.open) await loadJournal()
    if (realMode && route().screen === 'account' && !dialog.open) {
      state.preferences = fresh.account.preferences
      state.locale = state.preferences.locale
      render()
      await loadHabits()
    }
    void syncPush()
  } catch {
    // Preserve the current screen while the connection recovers.
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) flushDiscoveryViews()
  watchDailyViews()
  void syncVisibleApp()
})
window.addEventListener('pagehide', flushDiscoveryViews)
window.addEventListener('online', flushDiscoveryViews)
window.addEventListener('focus', syncVisibleApp)
if (realMode && !outingPilot && 'serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', event => {
    if (event.data?.type === 'helpeat-push-changed') void syncPush()
  })
}
if (realMode && !outingPilot) setInterval(() => {
  if (!signedIn() || document.hidden || dialog.open || route().screen !== 'today') return
  const upcoming = notificationMeal(state.notificationLink, state.preferences.times) ?? nextMeal()
  if (upcoming.date !== state.target.date || upcoming.meal !== state.target.meal) void syncVisibleApp()
}, 60_000)

void initialize()
