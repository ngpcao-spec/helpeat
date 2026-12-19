// Independent positions verified in the OpenFreeMap prototype, Overture 2026-12-16.0.
// https://github.com/ngpcao-spec/helpeat-openfreemap-test/tree/0bb6cd81dd18b19741007c0153b1ef1af38191e3#positions-et-provenance
const positions = new Map([
  ['79141498-9ff5-4d2f-af60-c66446566346', [
    'Chung cư 09, Nguyễn Thiện Thuật, Nha Trang, Khánh Hòa 650000, Việt Nam',
    12.24029, 109.19355, 'd7a8c92f-fb34-438f-8c69-8ce098b2ebab', 'address',
  ]],
  ['87f91134-dc8f-4a08-9b4f-e1386cd55b30', [
    '89 Đ. Nhị Hà, Nha Trang, Khánh Hòa 650000, Việt Nam',
    12.2358148, 109.18131147, 'f8d9cab1-ba2a-41df-a9f0-cdcb2f69c124', 'poi',
  ]],
  ['4d984fb5-4b79-4cbe-a456-3a5d2726e3c4', [
    '36 Đ. Lê Đại Hành, Nha Trang, Khánh Hòa 650000, Việt Nam',
    12.24032634, 109.18804223, '04b4bef0-fedc-40f8-a7b9-07e2617e084c', 'poi',
  ]],
  ['36c9bf5a-5477-428e-9c1e-cef4a2073362', [
    '04 Đ. Núi Một, Nha Trang, Khánh Hòa 650000, Việt Nam',
    12.24669226, 109.18909771, '93a2b3cc-6585-4d2f-a1a2-0d77c6cce8f7', 'poi',
  ]],
  ['4840f3ad-320c-4ad5-9998-f901b88dcbd7', [
    '67 Đ. Trần Nguyên Hãn, Nha Trang, Khánh Hòa 650000, Việt Nam',
    12.24013323, 109.18884892, '72cfce0d-4c3a-45dc-9a30-708b033b66ab', 'poi',
  ]],
])

const addressKey = value => value.normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ')

export function verifiedDailyMapPosition(id, address) {
  const match = positions.get(id)
  if (!match || typeof address !== 'string') return null
  const [checkedAddress, lat, lng, sourceId, precision] = match
  return addressKey(checkedAddress) === addressKey(address) ? { lat, lng, sourceId, precision } : null
}

export function withDailyMapPositions(suggestions) {
  return suggestions.map(dish => {
    const [primary, ...alternates] = dish.restaurants
    const mapPosition = verifiedDailyMapPosition(primary?.id, primary?.address)
    return mapPosition ? { ...dish, restaurants: [{ ...primary, mapPosition }, ...alternates] } : dish
  })
}

export function dailyMapPlaces(suggestions) {
  const groups = new Map()
  for (const dish of suggestions) {
    const restaurant = dish.restaurants[0]
    if (!restaurant) continue
    let group = groups.get(restaurant.id)
    if (!group) {
      group = { restaurant, dishes: [] }
      groups.set(restaurant.id, group)
    }
    group.dishes.push(dish)
  }
  const places = [...groups.values()].filter(group => group.restaurant.mapPosition)
  return { places, missing: groups.size - places.length }
}
