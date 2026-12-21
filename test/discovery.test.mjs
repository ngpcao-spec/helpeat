import assert from 'node:assert/strict'
import test from 'node:test'
import { dishIllustrations, homeCatalog, inArea } from '../public/catalog.mjs'
import { discoveryCandidates, selectDiscoveries } from '../public/discovery.mjs'
import { dishFamilies, previousMealFamilies, uniqueDailyFamilies } from '../public/dish-families.mjs'

const date = '2026-12-21'
const coordinates = { lat: 12.24, lng: 109.19 }
const imageUrl = 'https://images.example.test/pho.webp'
const meal = 'breakfast'

function offer(id, name, fields = {}) {
  return { id, name, enabled: true, priceVnd: 40_000, ...fields }
}

function place(id, dishes, fields = {}) {
  return {
    id, name: id, venueType: 'street_food', zone: 'Nha Trang', latitude: coordinates.lat,
    longitude: coordinates.lng, homeScoreMax: 6, homeScore: 5, dishes, ...fields,
  }
}

function catalogue(places) {
  return homeCatalog({ source: 'HOME Reviews', version: 1, restaurants: places })
}

function candidates(places, fields = {}) {
  const restaurants = catalogue(places)
  return discoveryCandidates({ restaurants, area: inArea(restaurants, '', coordinates), coordinates, date, meal, ...fields })
}

function selection(list, fields = {}) {
  return selectDiscoveries({ candidates: list, date, meal, ...fields })
}

const ids = list => list.map(candidate => candidate.dish.id)

test('discovery reuses only eligible meal offers, restaurant scores, prices and distances', () => {
  const found = candidates([
    place('closest', [offer('bao', 'Bánh bao'), offer('tea', 'Trà sữa'), offer('night', 'Mì cay', { meals: ['dinner'] })]),
    place('rated', [offer('bao', 'Bánh bao', { priceVnd: 45_000 })], { longitude: 109.22, homeScore: 6 }),
    place('too-far', [offer('nem', 'Nem nướng')], { longitude: 109.32 }),
    place('without-position', [offer('com', 'Cơm chiên')], { latitude: null }),
    place('closed', [offer('bun', 'Bún bò')], { hours: [{ day: 1, status: 'parsed', intervals: [{ start: 430, end: 900 }] }] }),
    place('other-type', [offer('sandwich', 'Bánh mì')], { venueType: 'restaurant' }),
    place('unsupported-specialty', [], { nameSpecialty: { id: 'rice', name: 'Cơm gà', source: 'restaurant_name' } }),
    place('journal-unsupported', [offer('long', { vi: 'Bánh mì', fr: `Sandwich au ${'porc '.repeat(20)}grillé` })]),
    place('sides', [offer('fries', 'Khoai tây chiên (French fries)'), offer('generic', 'Tô bình thường'),
      offer('chicken-feet', 'CHÂN GÀ HẤP HÀNH (16 CHÂN)')]),
  ])
  assert.deepEqual(ids(found), ['bao'])
  const [recommended, alternate] = found[0].dish.restaurants
  assert.deepEqual([recommended.id, recommended.price, alternate.id, alternate.price], ['rated', 45_000, 'closest', 40_000])
  assert.ok(recommended.distanceKm > 3 && recommended.distanceKm < 4)
  assert.equal(alternate.distanceKm, 0)
  assert.deepEqual(candidates([place('empty', [])]), [])
})

test('discoveries use documented parent identities, secondary name matching and reviewed catalogue imagery', () => {
  const pho = offer('pho', 'Phở bò', { imageUrl, imageSource: 'ai_generated' })
  const tai = offer('tai', { vi: 'Phở tái', fr: 'Phở au bœuf saignant' }, { variantOf: 'Phở bò' })
  const nam = offer('nam', 'Phở nạm', { variantOf: 'Pho bo' })
  const taiNam = offer('tai-nam', 'Phở tái nạm', { variantOf: 'Phở tái' })
  const bun = offer('bun', 'Bún bò')
  const places = [place('parent-image', [pho], { longitude: 109.34 }), place('available', [tai, nam, taiNam, bun])]
  assert.equal(selection(candidates(places)).filter(candidate => candidate.mainDish === 'pho bo').length, 1)
  assert.deepEqual(ids(candidates(places, { suggestions: [{ id: 'tai' }] })), ['bun'])
  const [variant] = candidates(places, { dishId: 'tai' })
  assert.equal(variant.dish.id, 'tai')
  assert.equal(variant.mainDish, 'pho bo')
  assert.deepEqual(dishIllustrations(variant.dish), [{ url: imageUrl, caption: 'preparationIllustration' }])
  assert.deepEqual(ids(candidates(places, { consumed: [{ name: 'Phở au bœuf saignant', count: 2, recentMeals: [1, 2] }] })), ['bun'])
})

test('approved preparation links unify translation labels and corroborate parent names', () => {
  const breakfast = [place('fixture', [
    offer('pho-bo', 'Phở bò', { imageUrl }),
    offer('pho-special', 'Phở đặc biệt', { variantOf: 'Phở', imageReference: { id: 'pho-bo', imageUrl } }),
    offer('pho-tai', 'Phở tái', { variantOf: 'Phở' }),
    offer('banh-mi', 'Bánh mì chảo', { imageReference: { id: 'preparation' } }),
    offer('translated', 'BÁNH MÌ CHẢO\n(SIZZLING PAN\nWITH BEEF)', { imageReference: { id: 'preparation' } }),
    offer('fragment', '- Xương + Tái + Sủi cảo'),
  ])]
  const found = selection(candidates(breakfast))
  assert.deepEqual(found.map(item => item.mainDish).sort(), ['banh mi chao', 'pho bo'])
  assert.deepEqual(ids(candidates(breakfast, { suggestions: [{ id: 'pho-bo' }] })).sort(), ['banh-mi', 'translated'])
})

test('only confirmed repeated meals exclude a main dish, with never eaten ahead of occasional', () => {
  const places = [place('fixture', [offer('pho', 'Phở bò'), offer('tai', 'Phở tái', { variantOf: 'Phở bò' }),
    offer('com', 'Cơm tấm'), offer('xoi', 'Xôi gà'), offer('bao', 'Bánh bao')])]
  const consumed = [
    { dishId: 'pho', name: 'Phở bò', count: 1, recentCount: 1, recentMeals: [0] },
    { dishId: 'tai', name: 'Phở tái', count: 1, recentCount: 1, recentMeals: [0] },
    { dishId: 'com', name: 'Cơm tấm', count: 2, recentCount: 2, recentMeals: [2, 1] },
    { name: 'Xôi gà', count: 9, recentCount: 0, recentMeals: [] },
  ]
  const result = selection(candidates(places, { consumed }))
  assert.deepEqual(ids(result), ['bao', 'pho', 'xoi'])
  const updated = consumed.map(entry => entry.dishId === 'tai' ? { ...entry, recentMeals: [1] } : entry)
  assert.deepEqual(ids(selection(candidates(places, { consumed: updated }))), ['bao', 'xoi'])
})

test('sorting is deterministic and favors different known families and better-rated restaurants', () => {
  const groups = [
    place('best', [offer('pho', 'Phở bò'), offer('bun', 'Bún bò')], { homeScore: 6 }),
    place('sandwich', [offer('banh-mi', 'Bánh mì gà')], { homeScore: 5.5 }),
    place('rice', [offer('com', 'Cơm gà')], { homeScore: 5 }),
    place('rolls', [offer('nem', 'Nem nướng')], { homeScore: 4.5 }),
    place('soup', [offer('canh', 'Canh gà')], { homeScore: 4 }),
    place('far', [offer('pho-ga', 'Phở gà')], { longitude: 109.22, homeScore: 6 }),
  ]
  const results = selection(candidates(groups))
  assert.equal(results.length, 5)
  assert.deepEqual(results.map(candidate => candidate.family), ['noodles', 'sandwich', 'rice', 'rolls', 'soup'])
  assert.equal(results[0].dish.id, 'bun')
  assert.deepEqual(ids(selection(candidates([...groups].reverse()))), ids(results))
})

test('placements survive catalogue order and scope changes, keep their exact dish where available and belong to one meal', () => {
  const offers = [offer('pho', 'Phở bò'), offer('nam', 'Phở nạm', { variantOf: 'Phở bò' }),
    offer('bao', 'Bánh bao'), offer('com', 'Cơm tấm'), offer('bun', 'Bún bò'), offer('xoi', 'Xôi gà')]
  const placements = [
    { mainDish: 'pho bo', dishId: 'nam', meal, position: 2 },
    { mainDish: 'com tam', dishId: 'com', meal, position: 1 },
    { mainDish: 'banh bao', dishId: 'bao', meal: 'lunch', position: 3 },
  ]
  const history = [{ mainDish: 'bun bo', date, meal: 'dinner' }]
  const full = selection(candidates([place('fixture', offers)]), { placements, history })
  assert.deepEqual(ids(full), ['com', 'nam', 'xoi'])
  const reload = selection(candidates([place('fixture', [...offers].reverse())]), { placements, history })
  assert.deepEqual(ids(reload), ids(full))
  const moved = selection(candidates([place('moved', offers.filter(dish => dish.id !== 'nam'))]), { placements, history })
  assert.deepEqual(ids(moved), ['com', 'pho', 'xoi'])
  const tonight = selection(candidates([place('fixture', offers)]), { placements, history, blockers: ['xoi ga'] })
  assert.deepEqual(ids(tonight), ['com', 'nam'])
})

test('discovery avoids all seven subsequent dates when possible and falls back to oldest displays', () => {
  const list = candidates([place('fixture', [offer('pho', 'Phở bò'), offer('bao', 'Bánh bao'), offer('com', 'Cơm tấm'),
    offer('bun', 'Bún bò'), offer('xoi', 'Xôi gà'), offer('nem', 'Nem nướng'), offer('canh', 'Canh gà')])])
  const history = [
    { mainDish: 'pho bo', date: '2026-12-13' }, { mainDish: 'banh bao', date: '2026-12-14' },
    { mainDish: 'com tam', date: '2026-12-15' }, { mainDish: 'bun bo', date: '2026-12-16' },
  ]
  const result = selection(list, { history })
  assert.deepEqual(new Set(ids(result).slice(0, 4)), new Set(['pho', 'xoi', 'nem', 'canh']))
  assert.equal(result[4].dish.id, 'bao')
  assert.ok(!ids(result).includes('com'))
  assert.notDeepEqual(ids(selection(list, { history, cooldownDays: 1 })), ids(result))
  const tomorrow = selection(list, { history, date: '2026-12-22' })
  assert.ok(ids(tomorrow).includes('bao'))
})

test('a limited catalogue stays short for a person with many habits and many previously eaten dishes', () => {
  const habitual = Array.from({ length: 40 }, (_, index) => offer(`regular-${index}`, `Cơm món ${index}`))
  const occasional = Array.from({ length: 20 }, (_, index) => offer(`past-${index}`, `Bún món ${index}`))
  const places = [place('fixture', [...habitual, ...occasional, offer('xoi', 'Xôi gà')])]
  const consumed = [
    ...habitual.map(dish => ({ dishId: dish.id, count: 20, recentCount: 20 })),
    ...occasional.map(dish => ({ dishId: dish.id, count: 1, recentCount: 1 })),
  ]
  assert.equal(selection(candidates(places, { consumed }))[0].dish.id, 'xoi')
  const suggestions = occasional.slice(1).map(dish => ({ id: dish.id }))
  assert.deepEqual(ids(selection(candidates(places, { consumed, suggestions }))), ['xoi', 'past-0'])
})

test('culinary families resolve the audited names without equating different bún or bánh preparations', () => {
  const pairs = [
    ['Bún chả', 'Bún chả Hai Thơm'], ['Nem nướng', 'Nem nướng Nha Trang'],
    ['Bánh xèo tôm mực', 'Bánh xèo đặc biệt'], ['Bún cá', 'Bún cá sứa'],
    ['Bánh ướt thịt nướng', 'Bánh ướt'], ['Bánh canh hẹ', 'Bánh canh cua bột lọc'],
    ['Mì Quảng ếch', 'Mỳ Quảng hải sản'], ['Bún cá', 'Bún chả cá dầm'],
    ['Cơm gà', 'Cơm đùi tỏi'], ['Cơm rang dưa bò', 'Cơm chiên dưa bò'], ['Bánh mì xíu mại', 'BANK MI xíu mại trứng muối'],
  ]
  const keys = dishFamilies(catalogue([place('fixture', pairs.flat().map((name, i) => offer('dish-' + i, name)))]))
  for (const [name, alias] of pairs) assert.equal(keys.keyFor(null, name), keys.keyFor(null, alias))
  assert.equal(keys.keyFor('dish-1', 'BUN-CHA / INVALID LOCALIZED LABEL'), 'bun cha')
  for (const [a, b] of [['Bún bò', 'Bún cá'], ['Bún chả', 'Bún chả cá'], ['Bún bò Huế', 'Bún bò Nam Bộ'],
    ['Bún chả', 'Bún chả gạch cua'], ['Bún chả', 'Bún chả mực'], ['Bún chả gạch cua', 'Bún chả mực'],
    ['Bánh canh khô', 'Bánh canh cua'], ['Bánh mì ốp la', 'Bánh mì chảo'], ['Bánh căn', 'Bánh xèo'],
    ['Cơm gà xối mỡ', 'Cơm gà Hội An']]) {
    assert.notEqual(keys.keyFor(null, a), keys.keyFor(null, b))
  }
})

test('translations use unambiguous catalogue labels and documented parent links', () => {
  const keys = dishFamilies(catalogue([place('fixture', [
    offer('quang', { vi: 'Mì Quảng ếch', fr: 'Nouilles de Quảng à la grenouille' }),
    offer('quang-fr', { fr: 'Nouilles de Quảng à la grenouille' }),
    offer('banh', { vi: 'Bánh xèo', fr: 'Crêpe spéciale' }),
    offer('can', { vi: 'Bánh căn', fr: 'Crêpe spéciale' }),
    offer('roll-parent', 'Chả giò'), offer('roll-name', 'Nem rán tôm', { variantOf: 'Chả giò' }),
  ])]))
  assert.equal(keys.keyFor('quang-fr'), 'mi quang')
  assert.equal(keys.keyFor(null, 'Nouilles de Quảng à la grenouille'), 'mi quang')
  assert.equal(keys.keyFor('roll-name'), 'cha gio')
  assert.equal(keys.keyFor(null, 'Crêpe spéciale'), 'crepe speciale')
  assert.notEqual(keys.keyFor('banh'), keys.keyFor('can'))
})

test('a translated dish ID keeps the same stable family key when exclusions are read back', () => {
  const keys = dishFamilies(catalogue([
    place('one', [offer('beef-pho', 'Beef Pho'), offer('rice', 'Cơm gà')]),
    place('two', [offer('beef-pho', 'Phở bò'), offer('pho-rare', 'Phở bò tái', { variantOf: 'Phở' }),
      offer('pho-chicken', 'Phở gà', { variantOf: 'Phở' }), offer('pho-stew', 'Phở bò kho')]),
  ]))
  assert.equal(keys.keyFor('beef-pho'), 'pho bo')
  assert.equal(keys.keyFor('pho-rare'), 'pho bo')
  assert.equal(keys.keyFor(null, 'pho bo'), 'pho bo')
  assert.equal(keys.keyFor(null, 'pho'), 'pho bo')
  assert.equal(keys.keyFor(null, 'beef pho'), 'pho bo')
  assert.equal(keys.keyFor('pho-chicken'), 'pho ga')
  assert.equal(keys.keyFor('pho-stew'), 'pho bo kho')
})

test('ranked primary candidates have one culinary identity and avoid the previous confirmed meal when possible', () => {
  const offers = [offer('mi', 'Mì Quảng hải sản'), offer('mi-ech', 'Mì Quảng ếch'),
    offer('bun', 'Bún chả'), offer('bun-media', 'Bún chả Hai Thơm', { imageUrl }), offer('nem', 'Nem nướng')]
  const restaurants = catalogue([place('fixture', offers)])
  const keys = dishFamilies(restaurants)
  const prior = previousMealFamilies([
    { meal_date: date, meal_slot: 'breakfast', status: 'confirmed', helpeat_meal_items: [{ name: 'Bún chả' }] },
    { date, meal: 'lunch', status: 'planned', dishes: [{ name: 'Nem nướng' }] },
    { date, meal: 'lunch', status: 'confirmed', dishes: [{ dishId: 'mi-ech', name: 'Mì Quảng ếch' }] },
    { date, meal: 'dinner', status: 'confirmed', dishes: [{ name: 'Bún chả' }] },
  ], { date, meal: 'dinner' }, keys)
  assert.deepEqual([...prior], ['mi quang'])
  const ranked = candidates([place('fixture', offers)]).map(({ dish }) => dish)
  const scored = uniqueDailyFamilies(ranked, keys, { previousMealFamilies: prior })
  assert.deepEqual(scored.map(dish => dish.id), ['bun-media', 'nem'])
  assert.deepEqual(uniqueDailyFamilies(ranked, keys, { excludedFamilies: ['BÚN CHẢ HAI THƠM', 'nem nuong'],
    previousMealFamilies: prior }).map(dish => keys.keyFor(dish.id)), ['mi quang'])
  assert.deepEqual(uniqueDailyFamilies([ranked.find(dish => dish.id === 'nem'), ranked.find(dish => dish.id === 'bun')],
    keys, { preferComplete: false }).map(dish => dish.id), ['nem', 'bun'])
})

test('refresh separates old placements from current discoveries and applies canonical cooldown history', () => {
  const restaurants = catalogue([place('fixture', [offer('bun', 'Bún chả Hai Thơm'), offer('nem', 'Nem nướng Nha Trang'),
    offer('canh', 'Bánh canh cua bột lọc'), offer('xoi', 'Xôi gà'), offer('pho', 'Phở bò')])])
  const keys = dishFamilies(restaurants)
  const list = discoveryCandidates({ restaurants, area: restaurants, meal, date, coordinates,
    excludedFamilies: ['Bánh canh hẹ'] })
  const placements = [{ mainDish: 'bun cha hai thom', dishId: 'bun', meal, position: 1 },
    { mainDish: 'nem nuong nha trang', dishId: 'nem', meal: 'lunch', position: 2 }]
  const history = [{ mainDish: 'BÚN CHẢ', date: '2026-12-21', meal },
    { mainDish: 'xoi ga', date: '2026-12-14', meal: 'dinner' }]
  assert.equal(selection(list, { placements, history, identity: keys })[0].dish.id, 'bun')
  assert.deepEqual(ids(selection(list, { placements, history, identity: keys, ignoreOwnPlacements: true })), ['pho'])
})
