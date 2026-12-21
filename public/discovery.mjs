import { dailyCandidates, label, normalize } from './catalog.mjs'
import { initialTimes } from './time.mjs'

const discoveryLimit = 5
const defaultCooldownDays = 7
const dayInMilliseconds = 86_400_000
const journalDishNameLimit = 100
const compareKeys = (a, b) => a < b ? -1 : Number(a > b)
const nameKey = name => normalize(name ?? '').replace(/\s+/g, ' ')
const catalogueCache = new WeakMap()

// The Daily catalogue publishes the existing V14 attachment as a parent name.
// Use it even when the parent is not itself sold in the current area.
function catalogueIdentities(restaurants) {
  if (catalogueCache.has(restaurants)) return catalogueCache.get(restaurants)
  const dishes = restaurants.flatMap(restaurant => restaurant.dishes)
  const parents = new Map()
  const dishesById = new Map()
  const parentImages = new Map()
  const preparationNames = new Map()

  function addPreparationName(id, name) {
    const names = preparationNames.get(id) ?? new Set()
    names.add(name)
    preparationNames.set(id, names)
  }

  for (const dish of dishes) {
    const name = nameKey(label(dish.name))
    const parent = nameKey(dish.variantOf)
    if (parent && parent !== name && (!parents.has(name) || parent < parents.get(name))) parents.set(name, parent)
    if (dish.imageReference?.id && dish.imageReference.id !== dish.id) addPreparationName(dish.imageReference.id, name)
  }

  // An approved preparation reference corroborates a common catalogue name,
  // including when a published menu label appends its translation. The image
  // file itself may be borrowed and cannot establish that relationship.
  for (const dish of dishes) {
    if (preparationNames.has(dish.id)) addPreparationName(dish.id, nameKey(label(dish.name)))
  }
  const preparationParents = new Map()
  for (const names of preparationNames.values()) {
    const anchors = [...new Set([...names, ...[...names].map(name => parents.get(name)).filter(Boolean)])]
      .sort((a, b) => a.length - b.length || compareKeys(a, b))
    for (const name of names) {
      if (parents.has(name)) continue
      const anchor = anchors.find(candidate => name.startsWith(candidate + ' '))
      const previous = preparationParents.get(name)
      if (anchor && (!previous || anchor.length < previous.length || anchor.length === previous.length && anchor < previous)) {
        preparationParents.set(name, anchor)
      }
    }
  }
  for (const [name, parent] of preparationParents) parents.set(name, parent)

  function root(name) {
    const path = new Map()
    while (parents.has(name)) {
      if (path.has(name)) return [...path.keys()].slice(path.get(name)).sort(compareKeys)[0]
      path.set(name, path.size)
      name = parents.get(name)
    }
    return name
  }

  const keysByName = new Map()
  for (const dish of dishes) {
    const name = nameKey(label(dish.name))
    const parent = nameKey(dish.variantOf)
    const key = root(parent || name)
    const existing = dishesById.get(dish.id)
    if (!existing || Number(Boolean(parent)) > Number(Boolean(existing.parent))
      || Boolean(parent) === Boolean(existing.parent) && key < existing.key) dishesById.set(dish.id, { key, parent })
    if (!parent && name === key && dish.image
      && (!parentImages.has(key) || `${dish.id}:${dish.image}` < `${parentImages.get(key).id}:${parentImages.get(key).image}`)) {
      parentImages.set(key, dish)
    }
  }
  for (const dish of dishes) {
    const key = dishesById.get(dish.id).key
    for (const name of Object.values(dish.name).filter(Boolean).map(nameKey)) {
      const keys = keysByName.get(name) ?? new Set()
      keys.add(key)
      keysByName.set(name, keys)
    }
  }

  function keysFor(dishId, name) {
    if (dishesById.has(dishId)) return [dishesById.get(dishId).key]
    const normalized = nameKey(name)
    return keysByName.get(normalized) ?? [root(normalized)]
  }

  const result = { keysFor, parentImages }
  catalogueCache.set(restaurants, result)
  return result
}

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

export function discoveryCandidates({ restaurants, area, meal, date, coordinates, dishId, suggestions = [], consumed = [] }) {
  if (!area.length || !initialTimes[meal]) return []
  const { keysFor, parentImages } = catalogueIdentities(restaurants)
  const primaryMeals = new Set(suggestions.flatMap(dish => [...keysFor(dish.id, dish.name && label(dish.name))]))
  const history = consumptionByMainDish(consumed, keysFor)
  const categories = new Map()
  const available = area.map(restaurant => ({ ...restaurant, dishes: restaurant.dishes.filter(dish => {
    // A name-only specialty can appear in Daily but does not assert a published menu offer.
    if (dish.source === 'restaurant_name' || dishId && dishId !== dish.id) return false
    // A list fragment without an existing attachment does not identify a dish on its own.
    if (!dish.variantOf && !dish.imageReference && /^[-–—•]\s/.test(label(dish.name))) return false
    // Keep discovery cards confirmable through the existing journal in either language.
    if (Object.values(dish.name).some(name => name.length > journalDishNameLimit && [...name].length > journalDishNameLimit)) return false
    const category = nameKey(dish.category)
    if (category && (!categories.has(dish.id) || category < categories.get(dish.id))) categories.set(dish.id, category)
    return true
  }) }))
  const eligible = dailyCandidates(available, meal, [], coordinates, [], Infinity, { date, time: initialTimes[meal] })
  return eligible.flatMap(dish => {
    const [mainDish] = keysFor(dish.id, label(dish.name))
    const previous = history.get(mainDish)
    if (primaryMeals.has(mainDish) || Math.max(previous?.recentCount ?? 0, previous?.recentMeals.size ?? 0) >= 2) return []
    const [restaurant] = dish.restaurants
    return [{
      dish: mainDishImage(dish, parentImages.get(mainDish)), mainDish,
      family: familyOf(dish, categories.get(dish.id), mainDish),
      consumed: Boolean(previous?.count), rated: restaurant.score != null,
      quality: (restaurant.score ?? 0) / restaurant.scoreMax * 12.5 - restaurant.issues.length * 1.3,
      distance: restaurant.distanceKm ?? Infinity,
    }]
  })
}

function compareCandidates(a, b) {
  return Number(a.consumed) - Number(b.consumed) || Number(b.rated) - Number(a.rated)
    || b.quality - a.quality || a.distance - b.distance
    || compareKeys(a.mainDish, b.mainDish) || compareKeys(a.dish.id, b.dish.id)
}

export function selectDiscoveries({ candidates, date, meal, today = date, cooldownDays = defaultCooldownDays,
  placements = [], history = [], blockers = [] }) {
  const picked = []
  const used = new Set()
  const families = new Set()
  const reserved = new Set(blockers)
  for (const item of placements) {
    if (item.meal !== meal) reserved.add(item.mainDish)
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
    if (record.date === today && record.meal && record.meal !== meal) reserved.add(record.mainDish)
    if (record.date <= today && record.date > (lastSeen.get(record.mainDish) ?? '')) lastSeen.set(record.mainDish, record.date)
  }

  const ownPlacements = placements.filter(item => item.meal === meal).sort((a, b) => a.position - b.position)
  for (const item of ownPlacements) {
    if (reserved.has(item.mainDish) || used.has(item.mainDish)) continue
    const matches = candidatesByMainDish.get(item.mainDish)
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
    .filter(candidate => !reserved.has(candidate.mainDish) && !used.has(candidate.mainDish))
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
