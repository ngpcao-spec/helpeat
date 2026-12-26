import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { dailyCandidates, homeCatalog, inArea } from '../public/catalog.mjs'
import { createRealApi } from '../public/supabase.mjs'
import { recommendationContext } from '../supabase/functions/helpeat-daily/recommendation.mjs'
import { translations } from '../public/copy.mjs'

const read = path => readFile(new URL(path, import.meta.url), 'utf8')
const owner = 'aaaaaaaa-0000-4000-8000-000000000001'
const googleA = 'aaaaaaaa-0000-4000-8000-000000000002'
const googleB = 'aaaaaaaa-0000-4000-8000-000000000003'
const phoDish = 'bbbbbbbb-0000-4000-8000-000000000001'
const bunDish = 'bbbbbbbb-0000-4000-8000-000000000002'
const disabledDish = 'bbbbbbbb-0000-4000-8000-000000000003'
const places = Array.from({ length: 5 }, (_, i) => 'cccccccc-0000-4000-8000-00000000000' + (i + 1))
const runs = Array.from({ length: 5 }, (_, i) => 'dddddddd-0000-4000-8000-00000000000' + (i + 1))
const queuedRun = 'dddddddd-0000-4000-8000-000000000009'
const googleClaims = sub => ({ sub, app_metadata: { provider: 'google' }, amr: [{ method: 'oauth' }] })
let db
const query = (statement, params) => db.query(statement, params)
const readCatalog = async () => (await query('select public.helpeat_catalog() value')).rows[0].value

async function asRole(role, claims, fn) {
  await db.exec('set role ' + role)
  try {
    await query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify(claims)])
    return await fn()
  } finally { await db.exec('reset role') }
}

before(async () => {
  db = new PGlite()
  await db.exec(await read('./fixtures/home-reviews-provisioning.sql'))
  await db.exec(`create function auth.jwt() returns jsonb language sql stable
    as $$ select current_setting('request.jwt.claims', true)::jsonb $$;`)
  await db.exec(await read('./fixtures/catalog-sources.sql'))
  await db.exec(await read('../supabase/migrations/20261124082946_helpeat_journal_and_habits.sql'))
  await db.exec(await read('../supabase/migrations/20261125014237_helpeat_home_catalog.sql'))
  await db.exec(await read('../supabase/migrations/20261125051559_helpeat_street_food_catalog.sql'))
  await db.exec(await read('../supabase/migrations/20261127005140_helpeat_live_home_catalog.sql'))
  await db.exec(`create table private.dish_images(
    dish_id uuid primary key,image_url text,image_source text,image_storage_path text);
    alter table private.dish_images enable row level security;`)
  await db.exec(await read('../supabase/migrations/20261127132027_helpeat_main_dish_images.sql'))
  await db.exec(await read('../supabase/migrations/20261128080836_helpeat_resolve_zone_from_saved_address.sql'))
  await db.exec(await read('../supabase/migrations/20261128082830_helpeat_name_specialty_candidates.sql'))
  await db.exec('create table auth.identities (user_id uuid references auth.users(id), provider text)')
  await db.exec(await read('../supabase/migrations/20261127020246_helpeat_daily_ai.sql'))
  await db.exec(await read('../supabase/migrations/20261129005603_helpeat_public_release.sql'))
  await db.exec(await read('../supabase/migrations/20261130004606_helpeat_recommendation_statistics.sql'))
  await db.exec(await read('../supabase/migrations/20261201003139_helpeat_outing_google_ratings.sql'))
  await db.exec(await read('../supabase/migrations/20261203100923_helpeat_visual_journal.sql'))
  await db.exec(`create function public.restaurant_light_v12_test_source(p_organization uuid,p_language text)
    returns jsonb language sql stable as $$
      select jsonb_build_object('restaurants',coalesce(jsonb_agg(jsonb_build_object(
        'id',e.id,'score',5.9,'reportSheets',jsonb_build_array(jsonb_build_object('score',5.9)))
        order by e.id),'[]'::jsonb)) from public.establishments e where e.active
    $$;`)
  await db.exec(await read('../supabase/migrations/20261207153805_helpeat_retained_review_ratings.sql'))
  await db.exec(await read('../supabase/migrations/20261221084128_helpeat_meal_discovery.sql'))
  await db.exec(await read('../supabase/migrations/20261221094943_helpeat_daily_refresh.sql'))
  await db.exec(await read('../supabase/migrations/20261226065747_helpeat_apple_journal.sql'))
  await query('insert into auth.users (id) values ($1),($2),($3)', [owner, googleA, googleB])
  const [{ id: org }] = (await query('select id from public.organizations where created_by=$1', [owner])).rows
  await query("insert into private.dish_names values ($1,'Phở'),($2,'Bún'),($3,'Cơm')", [phoDish, bunDish, disabledDish])
  await query("insert into private.menu_dish_ai_runs values ($1,'Fixture0','queued','{}')", [queuedRun])
  for (const [i, id] of places.entries()) {
    const scope = i === 1 ? 'shared:fixture' : 'establishment:' + id
    const placeId = i === 1 ? 'SharedFixture' : 'Fixture' + i
    const dish = i === 1 ? bunDish : phoDish
    await query(`insert into public.establishments (id,organization_id,name,google_id,place_id,google_maps_url,photo_url)
      values ($1,$2,'Nom enregistré',$3,$4,'https://www.google.com/maps/search/?api=1','https://lh3.googleusercontent.com/photo')`,
    [id, org, 'cid' + i, placeId])
    await query('insert into private.google_place_profiles values ($1,$2,$3)', [id, org, {
      identity: { name: 'Adresse de test '+i, cid: 'cid'+i, place_id: placeId, city: i === 1 ? 'Hà Nội' : 'Đà Nẵng',
        address: '12 Rue de test', coordinates: { latitude: 16.023, longitude: 108.23 } },
      hours: { weekly: i === 1 ? null : [{ day: 1, status: 'parsed', intervals: [{ start: 480, end: 1260, secret: 'NEVER-EXPORT' }] }] },
      contacts: { privatePhone: 'NEVER-EXPORT' },
    }])
    await query("insert into private.menu_dish_ai_runs values ($1,$2,'succeeded',$3)", [runs[i], i === 4 ? 'oldPlace' : placeId,
      { restaurant_type: { value: i === 2 ? 'family_dining' : 'street_food' }, private: 'NEVER-EXPORT' }])
    await query('insert into private.menu_dish_ai_targets values ($1,$2,$3,$4,$5)',
      [scope, id, i === 0 ? queuedRun : runs[i], i === 3 ? null : runs[i], 'saved-menu'])
    await query('insert into private.restaurant_dish_profiles values ($1,$2)', [scope, dish])
    await query('insert into private.restaurant_dishes (scope,dish_id,status,enabled) values ($1,$2,$3,true)',
      [scope, dish, i === 1 ? 'confirmed' : 'proposed'])
  }
  const scope = 'establishment:' + places[0]
  await query("insert into private.restaurant_dishes (scope,dish_id,status,enabled) values ($1,$2,'confirmed',false)", [scope, disabledDish])
  for (const [run, currency, price] of [['saved-menu', 'VND', 50000], ['saved-menu', 'VND', 55000],
    ['saved-menu', null, 40], ['queued-menu', 'VND', 1000]]) {
    await query("insert into private.dish_menu_evidence values ($1,$2,$3,'associated',$4)",
      [scope, run, phoDish, { price, currency, raw: 'NEVER-EXPORT' }])
  }
  await query(`insert into public.restaurant_recommendation_sheets
    values ($1,$2,5.421,'{"scale":[0,6],"private":"NEVER-EXPORT"}','2026-02-01','vi',false),
    ($3,$2,6,'{"scale":[0,6]}','2026-02-01','vi',true)`, [places[0], org, places[1]])
})

test('the visual journal returns historical dishes and their own saved attribution, and isolates the photo quota', async () => {
  await db.exec('begin')
  try {
    const save = (user, dishes) => asRole('authenticated', googleClaims(user), async () => (await query(
      "select public.helpeat_save_meal(current_date - 2,'dinner','confirmed',$1) id", [dishes])).rows[0].id)
    const get = () => query('select * from public.helpeat_journal_entries(current_date - 3,current_date - 1)')
    const meal = await save(googleA, ['Phở', 'Ancien plat sans adresse'])
    await save(googleB, ['Bún'])
    await query(`insert into private.helpeat_recommendation_views
      (user_id,target_date,slot,venue_id,venue_name,zone,dish_id,dish_key,dish_name,source,selected_at,meal_id)
      values ($1,current_date-2,'dinner',$2,'Fixture','Zone',$3,private.dish_key('Phở'),'Phở','menu',now(),$4)`,
    [googleA, places[0], phoDish, meal])
    const a = (await asRole('authenticated', googleClaims(googleA), get)).rows
    assert.deepEqual(a[0].helpeat_meal_items, [
      { position: 1, name: 'Phở', dish_id: phoDish, venue_id: places[0] },
      { position: 2, name: 'Ancien plat sans adresse' },
    ])
    const b = (await asRole('authenticated', googleClaims(googleB), get)).rows
    assert.deepEqual(b[0].helpeat_meal_items, [{ position: 1, name: 'Bún' }])
    await asRole('service_role', {}, async () => {
      for (let i = 0; i < 7; i++) {
        assert.equal((await query('select public.helpeat_reserve_journal_photo($1) allowed', [googleA])).rows[0].allowed, i < 6)
      }
      assert.equal((await query('select public.helpeat_reserve_journal_photo($1) allowed', [googleB])).rows[0].allowed, true)
    })
  } finally {
    await db.exec('rollback')
  }
  await asRole('authenticated', googleClaims(googleA), () => assert.rejects(
    () => query('select public.helpeat_reserve_journal_photo($1)', [googleA]), /permission denied/))
})

test('publishes the retained review average only, through both Helpeat catalogues', async () => {
  const outing = async () => (await query("select public.restaurant_light_v12_helpeat_source('vi') value")).rows[0].value
  const oldGoogle = () => query('select public.helpeat_outing_google_ratings($1::uuid[])', [places])
  await db.exec('begin')
  try {
    await query('update public.establishments set rating=4.1,total_reviews=12 where id=any($1::uuid[])', [places.slice(0, 2)])
    await query(`insert into public.reviews (establishment_id,organization_id,rating)
      select e.id,e.organization_id,r.rating from public.establishments e cross join (values (5),(4),(5)) r(rating)
      where e.id=$1`, [places[0]])
    const fields = ({ homeScore, homeScoreMax, homeReviewCount }) => [homeScore,homeScoreMax,homeReviewCount]
    for (const user of [googleA, googleB]) {
      await asRole('authenticated', googleClaims(user), async () => {
        const catalogue = await readCatalog()
        assert.deepEqual(catalogue.restaurants.map(fields), [[14 / 3,5,3],[null,5,0]])
        const daily = dailyCandidates(homeCatalog(catalogue), 'lunch', [])
        assert.equal(daily.find(dish => dish.id === phoDish).restaurants[0].reviewCount, 3)
      })
    }
    const placesInOuting = (await asRole('service_role', {}, outing)).restaurants
    assert.deepEqual(fields(placesInOuting[0]), [14 / 3,5,3])
    assert.deepEqual(fields(placesInOuting[1]), [null,5,0])
    assert.equal(placesInOuting[0].reportSheets[0].score, 5.9)
    await query('update public.reviews set rating=5 where establishment_id=$1', [places[0]])
    await asRole('authenticated', googleClaims(googleA), async () => {
      assert.deepEqual(fields((await readCatalog()).restaurants[0]), [5,5,3])
    })
  } finally {
    await db.exec('rollback')
  }
  await asRole('anon', {}, () => assert.rejects(outing, /permission denied/))
  await asRole('authenticated', googleClaims(googleA), async () => {
    await assert.rejects(outing, /permission denied/)
    await assert.rejects(oldGoogle, /permission denied/)
    assert.deepEqual((await query('select * from public.reviews')).rows, [])
  })
})

test('only an explicitly allowlisted platform administrator can read aggregate activity', async () => {
  const stats = () => query('select public.home_reviews_dish_statistics(current_date,current_date)')
  await asRole('anon', {}, () => assert.rejects(stats, /permission denied/))
  await asRole('authenticated', googleClaims(googleA), async () => {
    await assert.rejects(stats, /ADMIN_REQUIRED/)
    await assert.rejects(() => query('select * from private.helpeat_recommendation_views'), /permission denied/)
  })
  // This user owns their HOME organization. That is insufficient.
  await asRole('authenticated', { sub: owner }, () => assert.rejects(stats, /ADMIN_REQUIRED/))
  await query('insert into private.home_reviews_platform_admins values ($1)', [owner])
  try {
    await asRole('authenticated', { sub: owner }, async () => {
      const report = (await stats()).rows[0].home_reviews_dish_statistics
      assert.equal(report.since, null)
      assert.equal(report.periodObserved, false)
      assert.deepEqual(report.rows, [])
      assert.ok(report.venues.some(venue => venue.id === places[0]))
      await assert.rejects(() => query('select * from private.helpeat_recommendation_views'), /permission denied/)
    })
  } finally {
    await query('delete from private.home_reviews_platform_admins where user_id=$1', [owner])
  }
})

test('counts real catalogue pairs once, preserves selection through confirmation, and clears erased data', async () => {
  await db.exec('begin')
  try {
    const { date, previous } = (await query(`select
      ((statement_timestamp() at time zone 'Asia/Ho_Chi_Minh')::date)::text as date,
      (((statement_timestamp() at time zone 'Asia/Ho_Chi_Minh')::date) - 1)::text as previous`)).rows[0]
    await query('insert into private.home_reviews_platform_admins values ($1)', [owner])
    const suggestion = { date, slot: 'lunch', dish: phoDish, venue: places[0] }
    const view = (pairs, day = date) => query('select public.helpeat_record_recommendation_views($1,$2,$3)', [day, 'lunch', JSON.stringify(pairs)])
    const save = (status, dishes, origin = null) => query('select public.helpeat_save_recommended_meal($1,$2,$3,$4,$5)',
      [date, 'lunch', status, dishes, origin])
    const report = (extra = {}) => asRole('authenticated', { sub: owner }, async () => (await query(
      'select public.home_reviews_dish_statistics($1,$2,$3,$4,$5,$6,$7) v',
      [date, date, extra.zone ?? null, null, extra.source ?? null, extra.dish ?? null, extra.never ?? false]
    )).rows[0].v)

    await asRole('authenticated', googleClaims(googleA), async () => {
      await view([{ ...suggestion, source: 'manual', zone: 'fake' }])
      await view([suggestion])
      await view([{ ...suggestion, dish: disabledDish }, { ...suggestion, venue: places[2] }])
      await view([suggestion], previous)
      await save('planned', ['Phở'], suggestion)
    })
    const planned = await report()
    assert.deepEqual([planned.offered, planned.selected, planned.confirmed], [1, 1, 0])
    assert.deepEqual(planned.rows.map(row => [row.name, row.offered]), [['Phở', 1]])
    assert.deepEqual((await report({ never: true })).rows.map(row => row.name), ['Bún'])
    assert.equal((await report({ zone: 'fake' })).offered, 0)
    assert.equal((await report({ source: 'menu', dish: 'pho' })).rows[0].venue_id, places[0])
    assert.doesNotMatch(JSON.stringify(planned), new RegExp(googleA))

    await asRole('authenticated', googleClaims(googleB), async () => {
      // A confirmed journal entry without that account's own view has no attribution.
      await save('confirmed', ['Phở'])
      await view([suggestion])
    })
    assert.deepEqual([(await report()).offered, (await report()).confirmed], [2, 0])
    await asRole('authenticated', googleClaims(googleB), async () => {
      const rapid = { ...suggestion, date: date, slot: 'dinner' }
      // The journal save reaches the database before the visible-card POST.
      await query('select public.helpeat_save_recommended_meal($1,$2,$3,$4,$5)', [date, 'dinner', 'planned', ['Phở'], rapid])
      await query('select public.helpeat_record_recommendation_views($1,$2,$3)', [date, 'dinner', JSON.stringify([rapid])])
    })
    assert.deepEqual([(await report()).offered, (await report()).selected, (await report()).confirmed], [3, 2, 0])
    await asRole('authenticated', googleClaims(googleB), () => query(
      "select public.helpeat_save_recommended_meal($1,'dinner','confirmed',array['Phở'])", [date]))
    assert.equal((await report()).confirmed, 1)
    await asRole('authenticated', googleClaims(googleB), () => query(
      "delete from public.helpeat_meals where meal_date=$1 and meal_slot='dinner'", [date]))
    assert.deepEqual([(await report()).selected, (await report()).confirmed], [2, 0])
    await asRole('authenticated', googleClaims(googleA), () => save('confirmed', ['Pho']))
    assert.equal((await report()).confirmed, 1)
    await asRole('authenticated', googleClaims(googleA), () => save('confirmed', ['Bún']))
    assert.equal((await report()).confirmed, 0)
    await asRole('authenticated', googleClaims(googleA), async () => {
      await query('select public.helpeat_erase_data()')
      await view([suggestion])
    })
    const erased = await report()
    assert.deepEqual([erased.offered, erased.selected, erased.confirmed], [2, 1, 0])
  } finally {
    await db.exec('rollback')
  }
})

after(async () => db?.close())

test('published HOME classifications supply active dishes and optional facts to both accounts', async () => {
  const first = await asRole('authenticated', googleClaims(googleA), readCatalog)
  const second = await asRole('authenticated', googleClaims(googleB), readCatalog)
  assert.deepEqual(first, second)
  const expected = [[places[0], [phoDish]], [places[1], [bunDish]]]
  assert.deepEqual(first.restaurants.map(place => [place.id, place.dishes.map(dish => dish.id)]), expected)
  const catalog = homeCatalog(first)
  assert.deepEqual(catalog.map(place => [place.id, place.dishes.map(dish => dish.id)]), expected)
  assert.deepEqual(catalog.map(place => [place.score, place.scoreMax]), [[null, 5], [null, 5]])
  assert.deepEqual(catalog.map(place => [place.venueType, place.specialty.vi, place.zone]),
    [['street_food', 'Phở', 'Đà Nẵng'], ['street_food', 'Bún', 'Hà Nội']])
  assert.deepEqual(catalog[0].hours, [{ day: 1, status: 'parsed', intervals: [{ start: 480, end: 1260 }] }])
  assert.equal(catalog[0].photo, 'https://lh3.googleusercontent.com/photo')
  assert.deepEqual(catalog.map(place => [place.dishes[0].price, place.dishes[0].maxPrice]), [[50000, 55000], [null, null]])
  assert.deepEqual(catalog[1].hours, [])
  assert.equal(catalog[1].capacity, null)
  assert.doesNotMatch(JSON.stringify(first), /organization_id|NEVER-EXPORT|calculation|verifiedAt|validUntil/)
  assert.equal((await query('select count(*)::int as n from private.helpeat_restaurant_publications')).rows[0].n, 0)
})

test('uses the verified zone for a saved address when the venue has no place profile', async () => {
  await db.exec('begin')
  try {
    await query("update private.google_place_profiles set profile=$2 where establishment_id=$1", [places[0], {
      identity: { cid: 'cid0', place_id: 'Fixture0', city: 'Khánh Hòa',
        address: '32 Cửu Long, Nha Trang, Khánh Hòa 650000, Việt Nam' },
    }])
    await query("delete from private.google_place_profiles where establishment_id=$1", [places[1]])
    const setAddress = address => query('update public.establishments set address=$2 where id=$1',
      [places[1], address])
    const catalogue = async () => homeCatalog(await asRole('authenticated', googleClaims(googleA), readCatalog))
    await setAddress('42 Huỳnh Thúc Kháng, Nha Trang, Khanh Hoa 650000, Việt Nam')
    const restaurants = await catalogue()
    assert.deepEqual(restaurants.map(place => [place.id, place.zone]),
      [[places[0], 'Khánh Hòa'], [places[1], 'Khánh Hòa']])
    assert.deepEqual(new Set(dailyCandidates(inArea(restaurants, 'Khanh Hoa'), 'lunch', []).map(dish => dish.id)),
      new Set([phoDish, bunDish]))
    assert.deepEqual(inArea(restaurants, 'An Giang'), [])
    assert.equal(restaurants[1].lat, null)
    assert.equal(restaurants[1].lng, null)

    await setAddress('42 Huỳnh Thúc Kháng, Nha Trang, Khánh Hòa 650000, France')
    assert.equal((await catalogue())[1].zone, '')
    await setAddress('42 Huỳnh Thúc Kháng, Nha Trang, Province sans profil, Việt Nam')
    assert.equal((await catalogue())[1].zone, '')
  } finally { await db.exec('rollback') }
})

test('publishes one image URL for the same dish across menus, with null for missing images', async () => {
  await db.exec('begin')
  try {
    await query("insert into private.restaurant_dishes (scope,dish_id,status,enabled) values ('shared:fixture',$1,'proposed',true)", [phoDish])
    const url = 'https://fixture.supabase.co/storage/v1/object/public/dish-images/current.webp'
    await query("insert into private.dish_images values ($1,$2,'ai_generated','NEVER-EXPORT')", [phoDish, url])
    const value = await asRole('authenticated', googleClaims(googleA), readCatalog)
    const rows = value.restaurants.flatMap(place => place.dishes)
    assert.deepEqual(rows.filter(dish => dish.id === phoDish).map(dish => [dish.imageUrl, dish.imageSource]),
      [[url, 'ai_generated'], [url, 'ai_generated']])
    assert.deepEqual(rows.filter(dish => dish.id === bunDish).map(dish => [dish.imageUrl, dish.imageSource]),
      [[null, null]])
    assert.doesNotMatch(JSON.stringify(value), /NEVER-EXPORT|image_storage_path/)
  } finally { await db.exec('rollback') }
})

test('the next read follows source changes and active dishes while a queued run is pending', async () => {
  await query("update private.menu_dish_ai_runs set result = '{\"restaurant_type\":{\"value\":\"family_dining\"}}' where id=$1", [runs[0]])
  assert.deepEqual((await asRole('authenticated', googleClaims(googleA), readCatalog)).restaurants.map(row => row.id), [places[1]])
  await query("update private.menu_dish_ai_runs set result = '{\"restaurant_type\":{\"value\":\"street_food\"}}' where id=$1", [runs[0]])
  await query("update private.restaurant_dishes set enabled=false where scope='shared:fixture'")
  assert.deepEqual((await asRole('authenticated', googleClaims(googleB), readCatalog)).restaurants.map(row => row.id), [places[0]])
  await query("update public.establishments set active=false where id=$1", [places[0]])
  assert.deepEqual((await asRole('authenticated', googleClaims(googleA), readCatalog)).restaurants, [])
})

test('catalog access needs a verified Google claim and readers cannot read or edit HOME data', async () => {
  await asRole('anon', {}, () => assert.rejects(readCatalog(), { code: '42501' }))
  await asRole('authenticated', { sub: googleA, user_metadata: { provider: 'google' }, amr: [{ method: 'oauth' }] },
    () => assert.rejects(readCatalog(), { code: '42501' }))
  await asRole('authenticated', googleClaims(googleA), async () => {
    for (const table of ['private.menu_dish_ai_runs', 'private.menu_dish_ai_targets', 'private.restaurant_dishes',
      'private.dish_menu_evidence', 'private.google_place_profiles', 'public.restaurant_recommendation_sheets']) {
      await assert.rejects(query('select * from ' + table), { code: '42501' })
    }
    await assert.rejects(query('update private.restaurant_dishes set enabled=true'), { code: '42501' })
    assert.deepEqual((await query('select * from public.establishments')).rows, [])
  })
})

test('HOME name proposals can enter daily suggestions with unverified availability', async () => {
  await db.exec('begin')
  try {
    const scope = 'establishment:' + places[0]
    await query("update public.establishments set name='Bánh Xèo An',active=true where id=$1", [places[0]])
    await query(`update private.menu_dish_ai_targets set source_run=null,published_source_run=null,
      run_id=$2,published_id=$2 where scope=$1`, [scope, runs[0]])
    await query("update private.restaurant_dish_profiles set specialty_id=null where scope=$1", [scope])
    await query("update private.restaurant_dishes set enabled=false where scope=$1", [scope])
    await query("update private.menu_dish_ai_runs set result=$2 where id=$1", [runs[0], {
      restaurant_type: {value: 'street_food'},
      nameSpecialtyProposal: {name: 'Bánh Xèo', nameEvidence: 'Bánh Xèo', menuContext: 'absent'},
    }])
    const payload = await asRole('authenticated', googleClaims(googleA), readCatalog)
    const place = payload.restaurants.find(item => item.id === places[0])
    assert.deepEqual(place.dishes, [])
    assert.equal(place.specialty, null)
    assert.match(place.nameSpecialty.id, /^name-[a-f0-9]{64}$/)
    assert.deepEqual([place.nameSpecialty.name, place.nameSpecialty.source], ['Bánh Xèo','restaurant_name'])
    const date = '2026-11-30'
    const input = { catalog: payload, target: { date, meal: 'lunch' }, today: date, zone: 'Da Nang', meals: [], locale: 'fr' }
    const candidate = recommendationContext(input).candidates.find(row => row.dish_id === place.nameSpecialty.id)
    const address = candidate.restaurants[0]
    assert.deepEqual([address.specialty_source, address.price_vnd, address.max_price_vnd], ['restaurant_name', null, null])
    assert.equal(translations.fr.namedSpecialtyAvailability, 'Spécialité indiquée par le nom du restaurant — disponibilité non vérifiée')
    assert.match(translations.vi.namedSpecialtyAvailability, /chưa xác minh/)
    const entry = { meal_date: date, meal_slot: 'lunch', status: 'planned', helpeat_meal_items: [] }
    const builder = { eq: () => builder, select: () => builder, maybeSingle: async () => ({data: entry}) }
    const rpc = async name => ({data: name === 'helpeat_catalog' ? await asRole('authenticated', googleClaims(googleA), readCatalog) : null})
    const { api } = createRealApi({}, 'https://example.test/helpeat/', { rpc, from: () => builder })
    const daily = await api('today','POST',{ date: entry.meal_date, meal: 'lunch', zone: 'Da Nang' })
    const suggested = daily.suggestions.find(row => row.id === place.nameSpecialty.id).restaurants[0]
    assert.deepEqual([suggested.dishSource, suggested.price, suggested.maxPrice], ['restaurant_name', null, null])
    const outing = await api('outing','POST',{ zone: 'Da Nang', party: 2, budget: 120000 })
    assert.deepEqual(outing.suggestions[0].menu, [])
    await query("update private.restaurant_dishes set enabled=true,origin='manual' where scope=$1 and dish_id=$2", [scope,phoDish])
    await query("update private.restaurant_dish_profiles set specialty_id=$2,specialty_origin='manual' where scope=$1", [scope,phoDish])
    const updated = (await asRole('authenticated', googleClaims(googleA), readCatalog)).restaurants.find(item => item.id === places[0])
    assert.deepEqual([updated.specialty,updated.specialtySource,updated.nameSpecialty], ['Phở','manual',null])
    assert.deepEqual(updated.dishes.map(dish => dish.source), ['manual'])
  } finally { await db.exec('rollback') }
})

test('the real frontend API filters by meal and zone, ranks confirmed habits and refreshes withdrawn places', async () => {
  const offer = (id, name, meal = 'lunch') => ({ id, name, enabled: true,
    family: 'noodles', meals: meal ? [meal] : [] })
  const pho = offer('pho', 'Phở')
  const restaurants = [
    { id: 'a', name: 'A', zone: 'Đà Nẵng', venueType: 'street_food', latitude: 16.023, longitude: 108.23, homeScore: 90,
      maxGroupSize: 4, budgetPerPersonVnd: 60000, recurringIssues: ['Chờ lâu', 'Đông đúc'],
      mapsUrl: 'https://www.google.com/maps/search/?api=1&query=A&query_place_id=ChIJTestA',
      dishes: [pho, offer('rice','Cơm'), offer('roll','Cuốn'), offer('soup','Canh')] },
    { id: 'b', name: 'B', zone: 'Đà Nẵng', venueType: 'street_food', latitude: 16.024, longitude: 108.23, homeScore: 85,
      mapsUrl: 'https://maps.app.goo.gl/example',
      maxGroupSize: 4, budgetPerPersonVnd: 60000, dishes: [pho] },
    { id: 'c', name: 'C', zone: 'Hà Nội', venueType: 'street_food', dishes: [offer('chao','Cháo','breakfast')] },
    { id: 'd', name: 'D', zone: 'Đà Nẵng', address: '12 Nguyễn Văn Linh, Đà Nẵng', venueType: 'street_food',
      dishes: [offer('can','Bánh căn',null)] },
    { id: 'e', name: 'E', zone: 'Hồ Chí Minh', venueType: 'family_dining', dishes: [pho] },
  ]
  let current = restaurants
  const entry = { meal_date: '2026-11-24', meal_slot: 'lunch', status: 'planned',
    helpeat_meal_items: [{ position: 1, name: 'Phở' }] }
  const builder = { eq: () => builder, select: () => builder, maybeSingle: async () => ({ data: entry }) }
  const rpc = async name => ({ data: name === 'helpeat_catalog'
    ? { source: 'HOME Reviews', version: 1, restaurants: current }
    : { dishes: [{ name: 'Canh', count: 5 }], byMeal: { lunch: [{ name: 'Canh', count: 5 }] } } })
  const { api } = createRealApi({}, 'https://example.test/helpeat/', { rpc, from: () => builder })
  const body = { date: entry.meal_date, meal: 'lunch', zone: 'Da Nang', coordinates: { lat: 16.025, lng: 108.23 } }
  const first = await api('today', 'POST', body)
  assert.equal(first.entry.status, 'planned')
  assert.equal(first.suggestions.length, 5)
  assert.equal(first.suggestions[0].id, 'soup')
  const detail = await api('today', 'POST', { ...body, detailId: 'pho' })
  assert.deepEqual(detail.suggestions[0].restaurants.map(place => place.id), ['a','b'])
  assert.ok(detail.suggestions[0].restaurants.every(place => place.distanceKm > 0))
  const [mapA, mapB] = detail.suggestions[0].restaurants.map(place => new URL(place.maps))
  assert.deepEqual([mapB, mapA].map(url => [url.origin, url.pathname]), Array(2).fill(['https://www.google.com', '/maps/dir/']))
  assert.deepEqual(Object.fromEntries(mapB.searchParams), { api: '1', destination: '16.024,108.23' })
  assert.deepEqual(Object.fromEntries(mapA.searchParams),
    { api: '1', destination: '16.023,108.23', destination_place_id: 'ChIJTestA' })
  assert.deepEqual((await api('today','POST',{ ...body, zone: 'Hà Nội' })).suggestions, [])
  assert.deepEqual((await api('today','POST',{ ...body, zone: 'Hồ Chí Minh' })).suggestions, [])
  assert.deepEqual((await api('today','POST',{ ...body, zone: 'Ha Noi', meal: 'breakfast' })).suggestions.map(dish => dish.id), ['chao'])
  const outing = await api('outing','POST',{ zone: 'Da Nang', party: 2, budget: 130000, wish: 'phở' })
  assert.deepEqual(outing.suggestions.map(place => place.id), ['b','a','d'])
  const [unknown] = (await api('outing','POST',{ zone: 'Da Nang', party: 5, budget: 400000 })).suggestions
  assert.deepEqual([unknown.id, unknown.total, unknown.capacity, unknown.score], ['d', null, null, null])
  assert.equal(new URL(unknown.maps).searchParams.get('destination'), 'D, 12 Nguyễn Văn Linh, Đà Nẵng')
  current = restaurants.filter(place => place.id !== 'a')
  assert.deepEqual((await api('today','POST',{ ...body, detailId: 'pho' })).suggestions[0].restaurants.map(place => place.id), ['b'])
  current = []
  assert.equal((await api('today','POST',body)).hasCatalog, false)
})

const discoveryState = async date => (await query('select public.helpeat_discovery_state($1) value', [date])).rows[0].value
const saveDiscovery = async (date, meal, picks, expected) => (await query(
  'select public.helpeat_save_discovery_selection($1,$2,$3,$4) value', [date, meal, JSON.stringify(picks), expected],
)).rows[0].value
const seeDiscoveries = (date, meal, keys) => query('select public.helpeat_record_discovery_views($1,$2,$3)', [date, meal, keys])
const discoveryDates = async () => (await query(`
  select local_date::text today, (local_date+1)::text tomorrow, (local_date-7)::text seven, (local_date-8)::text eight,
    (local_date-179)::text recent, (local_date-180)::text older
  from (select (statement_timestamp() at time zone 'Asia/Ho_Chi_Minh')::date as local_date) clock
`)).rows[0]

test('discovery reservations survive a new session, reject stale revisions and record only displayed families', async () => {
  const { today, tomorrow } = await discoveryDates()
  const pho = { mainDish: 'pho bo', dishId: phoDish }
  const bun = { mainDish: 'bun', dishId: bunDish }
  const rice = { mainDish: 'com', dishId: disabledDish }
  const pick = { ...pho, meal: 'breakfast', position: 1 }
  await db.exec('begin')
  try {
    await asRole('authenticated', googleClaims(googleA), async () => {
      assert.deepEqual((await discoveryState(today)).placements, [])
      assert.deepEqual(await saveDiscovery(today, 'breakfast', [pho], 0), { accepted: true, placements: [pick], blockers: [] })
      assert.deepEqual((await discoveryState(today)).history, [])
    })

    await asRole('authenticated', { ...googleClaims(googleA), session_id: 'second-device' }, async () => {
      assert.deepEqual((await discoveryState(today)).placements, [pick])
      assert.deepEqual(await saveDiscovery(today, 'lunch', [bun], 0), { accepted: false, placements: [pick], blockers: [] })
      assert.deepEqual(await saveDiscovery(today, 'lunch', [pho], 1), { accepted: false, placements: [pick], blockers: [] })
      const replaced = await saveDiscovery(today, 'breakfast', [bun], 1)
      assert.deepEqual(replaced.placements, [pick, { ...bun, meal: 'breakfast', position: 2 }])
      await seeDiscoveries(today, 'lunch', [pho.mainDish])
      await seeDiscoveries(today, 'breakfast', ['unreserved'])
      assert.deepEqual((await discoveryState(today)).history, [])
      await seeDiscoveries(today, 'breakfast', [pho.mainDish])
      await seeDiscoveries(today, 'breakfast', [pho.mainDish])
      assert.deepEqual((await discoveryState(today)).history, [{ mainDish: pho.mainDish, date: today, meal: 'breakfast' }])
      const preview = await discoveryState(tomorrow)
      assert.deepEqual(preview.placements, [])
      assert.deepEqual(preview.blockers, [pho.mainDish, bun.mainDish])
      assert.deepEqual(await saveDiscovery(tomorrow, 'breakfast', [bun], 0), {
        accepted: false, placements: [], blockers: [pho.mainDish, bun.mainDish],
      })
      assert.equal((await saveDiscovery(tomorrow, 'breakfast', [rice], 0)).accepted, true)
      assert.equal((await saveDiscovery(today, 'dinner', [rice], 2)).accepted, false)
      await seeDiscoveries(tomorrow, 'breakfast', [rice.mainDish])
      assert.deepEqual((await discoveryState(tomorrow)).history, [
        { mainDish: rice.mainDish, date: today, meal: 'breakfast' }, { mainDish: pho.mainDish, date: today, meal: 'breakfast' },
      ])
    })

    await asRole('authenticated', googleClaims(googleB), async () => {
      assert.deepEqual(await discoveryState(today), { date: today, today, cooldownDays: 7,
        placements: [], blockers: [], history: [], consumed: [] })
      assert.equal((await saveDiscovery(today, 'dinner', [pho], 0)).accepted, true)
    })
    await asRole('authenticated', googleClaims(googleA), async () => {
      await query('select public.helpeat_erase_data()')
      assert.deepEqual(await discoveryState(today), { date: today, today, cooldownDays: 7,
        placements: [], blockers: [], history: [], consumed: [] })
      assert.deepEqual(await saveDiscovery(today, 'breakfast', [pho], 0), { accepted: false, placements: [], blockers: [] })
    })
    await asRole('authenticated', googleClaims(googleB), async () => {
      assert.deepEqual((await discoveryState(today)).placements, [{ ...pho, meal: 'dinner', position: 1 }])
    })
  } finally { await db.exec('rollback') }
})

test('discovery digest uses lifetime confirmations and the configured Vietnam calendar exclusion window', async () => {
  const { today, seven, eight, recent, older } = await discoveryDates()
  await db.exec('begin')
  try {
    await query(`insert into private.helpeat_discoveries (user_id,target_date,meal_slot,main_dish,dish_id,position,shown_on)
      values ($1,$2,'lunch','seven','test1',1,$2),($1,$3,'dinner','eight','test2',1,$3)`, [googleA, seven, eight])

    await asRole('authenticated', googleClaims(googleA), async () => {
      const journal = async (date, meal, status, names) => (await query(
        'select public.helpeat_save_meal($1,$2,$3,$4) id', [date, meal, status, names],
      )).rows[0].id
      await journal(today, 'breakfast', 'planned', ['Bánh mì'])
      await journal(older, 'dinner', 'confirmed', ['Hủ tiếu'])
      await journal(older, 'breakfast', 'confirmed', ['Cá kho'])
      await journal(today, 'dinner', 'confirmed', ['Gỏi cuốn'])
      await journal(today, 'lunch', 'confirmed', ['Gỏi cuốn'])
      return await journal(recent, 'breakfast', 'confirmed', ['Phở', 'Phở', 'Hủ tiếu'])
    }).then(id => query(`insert into private.helpeat_recommendation_views
      (user_id,target_date,slot,venue_id,venue_name,zone,dish_id,dish_key,dish_name,source,selected_at,meal_id)
      values ($1,$2,'breakfast',$3,'Fixture','Fixture',$4,'pho','Phở','manual',now(),$5)`,
    [googleA, recent, places[0], phoDish, id]))

    await asRole('authenticated', googleClaims(googleA), async () => {
      const { history, consumed } = await discoveryState(today)
      assert.deepEqual(history, [{ mainDish: 'seven', date: seven, meal: 'lunch' }])
      assert.deepEqual(Object.fromEntries(consumed.map(dish => [dish.name, dish])), {
        'Cá kho': { dishId: null, name: 'Cá kho', count: 1, recentCount: 0, recentMeals: [] },
        'Gỏi cuốn': { dishId: null, name: 'Gỏi cuốn', count: 2, recentCount: 2, recentMeals: [1, 2] },
        'Hủ tiếu': { dishId: null, name: 'Hủ tiếu', count: 2, recentCount: 1, recentMeals: [537] },
        'Phở': { dishId: phoDish, name: 'Phở', count: 1, recentCount: 1, recentMeals: [537] },
      })
    })
    await db.exec('create or replace function private.helpeat_discovery_cooldown_days() returns integer language sql immutable set search_path = \'\' as $$ select 8 $$')
    await asRole('authenticated', googleClaims(googleA), async () => {
      const { cooldownDays, history } = await discoveryState(today)
      assert.equal(cooldownDays, 8)
      assert.deepEqual(history, [{ mainDish: 'eight', date: eight, meal: 'dinner' }, { mainDish: 'seven', date: seven, meal: 'lunch' }])
    })
  } finally { await db.exec('rollback') }
})

test('discovery guards its private data, OAuth identity and API input', async () => {
  const { today, seven } = await discoveryDates()
  await asRole('anon', {}, () => assert.rejects(discoveryState(today), { code: '42501' }))
  await asRole('authenticated', { sub: googleA }, () => assert.rejects(discoveryState(today), { code: '42501' }))
  await asRole('authenticated', googleClaims(googleA), async () => {
    await assert.rejects(query('select * from private.helpeat_discoveries'), { code: '42501' })
    await assert.rejects(query('select private.helpeat_discovery_placements($1,$2)', [googleB, today]), { code: '42501' })
    await assert.rejects(discoveryState(seven), { code: '22023' })
    const duplicate = { mainDish: 'pho', dishId: phoDish }
    await assert.rejects(saveDiscovery(today, 'breakfast', [duplicate, duplicate], 0), { code: '22023' })
    await assert.rejects(seeDiscoveries(today, 'breakfast', [null]), { code: '22023' })
  })
})

const refreshQuery = async (action, parameters) => (await query(
  'select public.helpeat_daily_refresh_' + action + '(' + parameters.map((_, i) => '$' + (i + 1)).join(',') + ') value',
  parameters,
)).rows[0].value
const refreshState = (date, meal, summary = false) => refreshQuery('state', [date, meal, summary])
const beginRefresh = (date, meal, generation, manual, scope) => refreshQuery('begin',
  [date, meal, generation, manual, ...(scope ? [scope] : [])])
const finishRefresh = (date, meal, round, primary, discoveries, source = 'fallback', scope = 'a'.repeat(64)) =>
  refreshQuery('finish', [date, meal, round.generation, JSON.stringify(primary), JSON.stringify(discoveries),
    source, scope, round.writerToken ?? null])
const claimRefresh = (date, meal, generation, actor = googleA) => asRole('service_role', {},
  () => refreshQuery('claim', [actor, date, meal, generation]))
const refreshPick = family => ({ family, dishId: family, venueId: places[0] })

test('refresh ownership and provider claims are atomic across sessions, and each meal stores ordered cards', async () => {
  const { today, tomorrow } = await discoveryDates()
  const signed = fn => asRole('authenticated', googleClaims(googleA), fn)
  const otherDevice = fn => asRole('authenticated', { ...googleClaims(googleA), session_id: 'other-refresh-device' }, fn)
  const firstPrimary = Array.from({ length: 10 }, (_, index) => refreshPick('main-' + index))
  firstPrimary[1] = { ...firstPrimary[1], reason: 'Disponible ici', locale: 'fr' }
  const firstDiscoveries = Array.from({ length: 5 }, (_, index) => refreshPick('discover-' + index))
  await db.exec('begin')
  try {
    assert.equal((await signed(() => refreshState(today, 'lunch'))).status, 'new')
    const initial = await signed(() => beginRefresh(today, 'lunch', 0, false))
    assert.equal(initial.generation, 0)
    assert.equal(initial.started, true)
    assert.equal(initial.status, 'pending')
    assert.ok(initial.writerToken)
    assert.deepEqual(initial.consumed, [])
    assert.equal(initial.previousMeal, null)
    const other = await otherDevice(() => beginRefresh(today, 'lunch', 0, false))
    assert.equal(other.started, false)
    assert.equal(other.writerToken, undefined)
    assert.equal(await claimRefresh(today, 'lunch', 0), true)
    assert.equal(await claimRefresh(today, 'lunch', 0), false)

    const forged = await otherDevice(() => finishRefresh(today, 'lunch', other, firstPrimary, firstDiscoveries))
    assert.equal(forged.accepted, false)
    const saved = await signed(() => finishRefresh(today, 'lunch', initial, firstPrimary, firstDiscoveries, 'ai'))
    assert.equal(saved.accepted, true)
    assert.equal(saved.status, 'ready')
    assert.deepEqual(saved.primary, firstPrimary)
    assert.deepEqual(saved.discoveries, firstDiscoveries)
    assert.deepEqual(saved.excludedFamilies, [])
    assert.deepEqual(saved.placements.map(row => row.mainDish), firstDiscoveries.map(item => item.family))

    await otherDevice(async () => {
      const afterDelayedStart = await beginRefresh(today, 'lunch', 0, false)
      assert.equal(afterDelayedStart.started, false)
      assert.equal(afterDelayedStart.status, 'ready')
      assert.equal(afterDelayedStart.generation, 0)
      assert.deepEqual(afterDelayedStart.primary, firstPrimary)
      const summary = await refreshState(today, 'lunch', true)
      assert.equal(summary.status, 'ready')
      assert.equal(summary.consumed, undefined)
      assert.equal(summary.placements, undefined)
      assert.deepEqual(summary.primary, firstPrimary)
      assert.deepEqual(summary.discoveries, firstDiscoveries)
      assert.equal((await refreshState(today, 'dinner')).status, 'new')
      assert.equal((await refreshState(tomorrow, 'lunch')).status, 'new')
      assert.deepEqual((await discoveryState(today)).history, [])
      await seeDiscoveries(today, 'lunch', [firstDiscoveries[1].family])
      assert.deepEqual((await refreshState(today, 'lunch')).history,
        [{ mainDish: firstDiscoveries[1].family, date: today, meal: 'lunch' }])
    })

    const refresh = await otherDevice(() => beginRefresh(today, 'lunch', 0, true))
    assert.equal(refresh.generation, 1)
    assert.equal(refresh.started, true)
    assert.deepEqual(refresh.primary, firstPrimary)
    const omitted = [...firstPrimary, ...firstDiscoveries].map(item => item.family).sort()
    assert.deepEqual(refresh.excludedFamilies, omitted)
    assert.equal((await signed(() => beginRefresh(today, 'lunch', 0, true))).started, false)
    assert.equal(await claimRefresh(today, 'lunch', 0), false)
    assert.equal(await claimRefresh(today, 'lunch', 1), true)
    assert.equal(await claimRefresh(today, 'lunch', 1), false)
    assert.equal((await signed(() => finishRefresh(today, 'lunch', initial, [], []))).accepted, false)
    const secondMain = [refreshPick('alternative')]
    const secondDiscoveries = [refreshPick('new-discovery')]
    const second = await signed(() => finishRefresh(today, 'lunch', refresh, secondMain, secondDiscoveries))
    assert.equal(second.accepted, true)
    assert.deepEqual(second.excludedFamilies, omitted)
    assert.deepEqual(second.primary, secondMain)
    assert.deepEqual(second.discoveries, secondDiscoveries)

    const final = await signed(() => beginRefresh(today, 'lunch', 1, true))
    assert.equal(final.generation, 2)
    assert.deepEqual(final.excludedFamilies, ['alternative', ...omitted, 'new-discovery'].sort())
    assert.equal(await claimRefresh(today, 'lunch', 2), true)
    await signed(async () => {
      await db.exec('savepoint check_retired_family')
      await assert.rejects(finishRefresh(today, 'lunch', final, firstPrimary, []), { code: '22023' })
      await db.exec('rollback to savepoint check_retired_family')
    })
    const exhausted = await signed(() => finishRefresh(today, 'lunch', final, [], [], 'exhausted'))
    assert.equal(exhausted.accepted, true)
    assert.equal(exhausted.source, 'exhausted')
    assert.deepEqual(exhausted.primary, [])
    assert.deepEqual(exhausted.excludedFamilies, final.excludedFamilies)
    assert.equal(await claimRefresh(today, 'lunch', 2), false)
    await asRole('authenticated', googleClaims(googleB), async () => {
      assert.equal((await refreshState(today, 'lunch')).status, 'new')
      assert.deepEqual((await refreshState(today, 'lunch')).excludedFamilies, [])
    })
  } finally { await db.exec('rollback') }
})

test('refresh recovery does not create another provider permit and revalidates discovery reservations', async () => {
  const { today } = await discoveryDates()
  const signed = fn => asRole('authenticated', googleClaims(googleA), fn)
  await db.exec('begin')
  try {
    const initial = await signed(() => beginRefresh(today, 'breakfast', 0, false))
    await query("update private.helpeat_daily_refreshes set pending_since = now() - interval '3 minutes' where user_id = $1", [googleA])
    assert.equal((await signed(() => refreshState(today, 'breakfast', true))).recoverable, true)
    assert.equal(await claimRefresh(today, 'breakfast', 0), false)
    const recovered = await signed(() => beginRefresh(today, 'breakfast', 0, false))
    assert.equal(recovered.started, true)
    assert.equal(recovered.generation, initial.generation)
    assert.notEqual(recovered.writerToken, initial.writerToken)
    assert.equal(await claimRefresh(today, 'breakfast', 0), false)
    assert.equal((await signed(() => finishRefresh(today, 'breakfast', initial, [], []))).accepted, false)
    await signed(() => saveDiscovery(today, 'dinner', [{ mainDish: 'reserved', dishId: bunDish }], 0))
    const blocked = await signed(() => finishRefresh(today, 'breakfast', recovered, [], [refreshPick('reserved')]))
    assert.equal(blocked.accepted, false)
    assert.equal(blocked.placements[0].meal, 'dinner')
    const main = refreshPick('current')
    const picked = refreshPick('allowed')
    assert.equal((await signed(() => finishRefresh(today, 'breakfast', recovered, [main], [picked]))).accepted, true)

    const click = await signed(() => beginRefresh(today, 'breakfast', 0, true))
    assert.equal(await claimRefresh(today, 'breakfast', click.generation), true)
    await query("update private.helpeat_daily_refreshes set pending_since = now() - interval '3 minutes' where user_id = $1", [googleA])
    const correction = await signed(() => beginRefresh(today, 'breakfast', click.generation, false))
    assert.equal(correction.started, true)
    assert.equal(correction.manual, false)
    assert.equal(correction.generation, click.generation)
    assert.deepEqual(correction.excludedFamilies, ['allowed', 'current'])
    assert.equal(await claimRefresh(today, 'breakfast', correction.generation), false)
    const corrected = await signed(() => finishRefresh(today, 'breakfast', correction, [main], [], 'fallback', 'b'.repeat(64)))
    assert.equal(corrected.accepted, true)
    assert.deepEqual(corrected.primary, [main])
    assert.deepEqual(corrected.excludedFamilies, ['allowed'])
    assert.equal(corrected.scope, 'b'.repeat(64))
    assert.equal((await signed(() => beginRefresh(today, 'breakfast', click.generation, false))).started, false)
    assert.equal((await signed(() => beginRefresh(today, 'breakfast', click.generation, false, corrected.scope))).started, false)

    const newScope = 'c'.repeat(64)
    const relocated = await signed(() => beginRefresh(today, 'breakfast', click.generation, false, newScope))
    assert.equal(relocated.started, true)
    assert.equal(relocated.generation, click.generation + 1)
    assert.equal(await claimRefresh(today, 'breakfast', relocated.generation), false)
    assert.deepEqual(relocated.excludedFamilies, ['allowed', 'current'])
    const localMain = refreshPick('near-new-area')
    const local = await signed(() => finishRefresh(today, 'breakfast', relocated, [localMain], [], 'fallback', newScope))
    assert.equal(local.scope, newScope)
    assert.deepEqual(local.primary, [localMain])
    assert.deepEqual(local.excludedFamilies, ['allowed', 'current'])
  } finally { await db.exec('rollback') }
})

test('refresh previous-meal reads and erasure use the authenticated owner and Vietnam slot order', async () => {
  const { today, tomorrow } = await discoveryDates()
  const userA = fn => asRole('authenticated', googleClaims(googleA), fn)
  const userB = fn => asRole('authenticated', googleClaims(googleB), fn)
  await db.exec('begin')
  try {
    const save = (meal, status, name) => query('select public.helpeat_save_meal($1,$2,$3,$4)', [today, meal, status, [name]])
    await userA(async () => {
      await save('breakfast', 'confirmed', 'Phở')
      await save('lunch', 'planned', 'Cá kho')
      await save('dinner', 'confirmed', 'Hủ tiếu')
      const lunch = await beginRefresh(today, 'lunch', 0, false)
      assert.deepEqual(lunch.previousMeal,
        { date: today, meal: 'breakfast', status: 'confirmed', dishes: [{ dishId: null, name: 'Phở' }] })
      assert.deepEqual((await refreshState(tomorrow, 'breakfast', true)).previousMeal,
        { date: today, meal: 'dinner', status: 'confirmed', dishes: [{ dishId: null, name: 'Hủ tiếu' }] })
    })
    await userB(async () => {
      assert.equal((await refreshState(today, 'lunch')).previousMeal, null)
      await beginRefresh(today, 'lunch', 0, false)
    })
    await userA(async () => {
      await query('select public.helpeat_erase_data()')
      assert.equal((await refreshState(today, 'lunch')).status, 'new')
      assert.equal((await refreshState(today, 'lunch')).previousMeal, null)
      assert.equal((await beginRefresh(today, 'lunch', 0, false)).started, false)
    })
    assert.equal(await claimRefresh(today, 'lunch', 0), false)
    assert.equal((await userB(() => refreshState(today, 'lunch', true))).status, 'pending')
  } finally { await db.exec('rollback') }
  await asRole('anon', {}, () => assert.rejects(refreshState(today, 'lunch'), { code: '42501' }))
  await userA(() => assert.rejects(refreshQuery('claim', [googleA, today, 'lunch', 0]), { code: '42501' }))
  await userA(() => assert.rejects(query('select * from private.helpeat_daily_refreshes'), { code: '42501' }))
})

test('Apple-only journal RLS binds meals and dishes to auth.uid across sessions', async () => {
  const first = 'aaaaaaaa-0000-4000-8000-000000000008'
  const other = 'aaaaaaaa-0000-4000-8000-000000000009'
  await query('insert into auth.users (id) values ($1),($2)', [first, other])
  const apple = sub => ({ sub, app_metadata: { provider: 'apple', providers: ['apple'] }, amr: [{ method: 'oauth' }] })
  const dish = 'Repas Apple RLS'
  const id = await asRole('authenticated', apple(first), async () => {
    const row = (await query("select public.helpeat_save_recommended_meal(current_date-1,'lunch','confirmed',$1,null) id", [[dish]])).rows[0]
    assert.equal((await query('select public.helpeat_google_user() id')).rows[0].id, null)
    return row.id
  })
  await asRole('authenticated', { ...apple(first), session_id: 'new-session' }, async () => {
    const [meal] = (await query('select * from public.helpeat_journal_entries(current_date-1,current_date)')).rows
    assert.equal(meal.meal_slot, 'lunch')
    assert.equal(meal.helpeat_meal_items[0].name, dish)
  })
  for (const claims of [apple(other), { ...apple(first), amr: [{ method: 'password' }] },
    { ...apple(first), is_anonymous: true }, { ...apple(first), app_metadata: {}, user_metadata: apple(first).app_metadata }]) {
    await asRole('authenticated', claims, async () => {
      assert.deepEqual((await query('select id from public.helpeat_meals where id=$1', [id])).rows, [])
      assert.deepEqual((await query('select name from public.helpeat_meal_items where meal_id=$1', [id])).rows, [])
    })
  }
})
