import { dailyCandidates, normalize } from './catalog.mjs'
import { dailyOfferRestaurants, dishFamilies, excludePreviousMeal, knownDishDetails } from './dish-families.mjs'
import { initialTimes } from './time.mjs'

const discoveryLimit = 5
const defaultCooldownDays = 7
const dayInMilliseconds = 86_400_000
const compareKeys = (a, b) => a < b ? -1 : Number(a > b)
const nameKey = name => normalize(name ?? '').replace(/\s+/g, ' ')

// Reuse the family prefixes from the existing SQL habits summary for dishes
// whose publication does not contain a family or category.
function familyOf(dish, category, mainDish) {
  if (dish.family || category) return nameKey(dish.family || category)
  if (/^(pho|bun|mi|mien|hu tieu)( |$)/.test(mainDish)) return 'noodles'
  if (/^(com|xoi|chao)( |$)/.test(mainDish)) return 'rice'
  if (/^(banh mi|sandwich)( |$)/.test(mainDish)) return 'sandwich'
  if (/^(goi cuon|cha gio|nem|rouleaux)( |$)/.test(mainDish)) return 'rolls'
  if (/^(canh|sup|soupe)( |$)/.test(mainDish)) return 'soup'
  return ''
}

function consumptionByMainDish(consumed, keysFor) {
  const matches = new Map()
  for (const { dishId, name, count, recentCount, recentMeals } of consumed) {
    for (const key of keysFor(dishId, name)) {
      const previous = matches.get(key) ?? { count: 0, recentCount: 0, recentMeals: new Set() }
      previous.count = Math.max(count ?? 0, previous.count)
      previous.recentCount = Math.max(recentCount ?? 0, previous.recentCount)
      for (const meal of recentMeals ?? []) previous.recentMeals.add(meal)
      matches.set(key, previous)
    }
  }
  return matches
}

function mainDishImage(dish, parent) {
  if (dish.imageReference?.imageUrl || !parent || dish.id === parent.id || dish.image === parent.image) return dish
  return { ...dish, image: '', imageSource: null, imageReference: { id: parent.id, imageUrl: parent.image } }
}

export function discoveryCandidates({ restaurants, area, meal, date, coordinates, dishId, suggestions = [], consumed = [],
  excludedFamilies = [], previousMealFamilies, serviceTime = { date, time: initialTimes[meal] } }) {
  if (!area.length || !initialTimes[meal]) return []
  const { keysFor, keyFor, imageFor } = dishFamilies(restaurants)
  const excluded = new Set([...excludedFamilies].map(key => keyFor(null, key)))
  for (const dish of suggestions) {
    for (const key of keysFor(dish.id, dish.name)) excluded.add(key)
  }
  const history = consumptionByMainDish(consumed, keysFor)
  const categories = new Map()
  const available = dailyOfferRestaurants(area, dishId)
  for (const restaurant of available) {
    for (const dish of restaurant.dishes) {
      const category = nameKey(dish.category)
      if (category && (!categories.has(dish.id) || category < categories.get(dish.id))) categories.set(dish.id, category)
    }
  }
  const eligible = dailyCandidates(available, meal, [], coordinates, [], Infinity, serviceTime)
  const candidates = eligible.flatMap(dish => {
    const mainDish = keyFor(dish.id, dish.name)
    const previous = history.get(mainDish)
    if (!mainDish || excluded.has(mainDish) || Math.max(previous?.recentCount ?? 0, previous?.recentMeals.size ?? 0) >= 2) return []
    const [restaurant] = dish.restaurants
    return [{
      dish: mainDishImage(dish, imageFor(dish.id)), mainDish,
      family: familyOf(dish, categories.get(dish.id), mainDish),
      consumed: Boolean(previous?.count), rated: restaurant.score != null,
      quality: (restaurant.score ?? 0) / restaurant.scoreMax * 12.5 - restaurant.issues.length * 1.3,
      distance: restaurant.distanceKm ?? Infinity,
    }]
  })
  return excludePreviousMeal(candidates, previousMealFamilies, candidate => candidate.mainDish)
}

function compareCandidates(a, b) {
  return Number(a.consumed) - Number(b.consumed) || Number(b.rated) - Number(a.rated)
    || b.quality - a.quality || knownDishDetails(b.dish) - knownDishDetails(a.dish) || a.distance - b.distance
    || compareKeys(a.mainDish, b.mainDish) || compareKeys(a.dish.id, b.dish.id)
}

export function selectDiscoveries({ candidates, date, meal, today = date, cooldownDays = defaultCooldownDays,
  placements = [], history = [], blockers = [], ignoreOwnPlacements = false, strictCooldown = ignoreOwnPlacements, identity }) {
  const picked = []
  const used = new Set()
  const families = new Set()
  const canonicalKey = key => identity?.keyFor(null, key) || key
  const reserved = new Set(blockers.map(canonicalKey))
  for (const item of placements) {
    if (item.meal !== meal) reserved.add(canonicalKey(item.mainDish))
  }
  const candidatesByMainDish = new Map()
  for (const candidate of [...candidates].sort(compareCandidates)) {
    if (!candidatesByMainDish.has(candidate.mainDish)) candidatesByMainDish.set(candidate.mainDish, [])
    candidatesByMainDish.get(candidate.mainDish).push(candidate)
  }

  function pick(candidate) {
    picked.push(candidate)
    used.add(candidate.mainDish)
    if (candidate.family) families.add(candidate.family)
  }

  const lastSeen = new Map()
  for (const record of history) {
    const key = canonicalKey(record.mainDish)
    if (record.date === today && record.meal && record.meal !== meal) reserved.add(key)
    if (record.date <= today && record.date > (lastSeen.get(key) ?? '')) lastSeen.set(key, record.date)
  }

  const ownPlacements = ignoreOwnPlacements ? [] : placements.filter(item => item.meal === meal).sort((a, b) => a.position - b.position)
  for (const item of ownPlacements) {
    const key = canonicalKey(item.mainDish)
    if (reserved.has(key) || used.has(key)) continue
    const matches = candidatesByMainDish.get(key)
    if (!matches) continue
    pick(matches.find(candidate => candidate.dish.id === item.dishId) ?? matches[0])
    if (picked.length === discoveryLimit) return picked
  }

  const oldestAllowed = Date.parse(today) - cooldownDays * dayInMilliseconds
  const recentlyShown = candidate => Date.parse(lastSeen.get(candidate.mainDish)) >= oldestAllowed
  const compareRecency = (a, b) => {
    if (!recentlyShown(a)) return recentlyShown(b) ? -1 : 0
    if (!recentlyShown(b)) return 1
    return compareKeys(lastSeen.get(a.mainDish), lastSeen.get(b.mainDish))
  }
  const remaining = [...candidatesByMainDish.values()].map(matches => matches[0])
    .filter(candidate => !reserved.has(candidate.mainDish) && !used.has(candidate.mainDish) && (!strictCooldown || !recentlyShown(candidate)))
    .sort((a, b) => compareRecency(a, b) || compareCandidates(a, b))

  while (remaining.length && picked.length < discoveryLimit) {
    const first = remaining[0]
    const differentFamily = !picked.length ? 0 : remaining.findIndex(candidate => candidate.consumed === first.consumed
      && compareRecency(first, candidate) === 0 && candidate.family && !families.has(candidate.family))
    const [candidate] = remaining.splice(Math.max(0, differentFamily), 1)
    pick(candidate)
  }
  return picked
}
