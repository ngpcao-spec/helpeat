import { dailyCandidates, homeCatalog, inArea, selectDailyRestaurant } from './catalog.mjs'
import { verifiedDailyMapPosition } from './daily-map-positions.mjs'
import { initialTimes, nextMeal, vietnamTime } from './time.mjs'

const zone = 'Nha Trang'
const revision = 'map-validation-v1'
const imageRoot = 'https://ngpcao-spec.github.io/helpeat-openfreemap-test/assets/'
const dish = (id, name, options) => ({ id, name, enabled: true, ...options })
const illustration = file => ({ imageUrl: imageRoot + file + '.webp', imageSource: 'ai_generated' })
const restaurant = (id, name, address, placeId, homeScore, homeReviewCount, dishes, specialty) => {
  const maps = new URL('https://www.google.com/maps/dir/')
  maps.search = new URLSearchParams({ api: '1', destination: name + ', ' + address, destination_place_id: placeId })
  const position = verifiedDailyMapPosition(id, address)
  return {
    id, name, zone, address, venueType: 'street_food', mapsUrl: maps.href, dishes, specialty,
    homeScore, homeScoreMax: 5, homeReviewCount, latitude: position?.lat, longitude: position?.lng,
  }
}

// Public menu entries and authorized prototype artwork. The result order is a fixture.
const catalogue = homeCatalog({ source: 'HOME Reviews', version: 1, restaurants: [
  restaurant('79141498-9ff5-4d2f-af60-c66446566346', 'NHÀ HÀNG CẢM ĐỘNG',
    'Chung cư 09, Nguyễn Thiện Thuật, Nha Trang, Khánh Hòa 650000, Việt Nam',
    'ChIJw6OoEABncDERE1m-rxJYPUc', 4.946666666666667, 150, [
      dish('3fff8f9b-5791-4cd5-b73c-a3326d7add8a', 'Mì Quảng Hải Sản', illustration('cam-dong')),
    ]),
  restaurant('87f91134-dc8f-4a08-9b4f-e1386cd55b30', 'Nem Nướng Hồng Vũ',
    '89 Đ. Nhị Hà, Nha Trang, Khánh Hòa 650000, Việt Nam',
    'ChIJVR8-DwBncDERiT4keb87x_I', 4.973333333333334, 150, [
      dish('1b2ff628-c57e-4e6a-9e41-af8afee0f998', 'Nem nướng', illustration('hong-vu')),
    ]),
  restaurant('4d984fb5-4b79-4cbe-a456-3a5d2726e3c4', 'Bánh xèo cô Xuyên',
    '36 Đ. Lê Đại Hành, Nha Trang, Khánh Hòa 650000, Việt Nam',
    'ChIJS2wIfdtncDERcwQvRU_og3c', 4.626666666666667, 150, [
      dish('7e4ab859-460d-4549-8e0d-b196afe62cf1', 'Bánh xèo tôm mực', illustration('co-xuyen')),
    ]),
  restaurant('36c9bf5a-5477-428e-9c1e-cef4a2073362', 'Cơm Gà Xối Mắm B-Food',
    '04 Đ. Núi Một, Nha Trang, Khánh Hòa 650000, Việt Nam',
    'ChIJI54-oLNncDERcUhrMWgYV7g', 4.986666666666666, 150, [
      dish('0310ef83-c208-487c-9e6a-0c5214f72f68', 'Cơm Gà Xối Mắm', illustration('b-food')),
      dish('5df5e5f7-20aa-48b9-8f0a-8a771dfe610a', 'Cơm gà cánh gà'),
      dish('d2a70bef-c931-4ac5-8a28-9e381a575b5a', 'Cơm gà chiên Phồng Chất'),
      dish('a0d17883-160a-4216-9644-d62afc7df411', 'Cơm gà đùi gà'),
      dish('5d1b42fa-8f18-489c-9a32-883ef5c1de3f', 'Cơm gà xé'),
    ], 'Cơm Gà Xối Mắm'),
  restaurant('4840f3ad-320c-4ad5-9998-f901b88dcbd7', 'Cơm Gà Phố Hội',
    '67 Đ. Trần Nguyên Hãn, Nha Trang, Khánh Hòa 650000, Việt Nam',
    'ChIJ14k_dwBncDERygEN__aByv0', 4.922077922077922, 77, [
      dish('129f24ac-b016-41fd-89d6-f23be658bdc6', 'Cơm gà xé / trứng non', {
        imageReference: { id: 'com-ga-xe', imageUrl: imageRoot + 'pho-hoi.webp' },
      }),
      dish('f37369c0-9a36-4c17-bfde-f70665e3e176', 'Cơm gà', { priceVnd: 40000 }),
      dish('5738ed6b-497f-4fa1-89b0-17d7572cd71d', 'Cơm trứng non'),
    ]),
  restaurant('a69b0172-8575-472d-b8f9-241ee9aff872', 'Quán Bánh Canh - Bún Cá Hai Cá',
    '156 Nguyễn Thị Minh Khai, Nha Trang, Khánh Hòa 650000, Việt Nam',
    'ChIJa4Tra31ncDERS82XykcR0mk', 4.546666666666667, 150, [
      dish('f94ccc8a-7046-4482-a51b-304c7e239280', 'Bún thập cẩm / Bánh canh thập cẩm', { priceVnd: 65000 }),
    ]),
] })
const order = [
  ...catalogue.slice(0, 5).map(place => place.dishes[0].id),
  ...catalogue[3].dishes.slice(1).map(item => item.id),
  ...catalogue.slice(4).flatMap(place => place.dishes.filter(item => item.id !== catalogue[4].dishes[0].id).map(item => item.id)),
]

export function createMapValidationApi(locale) {
  const noPositions = new URLSearchParams(location.search).get('positions') === 'none'
  const metadata = { catalog: 'ready', zones: [zone] }
  let preferences = { locale, zone, times: initialTimes }

  async function api(path, method, body = {}) {
    if (path === 'startup-session' || path === 'session') return {
      account: { id: 'helpeat-map-validation', preferences }, preview: true, ...metadata,
      today: vietnamTime().date, upcoming: nextMeal(),
    }
    if (path === 'preferences' && method === 'PUT') return preferences = body
    if (path === 'catalog-status') return metadata
    if (path === 'catalog-revision') return revision
    if (path === 'journal' || path.startsWith('journal?')) return { entries: [] }
    if (path === 'habits') return { dishes: [], families: [], byMeal: {}, recent: [] }
    if (path === 'recommendation-views') return { ok: true }
    if (path !== 'today') throw new Error('unexpected')

    const area = inArea(catalogue, body.zone, body.coordinates)
    const candidates = dailyCandidates(area, body.meal, [], body.coordinates, [], Infinity)
    if (noPositions) {
      for (const candidate of candidates) for (const place of candidate.restaurants) delete place.mapPosition
    }
    const result = { status: 'ready', revision, entry: null, hasArea: Boolean(body.zone || body.coordinates), hasCatalog: true }
    if (body.detailId) {
      const match = candidates.find(item => item.id === body.detailId)
      return { ...result, suggestions: match ? [selectDailyRestaurant(match, body.restaurantId) ?? match] : [] }
    }
    const byId = new Map(candidates.map(item => [item.id, item]))
    const eligible = order.filter(id => byId.has(id) && !body.exclude?.includes(id))
    const exhausted = Boolean(body.refresh && !eligible.length && candidates.length)
    const ids = exhausted ? body.previousIds : eligible.slice(0, 10)
    return { ...result, exhausted, suggestions: ids.map(id => byId.get(id)).filter(Boolean) }
  }

  return { api, watch() {} }
}
