import { inArea, normalize, publicRestaurant } from './catalog.mjs'

const exactName = value => value.normalize('NFC').toLowerCase().trim().replace(/\s+/g, ' ')

export function journalCatalogue(restaurants, zone, coordinates) {
  const byVenue = new Map(restaurants.map(place => [place.id, place]))
  const area = new Set(inArea(restaurants, zone, coordinates).map(place => place.id))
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
    const primary = byVenue.get(entry.restaurantId)
    const exact = byName.get(exactName(entry.name))
    const accentless = [...(withoutAccents.get(normalize(entry.name)) ?? [])]
    const unambiguous = new Set(accentless.map(offer => offer.dish.id)).size === 1 ? accentless : []
    const offers = [...(byId.get(entry.id) ?? exact ?? unambiguous)]
    const ownOffer = offers.find(offer => offer.place === primary)
    const listed = offers.filter(offer => offer.dish.source !== 'restaurant_name')
    const nearby = listed.filter(offer => area.has(offer.place.id))
    // For an addressless entry, prefer an image of the dish itself. Use
    // another address's specialty illustration only when its image is unique.
    const ordered = [...nearby, ...listed]
    const dishImages = ordered.map(offer => offer.dish.image).filter(Boolean)
    const mainImages = [...new Set(ordered.map(offer => offer.place.mainDishImage).filter(Boolean))]
    const images = [...new Set((primary
      ? [ownOffer && primary.mainDishImage, ownOffer?.dish.image]
      : dishImages.length ? dishImages : [mainImages.length === 1 && mainImages[0]])
      .filter(Boolean))]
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
