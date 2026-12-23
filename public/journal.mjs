import { dishIllustrations, inArea, normalize, publicRestaurant } from './catalog.mjs'
import { slots } from './time.mjs'

const exactName = value => value.normalize('NFC').toLowerCase().trim().replace(/\s+/g, ' ')

function journalOffers(restaurants) {
  const byId = new Map()
  const byName = new Map()
  const withoutAccents = new Map()
  function add(index, key, offer) {
    if (!index.has(key)) index.set(key, new Set())
    index.get(key).add(offer)
  }
  for (const place of restaurants) {
    for (const dish of place.dishes) {
      const offer = { dish, place }
      add(byId, dish.id, offer)
      for (const title of Object.values(dish.name).filter(Boolean)) {
        add(byName, exactName(title), offer)
        add(withoutAccents, normalize(title), offer)
      }
    }
  }

  return entry => {
    const exact = byName.get(exactName(entry.name))
    const accentless = [...(withoutAccents.get(normalize(entry.name)) ?? [])]
    const unambiguous = new Set(accentless.map(offer => offer.dish.id)).size === 1 ? accentless : []
    return [...(byId.get(entry.id) ?? exact ?? unambiguous)]
  }
}

function publishedDishImages(restaurants) {
  const images = new Map()
  for (const { dishes } of restaurants) {
    for (const dish of dishes) {
      for (const { url, caption } of dishIllustrations(dish)) {
        const reference = dish.imageReference
        const id = caption === 'preparationIllustration' ? reference.imageDishId ?? reference.id : dish.id
        const previous = images.get(id)
        images.set(id, previous === undefined || previous === url ? url : null)
      }
    }
  }
  return images
}

export function journalCatalogue(restaurants, zone, coordinates) {
  const byVenue = new Map(restaurants.map(place => [place.id, place]))
  const area = new Set(inArea(restaurants, zone, coordinates).map(place => place.id))
  const offersFor = journalOffers(restaurants)
  let historicalImages
  return entry => {
    const primary = byVenue.get(entry.restaurantId)
    const offers = offersFor(entry)
    const ownOffer = offers.find(offer => offer.place === primary)
    const listed = offers.filter(offer => offer.dish.source !== 'restaurant_name')
    const nearby = listed.filter(offer => area.has(offer.place.id))
    const imageOffers = primary ? [ownOffer].filter(Boolean) : [...nearby, ...listed]
    const dishImages = imageOffers.flatMap(({ dish }) => dishIllustrations(dish).map(({ url }) => url))
    // For an addressless entry, keep a specialty image as a fallback when it is unique.
    const mainImages = [...new Set(imageOffers.map(offer => offer.place.mainDishImage).filter(Boolean))]
    const images = [...new Set((primary
      ? [ownOffer && primary.mainDishImage, ...dishImages]
      : dishImages.length ? dishImages : [mainImages.length === 1 && mainImages[0]])
      .filter(Boolean))]
    // A saved specialty can retain its illustration after variants replace it in the menu.
    if (!images.length && !ownOffer && primary && entry.id && primary.specialtySource !== 'restaurant_name'
      && Object.values(primary.specialty ?? {}).some(title => exactName(title) === exactName(entry.name))) {
      historicalImages ??= publishedDishImages(restaurants)
      const image = historicalImages.get(entry.id)
      if (image) images.push(image)
    }
    return {
      images,
      ...(entry.restaurantId ? {
        restaurant: primary ? { ...publicRestaurant(primary, ownOffer?.dish, coordinates),
          price: ownOffer?.dish.price ?? null } : null,
      } : { restaurants: nearby.map(offer => publicRestaurant(offer.place, offer.dish, coordinates))
        .filter((place, index, all) => all.findIndex(other => other.id === place.id) === index) }),
    }
  }
}

export const recentMealLimit = 10

export function recentConfirmedDishes(entries, today) {
  return entries.filter(entry => entry.status === 'confirmed' && entry.date <= today && entry.dishes.length)
    .sort((a, b) => b.date.localeCompare(a.date) || slots.indexOf(b.meal) - slots.indexOf(a.meal))
    .slice(0, recentMealLimit)
    .flatMap(meal => meal.dishes.map((dish, position) => ({ meal, dish, position })))
    .slice(0, recentMealLimit)
}

export function journalDishPhotos(restaurants) {
  const offersFor = journalOffers(restaurants)
  return ({ meal, dish }) => {
    const personal = [dish.photoUrl, meal.photoUrl].flatMap(image =>
      dishIllustrations({ image }).map(photo => ({ ...photo, caption: 'recentMealPersonalPhoto' })))
    const matches = offersFor(dish)
    const recordedRestaurant = matches.filter(offer => offer.place.id === dish.restaurantId)
    const sameDishElsewhere = matches.filter(offer => offer.place.id !== dish.restaurantId && offer.dish.id === dish.id)
    const offers = recordedRestaurant.length ? [...recordedRestaurant, ...sameDishElsewhere] : matches
    const catalogue = offers.flatMap(offer => dishIllustrations(offer.dish))
      .map(photo => ({ ...photo, caption: photo.caption || 'recentMealCataloguePhoto' }))
    return [...personal, ...catalogue].filter((photo, index, all) =>
      all.findIndex(source => source.url === photo.url) === index)
  }
}
