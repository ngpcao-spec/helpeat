import { label, normalize } from './catalog.mjs'
import { slots } from './time.mjs'

const journalDishNameLimit = 100
const cache = new WeakMap()
const compareKeys = (a, b) => a < b ? -1 : Number(a > b)
const displayName = name => typeof name === 'string' ? name : label(name ?? {}) ?? ''

function nameKey(name) {
  return normalize(displayName(name))
    .replace(/^[*•]+\s*|^[a-z]?\d+\s*[:.)-]\s*/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

// Each entry names a preparation, independently of toppings and shop names.
// Leave broad prefixes such as bánh mì, bún, cơm and mì alone.
const recipeNames = [
  'banh canh kho', 'banh canh', 'banh uot', 'banh xeo', 'banh can', 'banh cuon',
  'banh mi chao', 'banh mi op la', 'banh mi xiu mai', 'bo ne', 'bun bo nam bo', 'bun bo', 'bun ca',
  'bun cha gach cua', 'bun cha cua', 'bun cha muc', 'bun cha tom', 'bun cha',
  'bun dau mam tom', 'bun mam nem', 'bun oc', 'bun rieu', 'bun thit nuong', 'com tam',
  'com ga hai nam', 'com ga hoi an', 'com ga xoi mo', 'com ga',
  'goi cuon', 'hu tieu nam vang', 'hu tieu my tho', 'hu tieu sa dec', 'mi quang', 'nem nuong',
  'pho bo kho', 'pho ga', 'pho xao',
]
const knownPreparations = new Set([...recipeNames, 'pho bo'])

function preparationKey(key) {
  const name = key.replace(/^my quang(?= |$)/, 'mi quang').replace(/^bank mi(?= |$)/, 'banh mi')
    .replace(/^com chien(?= |$)/, 'com rang')
  if (/^bun cha ca(?: |$)/.test(name)) return 'bun ca'
  if (/^bun bo (?:xao|tron)(?: |$)/.test(name)) return 'bun bo nam bo'
  if (/^(?:com (?:dui toi|dui ga|canh ga|uc ga)|ga nuong com)(?: |$)/.test(name)) return 'com ga'
  if (/^nem (?:nh|ninh hoa)(?: |$)/.test(name)) return 'nem nuong'
  if (/^pho bo kho(?: |$)/.test(name)) return 'pho bo kho'
  if (name === 'pho' || /^pho (?:bo|tai|nam|ngam|gau|gan|sach|duoi|dui|thap cam|nho|bat da|tho da)(?: |$)/.test(name)
    || /^(?:(?:special|snecial|mixed|rare|brisket|kobe) )?beef pho(?: |$)/.test(name)) return 'pho bo'
  return recipeNames.find(base => name === base || name.startsWith(base + ' ')) ?? name
}

// These separators can introduce an inline translation. Multiple Vietnamese
// preparations divided by '/' stay distinct from unambiguous aliases.
function menuNames(name) {
  const full = displayName(name)
  const keys = [nameKey(full)]
  const translation = full.match(/^(.+?)(?:\s*[/,]|\s*\()\s*((?:Vietnamese |Fish noodle |Sizzling pan |Fried egg bread |Beef steak |Galette vietnamienne |Vermicelles de riz |[\p{Script=Hangul}])[\s\S]*)/iu)
  if (translation) keys.push(nameKey(translation[1]), nameKey(translation[2]))
  return keys.filter(Boolean)
}

export function dishFamilies(restaurants) {
  if (cache.has(restaurants)) return cache.get(restaurants)
  const dishes = restaurants.flatMap(restaurant => restaurant.dishes)
  const parents = new Map()
  const dishesById = new Map()
  const parentImages = new Map()
  const referenceNames = new Map()

  for (const dish of dishes) {
    const name = nameKey(dish.name)
    const parent = nameKey(dish.variantOf)
    if (parent && parent !== name && (!parents.has(name) || parent < parents.get(name))) parents.set(name, parent)
    const reference = dish.imageReference?.id
    if (reference && reference !== dish.id) {
      const names = referenceNames.get(reference) ?? new Set()
      names.add(name)
      referenceNames.set(reference, names)
    }
  }

  // Approved preparation links resolve matching names. A shared image file
  // alone is insufficient because Home Reviews can reuse it for another dish.
  for (const dish of dishes) referenceNames.get(dish.id)?.add(nameKey(dish.name))
  const preparationParents = new Map()
  for (const linkedNames of referenceNames.values()) {
    const names = [...linkedNames].filter(Boolean)
    const anchors = [...new Set([...names, ...names.map(name => parents.get(name)).filter(Boolean)])]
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

  function documentedRoot(name) {
    const path = new Map()
    while (parents.has(name)) {
      if (path.has(name)) return [...path.keys()].slice(path.get(name)).sort(compareKeys)[0]
      path.set(name, path.size)
      name = parents.get(name)
    }
    return name
  }

  for (const dish of dishes) {
    const name = nameKey(dish.name)
    const parent = nameKey(dish.variantOf)
    const root = documentedRoot(parent || name)
    const independentPho = root === 'pho' && /^pho (?:ga|xao|bo kho)(?: |$)/.test(name)
    const key = preparationKey(independentPho ? name : root)
    const existing = dishesById.get(dish.id)
    const rank = Number(Boolean(parent)) * 2 + Number(knownPreparations.has(key))
    if (!existing || rank > existing.rank || rank === existing.rank && key < existing.key) {
      dishesById.set(dish.id, { key, parent, root, rank })
    }
    if (!parent && dish.image
      && (!parentImages.has(name) || `${dish.id}:${dish.image}` < `${parentImages.get(name).id}:${parentImages.get(name).image}`)) {
      parentImages.set(name, dish)
    }
  }

  const byAlias = new Map()
  const translations = new Map()
  function addAlias(index, text, key) {
    if (!text) return
    const keys = index.get(text) ?? new Set()
    keys.add(key)
    index.set(text, keys)
  }

  for (const dish of dishes) {
    const { key } = dishesById.get(dish.id)
    const [full, nativeLabel, translated] = menuNames(dish.name)
    addAlias(byAlias, full, key)
    addAlias(byAlias, nativeLabel, key)
    addAlias(translations, translated, key)
    if (dish.name?.vi) addAlias(translations, nameKey(dish.name.fr), key)
  }

  // A translation-only offer can follow a known bilingual offer only when
  // that translation identifies a single preparation in the catalogue.
  for (const dish of dishes) {
    const entry = dishesById.get(dish.id)
    const key = nameKey(dish.name)
    const known = translations.get(key)
    if (!entry.parent && !knownPreparations.has(entry.key) && entry.key === key && known?.size === 1) {
      entry.key = known.values().next().value
    }
  }

  const stableKeys = new Set([...dishesById.values()].map(entry => entry.key))
  function keysFor(dishId, name) {
    if (dishesById.has(dishId)) return [dishesById.get(dishId).key]
    const key = nameKey(name)
    if (!key) return []
    if (stableKeys.has(key)) return [key]
    const own = preparationKey(documentedRoot(key))
    const translated = translations.get(key)
    if (own === key && translated?.size === 1) return [...translated]
    const aliases = byAlias.get(key)
    return aliases?.size === 1 ? [...aliases] : [own]
  }

  const identities = {
    keysFor, keyFor: (id, name) => keysFor(id, name)[0] ?? '',
    imageFor: id => parentImages.get(dishesById.get(id)?.root),
  }
  cache.set(restaurants, identities)
  return identities
}

export function dailyOfferRestaurants(restaurants, dishId) {
  return restaurants.map(restaurant => ({ ...restaurant, dishes: restaurant.dishes.filter(dish => {
    if (dish.source === 'restaurant_name' || dishId && dishId !== dish.id) return false
    const title = displayName(dish.name)
    if (!dish.variantOf && !dish.imageReference && /^[-–—•]\s/.test(title)) return false
    const name = nameKey(title.split(/[(/|]/, 1)[0])
    if (!dish.variantOf && /^(?:to binh thuong|dac biet thom|dac biet|thap cam)$/.test(name)) return false
    if (/^(?:khoai tay chien|french fries|xuc xich duc|da ech chien gion)$/.test(name)
      || /^chan ga (?:hap hanh|chien gion lac toi)$/.test(name)) return false
    const names = typeof dish.name === 'string' ? [dish.name] : Object.values(dish.name)
    return !names.some(name => name.length > journalDishNameLimit && [...name].length > journalDishNameLimit)
  }) }))
}

export function previousMealFamilies(meals, target, identities) {
  const rows = Array.isArray(meals) ? meals : meals ? [meals] : []
  const sequence = slot => slots.indexOf(slot)
  const previous = rows.filter(row => row?.status === 'confirmed').map(row => ({
    date: row.meal_date ?? row.date, slot: row.meal_slot ?? row.meal ?? row.slot,
    dishes: row.helpeat_meal_items ?? row.dishes ?? [],
  })).filter(row => row.date && sequence(row.slot) >= 0 && (row.date < target.date
    || row.date === target.date && sequence(row.slot) < sequence(target.meal)))
    .sort((a, b) => compareKeys(b.date, a.date) || sequence(b.slot) - sequence(a.slot))[0]
  return new Set(previous?.dishes.flatMap(dish => typeof dish === 'string' ? identities.keysFor(null, dish)
    : identities.keysFor(dish.dish_id ?? dish.dishId ?? dish.id, dish.name)))
}

export const knownDishDetails = dish => Number(Boolean(dish.image || dish.imageReference?.imageUrl))
  + Number(dish.restaurants?.[0]?.price != null)

export function excludePreviousMeal(candidates, families, keyFor) {
  if (!families?.size) return candidates
  const fresh = candidates.filter(candidate => !families.has(keyFor(candidate)))
  return fresh.length ? fresh : candidates
}

export function uniqueDailyFamilies(dishes, identities, { excludedFamilies = [], previousMealFamilies: previous,
  limit = Infinity, preferComplete = true } = {}) {
  const excluded = new Set([...excludedFamilies].map(key => identities.keyFor(null, key)))
  const eligible = new Map()
  for (const dish of dishes) {
    const family = identities.keyFor(dish.id, dish.name)
    if (!family || excluded.has(family)) continue
    const prior = eligible.get(family)
    if (!prior || preferComplete && dish.score === prior.score && knownDishDetails(dish) > knownDishDetails(prior)) {
      eligible.set(family, dish)
    }
  }
  const fresh = excludePreviousMeal([...eligible.values()], previous, dish => identities.keyFor(dish.id, dish.name))
  if (preferComplete) fresh.sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || knownDishDetails(b) - knownDishDetails(a))
  return fresh.slice(0, limit)
}
