import { restaurantHoursAt } from './time.mjs'
import { verifiedDailyMapPosition } from './daily-map-positions.mjs'

const meals = new Set(['breakfast', 'lunch', 'dinner'])
const key = /^[a-zA-Z0-9_-]{1,96}$/
const dailyMapCoordinates = typeof __HELPEAT_DAILY_MAP__ === 'undefined' || __HELPEAT_DAILY_MAP__

export const dailyRecommendationLimit = 10
export const dailyCandidateLimit = 120
export const dailyRecommendationVersion = 'daily-primary-address-v1'

export function label(value, locale = 'vi') {
  return value[locale] || value.vi || value.fr
}

export function normalize(value) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/đ/g, 'd').trim()
}

const nonMealCategories = /^(?:desserts?|boissons?|drinks?|beverages?|sauces?|condiments?|accompagnements?|sides?|side dishes?|toppings?|trang mieng|mon trang mieng|nuoc uong|do uong|giai khat|nuoc cham|mon an kem|do an kem|mon phu)$/
const nonMealNames = /^(?:trang mieng|mon trang mieng|thach|yaourt|yogurt|sua chua|che|kem|banh flan|flan|tra|ca phe|coffee|cafe|nuoc ep|nuoc ngot|nuoc suoi|nuoc dua|nuoc mia|nuoc mam|nuoc cham|xi dau|sinh to|juice|smoothie|coca|pepsi|bia|ruou|sot|sauce|topping|mon an kem|do an kem|dessert)(?: |$)/
const plainSides = /^(?:com trang|chao trang|bun them|mi them|banh mi them|trung them|rau them|rau luoc|rau song|rau muong xao toi|khoai tay chien|riz blanc|plain rice|french fries)$/

function isMainMealDish(dish) {
  const menuName = normalize(label(dish.name)).replace(/^[a-z]?\d+\s*[:.)-]\s*/, '').replace(/\s+/g, ' ')
  return !nonMealCategories.test(normalize(dish.category ?? '')) && !nonMealNames.test(menuName) && !plainSides.test(menuName)
}

function text(value, limit = 200) {
  return typeof value === 'string' ? value.trim().slice(0, limit) : ''
}

function localized(value) {
  if (typeof value === 'string') return { vi: text(value), fr: '' }
  return { vi: text(value?.vi), fr: text(value?.fr) }
}

function httpsUrl(value, allowLoopback = false) {
  try {
    const url = new URL(value)
    const local = allowLoopback && url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    return (url.protocol === 'https:' || local) && !url.username && !url.password ? url.href : ''
  } catch {
    return ''
  }
}

function illustrationReference(value, dishId) {
  if (typeof value?.id !== 'string' || !key.test(value.id)) return null
  const imageDishId = typeof value.imageDishId === 'string' && key.test(value.imageDishId)
    && value.imageDishId !== dishId && value.imageDishId !== value.id ? value.imageDishId : null
  if (value.id === dishId && !imageDishId) return null
  return { id: value.id, imageUrl: httpsUrl(value.imageUrl), ...(imageDishId ? { imageDishId } : {}) }
}

export function dishIllustrations(dish) {
  const own = httpsUrl(dish.image, true)
  const shared = illustrationReference(dish.imageReference, dish.id)?.imageUrl
  return [
    ...(own ? [{ url: own, caption: dish.imageSource === 'ai_generated' ? 'dishIllustration' : '' }] : []),
    ...(shared && shared !== own ? [{ url: shared, caption: 'preparationIllustration' }] : []),
  ]
}

function number(value, min, max) {
  return Number.isFinite(value) && value >= min && value <= max ? value : null
}

export function homeCatalog(payload) {
  if (payload?.source !== 'HOME Reviews' || payload.version !== 1 || !Array.isArray(payload.restaurants)) {
    throw new Error('Invalid HOME Reviews export')
  }
  return readRestaurants(payload.restaurants.filter(place => place?.venueType === 'street_food'), true)
}

export function demoCatalog(restaurants) {
  return readRestaurants(restaurants)
}

function readRestaurants(items, useMainDishImage = false) {
  const restaurants = new Map()
  for (const item of items) {
    if (!item || typeof item.id !== 'string' || !key.test(item.id)) continue
    const name = localized(item.name)
    const zone = text(item.zone)
    if (!label(name)) continue
    const dishes = []
    const seen = new Set()
    const publishedDishes = Array.isArray(item.dishes) ? item.dishes : []
    for (const dish of publishedDishes) {
      if (dish?.enabled !== true) continue
      const dishName = localized(dish.name)
      if (typeof dish.id !== 'string' || !key.test(dish.id) || !label(dishName) || seen.has(dish.id)) continue
      seen.add(dish.id)
      const price = number(dish.priceVnd, Number.MIN_VALUE, Infinity)
      const variantOf = useMainDishImage && text(dish.variantOf, 100)
      dishes.push({
        id: dish.id,
        name: dishName,
        family: text(dish.family, 80),
        category: text(dish.category, 80),
        meals: Array.isArray(dish.meals) ? dish.meals.filter(meal => meals.has(meal)) : [],
        price, maxPrice: price == null ? null : number(dish.maxPriceVnd, price, Infinity),
        image: httpsUrl(dish.imageUrl),
        imageSource: dish.imageSource === 'ai_generated' ? 'ai_generated' : null,
        imageReference: useMainDishImage ? illustrationReference(dish.imageReference, dish.id) : null,
        source: dish.source === 'manual' ? 'manual' : 'menu',
        ...(variantOf ? { variantOf } : {}),
      })
    }
    let specialty = localized(item.specialty)
    let specialtySource = label(specialty) ? (item.specialtySource === 'manual' ? 'manual' : 'menu') : null
    const first = dishes[0]
    // Keep the restaurant's main illustration even if its catalogue entry is a synthetic fallback.
    let mainDishImage = useMainDishImage && first && publishedDishes[0]?.enabled === true && publishedDishes[0].id === first.id
      && label(first.name) === label(specialty) && first.imageSource === 'ai_generated' ? first.image : ''
    const represents = base => dishes.some(dish => dish.variantOf && normalize(dish.variantOf) === normalize(base))
    if (label(specialty) && represents(label(specialty))) {
      const fallback = publishedDishes.find(dish => dish?.enabled === true && dish.specialtyFallback === true
        && normalize(label(localized(dish.name))) === normalize(label(specialty)))
      const fallbackIndex = fallback ? dishes.findIndex(dish => dish.id === fallback.id) : -1
      if (fallbackIndex >= 0) dishes.splice(fallbackIndex, 1)
    }
    const inferred = useMainDishImage && !label(specialty) ? item.nameSpecialty : null
    if (inferred?.source === 'restaurant_name' && typeof inferred.id === 'string' && key.test(inferred.id)) {
      const inferredName = localized(inferred.name)
      if (label(inferredName)) {
        specialty = inferredName
        specialtySource = 'restaurant_name'
        const image = httpsUrl(inferred.imageUrl)
        const exact = dishes.find(dish => dish.id === inferred.id)
        if (exact && !exact.image && image) {
          exact.image = image
          exact.imageSource = inferred.imageSource === 'ai_generated' ? 'ai_generated' : null
        }
        if (represents(label(inferredName))) {
          if (inferred.imageSource === 'ai_generated') mainDishImage = httpsUrl(inferred.imageUrl)
        } else if (!seen.has(inferred.id) && !dishes.some(dish => normalize(label(dish.name)) === normalize(label(inferredName)))) {
          dishes.push({
            id: inferred.id, name: inferredName, source: specialtySource,
            family: '', meals: [], price: null, maxPrice: null, image,
            imageSource: image && inferred.imageSource === 'ai_generated' ? 'ai_generated' : null,
            imageReference: illustrationReference(inferred.imageReference, inferred.id),
          })
        }
      }
    }
    if (!dishes.length) continue
    const scoreMax = number(item.homeScoreMax, 1, Infinity) ?? 100
    restaurants.set(item.id, {
      id: item.id, name, zone, address: text(item.address), maps: httpsUrl(item.mapsUrl),
      venueType: item.venueType ?? null, specialty, specialtySource, photo: httpsUrl(item.photoUrl), mainDishImage,
      lat: number(item.latitude, -90, 90), lng: number(item.longitude, -180, 180),
      score: number(item.homeScore, 0, scoreMax), scoreMax,
      reviewCount: Number.isSafeInteger(item.homeReviewCount) && item.homeReviewCount > 0 ? item.homeReviewCount : null,
      budget: number(item.budgetPerPersonVnd, 1, 10_000_000),
      capacity: number(item.maxGroupSize, 1, 1000),
      hours: Array.isArray(item.hours) ? item.hours.filter(day => Number.isInteger(day?.day) && day.day >= 0 && day.day <= 6
        && (day.status === 'closed' || (day.status === 'parsed' && Array.isArray(day.intervals) && day.intervals.length
          && day.intervals.every(slot => Number.isInteger(slot?.start) && Number.isInteger(slot?.end)
            && slot.start >= 0 && slot.start < 1440 && slot.end > slot.start && slot.end <= 2880)))) : [],
      issues: Array.isArray(item.recurringIssues) ? item.recurringIssues.map(localized).filter(issue => label(issue)).slice(0, 8) : [],
      dishes,
    })
  }
  return [...restaurants.values()]
}

export function catalogClient(url, token) {
  if (url) {
    const endpoint = new URL(url)
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname)
    if ((endpoint.protocol !== 'https:' && !(local && endpoint.protocol === 'http:')) || endpoint.username || endpoint.password) {
      throw new Error('HOME_CATALOG_URL must use HTTPS outside loopback')
    }
  }
  let request
  return async () => {
    if (!url) return { status: 'unconnected', restaurants: [] }
    request ??= (async () => {
      try {
        const response = await fetch(url, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          redirect: 'error', signal: AbortSignal.timeout(6000),
        })
        if (!response.ok) throw new Error('HOME Reviews unavailable')
        return { status: 'ready', restaurants: homeCatalog(await response.json()) }
      } catch {
        return { status: 'unavailable', restaurants: [] }
      }
    })()
    try {
      return await request
    } finally {
      request = undefined
    }
  }
}

function distance(coordinates, restaurant) {
  if (!coordinates || restaurant.lat == null || restaurant.lng == null) return Infinity
  const radians = Math.PI / 180
  const { lat, lng } = coordinates
  const averageLatitude = (lat + restaurant.lat) / 2 * radians
  return 111.195 * Math.hypot(lat - restaurant.lat, (lng - restaurant.lng) * Math.cos(averageLatitude))
}

export function inArea(restaurants, zone, coordinates) {
  if (zone) return restaurants.filter(restaurant => normalize(restaurant.zone) === normalize(zone))
  if (coordinates) return restaurants.filter(restaurant => distance(coordinates, restaurant) <= 12)
  return []
}

export function publicRestaurant(restaurant, dish, coordinates) {
  const distanceKm = distance(coordinates, restaurant)
  return {
    id: restaurant.id, name: restaurant.name, zone: restaurant.zone, address: restaurant.address,
    venueType: restaurant.venueType, distanceKm: Number.isFinite(distanceKm) ? distanceKm : null,
    specialty: restaurant.specialty, specialtySource: restaurant.specialtySource,
    dishSource: dish?.source ?? null, photo: restaurant.photo, hours: restaurant.hours,
    maps: restaurant.maps, score: restaurant.score, scoreMax: restaurant.scoreMax, reviewCount: restaurant.reviewCount,
    issues: restaurant.issues,
    price: dish ? dish.price : restaurant.budget, maxPrice: dish?.maxPrice ?? null,
    mealSlotsKnown: dish ? dish.meals.length > 0 : null,
    mainDishImage: restaurant.mainDishImage, dishImage: dish?.image, dishImageSource: dish?.imageSource,
    imageReference: dish?.imageReference ?? null,
  }
}

export function selectDailyRestaurant(dish, id) {
  const selected = dish?.restaurants.find(place => place.id === id)
  if (!selected) return null
  if (selected === dish.restaurants[0]) return dish
  return {
    ...dish, image: selected.dishImage, imageSource: selected.dishImageSource, mainDishImage: selected.mainDishImage,
    imageReference: selected.imageReference ?? null,
    restaurants: [selected, ...dish.restaurants.filter(place => place !== selected)],
  }
}

function historyWeight(history, dish, meal) {
  const names = Object.values(dish.name).filter(Boolean).map(normalize)
  if (!Array.isArray(history)) {
    const count = items => items?.find(item => names.includes(normalize(item.name)))?.count ?? 0
    const timeCount = count(history.byMeal?.[meal])
    const recent = history.recent?.filter(entry => entry.dishes.some(name => names.includes(normalize(name)))).length ?? 0
    const family = history.families?.find(item => item.family === dish.family)?.count ?? 0
    return Math.max(count(history.dishes), timeCount, recent) * 1.6 + timeCount * 0.8 + family * 0.8
  }
  let weight = 0
  for (const entry of history) {
    if (entry.status !== 'confirmed') continue
    for (const consumed of entry.dishes) {
      const exact = consumed.id === dish.id || names.includes(normalize(consumed.name))
      const family = dish.family && normalize(consumed.family || '') === normalize(dish.family)
      if (exact || family) weight += (exact ? 1.6 : 0.8) * (entry.meal === meal ? 1.5 : 1)
    }
  }
  return weight
}

export function dailyCandidates(restaurants, meal, history, coordinates, excluded = [], limit = 12, serviceTime, includeNonMain = false) {
  const groups = new Map()
  for (const restaurant of restaurants) {
    if (serviceTime && restaurantHoursAt(restaurant.hours, serviceTime) === 'closed') continue
    const distanceKm = distance(coordinates, restaurant)
    for (const dish of restaurant.dishes) {
      if (dish.meals.length && !dish.meals.includes(meal)) continue
      if (!includeNonMain && !isMainMealDish(dish)) continue
      const group = groups.get(dish.id) ?? { dish, places: [] }
      const quality = (restaurant.score ?? 0) / restaurant.scoreMax * 12.5 - restaurant.issues.length * 1.3
      const score = quality - (Number.isFinite(distanceKm) ? distanceKm * 0.35 : 0)
      group.places.push({ restaurant, dish, score, distanceKm })
      groups.set(dish.id, group)
    }
  }
  const candidates = [...groups.values()].map(({ dish, places }) => {
    places.sort(serviceTime ? (a, b) => Number(a.restaurant.score == null) - Number(b.restaurant.score == null)
      || (b.restaurant.score ?? 0) / b.restaurant.scoreMax - (a.restaurant.score ?? 0) / a.restaurant.scoreMax
      || a.distanceKm - b.distanceKm || a.restaurant.id.localeCompare(b.restaurant.id) : (a, b) => b.score - a.score)
    const habit = historyWeight(history, dish, meal)
    const { restaurant, dish: recommendedDish, score } = places[0]
    return {
      id: dish.id, name: dish.name, family: dish.family, image: recommendedDish.image, imageSource: recommendedDish.imageSource,
      imageReference: recommendedDish.imageReference ?? null,
      mainDishImage: restaurant.mainDishImage,
      restaurants: places.map(({ restaurant, dish }) => {
        const result = publicRestaurant(restaurant, dish, coordinates)
        const position = dailyMapCoordinates && verifiedDailyMapPosition(restaurant.id, restaurant.address)
        return position ? { ...result, mapPosition: position } : result
      }),
      score: score + Math.min(habit, 8) + (habit === 0 ? 2 : 0),
      familiar: habit > 0,
      near: distance(coordinates, restaurant) < 3,
    }
  }).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))

  const fresh = candidates.filter(candidate => !excluded.includes(candidate.id))
  return (fresh.length ? fresh : candidates).slice(0, limit)
}

export function groupCandidates(restaurants, party, budget, wish = '', coordinates) {
  const terms = normalize(wish).split(/\s+/).filter(term => term.length > 2)
  return restaurants.filter(restaurant => (restaurant.budget == null || restaurant.budget * party <= budget)
    && (restaurant.capacity == null || restaurant.capacity >= party))
    .map(restaurant => {
      const keywords = normalize(restaurant.dishes.map(dish => `${label(dish.name, 'vi')} ${label(dish.name, 'fr')} ${dish.family}`).join(' '))
      return {
        ...publicRestaurant(restaurant, null, coordinates), capacity: restaurant.capacity,
        total: restaurant.budget == null ? null : restaurant.budget * party,
        rank: terms.filter(term => keywords.includes(term)).length * 5 - restaurant.issues.length * 8,
        menu: restaurant.dishes.filter(dish => dish.source !== 'restaurant_name').map(dish => dish.name).slice(0, 12),
      }
    }).sort((a, b) => Number(a.total == null) - Number(b.total == null)
      || b.rank - a.rank
      || Number(a.score == null) - Number(b.score == null)
      || (a.score != null && b.score != null ? b.score / b.scoreMax - a.score / a.scoreMax : 0)
      || a.id.localeCompare(b.id)).slice(0, 12)
}
