import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { dailyCandidates, dishIllustrations, homeCatalog, selectDailyRestaurant } from '../public/catalog.mjs'
import { translations } from '../public/copy.mjs'

const image = name => 'https://fixture.invalid/' + name + '.webp'
const dish = (id, name, priceVnd, extra = {}) => ({ id, name, priceVnd, enabled: true, ...extra })
const catalog = restaurants => ({ source: 'HOME Reviews', version: 1, restaurants })
const venue = (id, dishes, extra = {}) => ({
  id, name: id, venueType: 'street_food', photoUrl: image('restaurant'), dishes, ...extra,
})
const aiImage = name => ({ imageUrl: image(name), imageSource: 'ai_generated' })
const reference = (id, name) => ({ id, ...(name ? { imageUrl: image(name) } : {}) })

test('saved picks use the same preparation link, exact specialty and offer at the chosen restaurant', () => {
  const candidates = dailyCandidates(homeCatalog(catalog([
    venue('thai-dao', [
      dish('dry', 'Hủ Tiếu Khô', 30000, aiImage('dry')),
      dish('spicy', 'Hủ Tiếu Khô Sốt Cay', 35000, { ...aiImage('spicy'), imageReference: reference('dry', 'dry') }),
      dish('soup', 'Hủ Tiếu Nước', 40000, { variantOf: 'Hủ Tiếu',
        imageReference: { ...reference('soup', 'existing-soup'), imageDishId: 'hu-tieu' } }),
      dish('roll', 'Phở Cuốn', 39000, { variantOf: 'Phở' }),
    ], { specialty: 'Hủ Tiếu Khô' }),
    venue('chau-linh', [0, 1, 2, 3].map(i => dish('two-' + i, 'Hủ tiếu 2 tô ' + i, 40000 + i * 1000,
      { imageReference: reference('two-bowls', 'two-bowls') }))),
    venue('other', [dish('spicy', 'Hủ Tiếu Khô Sốt Cay', 42000, { imageReference: reference('dry') })]),
    venue('b-food', [dish('chicken-leg', 'Cơm gà cánh gà', 45000)], {
      nameSpecialty: { id: 'mam', name: 'Cơm Gà Xối Mắm', source: 'restaurant_name', ...aiImage('mam') },
    }),
  ])), 'lunch', [], null, [], Infinity)
  const get = id => candidates.find(candidate => candidate.id === id)
  const spicy = selectDailyRestaurant(get('spicy'), 'thai-dao')
  assert.equal(spicy.restaurants[0].price, 35000)
  assert.deepEqual(dishIllustrations(spicy), [
    { url: image('spicy'), caption: 'dishIllustration' },
    { url: image('dry'), caption: 'preparationIllustration' },
  ])
  assert.deepEqual(dishIllustrations(selectDailyRestaurant(spicy, 'other')), [])
  assert.deepEqual(dishIllustrations(get('soup')), [{ url: image('existing-soup'), caption: 'preparationIllustration' }])
  assert.deepEqual(dishIllustrations(get('roll')), [])
  assert.equal(get('roll').restaurants[0].photo, image('restaurant'))
  for (const i of [0, 1, 2, 3]) {
    assert.equal(get('two-' + i).restaurants[0].price, 40000 + i * 1000)
    assert.deepEqual(dishIllustrations(get('two-' + i)), [{ url: image('two-bowls'), caption: 'preparationIllustration' }])
  }
  assert.deepEqual(dishIllustrations(get('mam')), [{ url: image('mam'), caption: 'dishIllustration' }])
  assert.equal(get('mam').restaurants[0].dishSource, 'restaurant_name')
  assert.equal(get('mam').restaurants[0].specialtySource, 'restaurant_name')
  assert.equal(translations.fr.preparationIllustration, 'Illustration de la préparation')
  assert.equal(translations.vi.preparationIllustration, 'Hình minh họa món cùng cách chế biến')
})

test('the projected and legacy readers preserve offer data and refresh the visual catalogue revision', async () => {
  const db = new PGlite()
  try {
    const id = '10000000-0000-4000-8000-000000000001'
    const offered = '20000000-0000-4000-8000-000000000001'
    const referenceId = '20000000-0000-4000-8000-000000000002'
    const original = catalog([venue(id, [dish(offered, 'Hủ Tiếu Khô Sốt Cay', 35000, { rows: [4] })], {
      nameSpecialty: { id: offered, name: 'Fixture', source: 'restaurant_name', ...aiImage('own') },
    })])
    await db.exec(`
      create schema private;
      create role anon; create role authenticated; create role service_role;
      create table private.dish_illustration_references(scope text, dish_id uuid, reference_id uuid, image_dish_id uuid);
      create table private.dish_images(dish_id uuid, image_url text, image_status text);
      create function private.dish_scope(id uuid) returns text language sql stable
        as $$ select 'establishment:'||id::text $$;
      create function public.helpeat_google_user() returns uuid language sql stable
        as $$ select nullif(current_setting('test.subject',true),'')::uuid $$;
      create function private.helpeat_catalog_revision() returns text language sql stable
        as $$ select nullif(current_setting('test.revision',true),'') $$;
      create function private.helpeat_projected_catalog() returns jsonb language sql stable
        as $$ select current_setting('test.payload',true)::jsonb $$;
      create function private.helpeat_read_catalog() returns jsonb language sql stable
        as $$ select private.helpeat_projected_catalog() $$;
      create function private.helpeat_add_review_ratings(jsonb) returns jsonb language sql stable as $$ select $1 $$;
    `)
    await db.exec(await readFile(new URL('../supabase/migrations/20261213070618_helpeat_dish_preparation_illustrations.sql', import.meta.url), 'utf8'))
    const check = async rev => (await db.query('select private.helpeat_check_catalog($1) value', [rev])).rows[0].value
    await assert.rejects(() => check(null), /HELPEAT_CATALOG_AUTH_REQUIRED/)
    await db.query("select set_config('test.subject',$1,false),set_config('test.payload',$2,false),set_config('test.revision','daily',false)",
      [id, JSON.stringify(original)])
    assert.deepEqual(await check(null), { revision: 'daily', catalog: original })
    await db.query('insert into private.dish_illustration_references(scope,dish_id,reference_id) values ($1,$2,$3)',
      ['establishment:' + id, offered, referenceId])
    const pending = await check('daily')
    assert.deepEqual(pending.catalog.restaurants[0].dishes[0],
      { ...original.restaurants[0].dishes[0], imageReference: reference(referenceId) })
    await db.query("insert into private.dish_images values ($1,$2,'ready')", [referenceId, image('reference')])
    const ready = await check(pending.revision)
    assert.notEqual(ready.revision, pending.revision)
    const link = reference(referenceId, 'reference')
    assert.deepEqual(ready.catalog.restaurants[0], {
      ...original.restaurants[0],
      dishes: [{ ...original.restaurants[0].dishes[0], imageReference: link }],
      nameSpecialty: { ...original.restaurants[0].nameSpecialty, imageReference: link },
    })
    assert.deepEqual(await check(ready.revision), { revision: ready.revision, catalog: null })
    await db.query('update private.dish_illustration_references set reference_id=$1,image_dish_id=$2', [offered, referenceId])
    const withAlias = await check(ready.revision)
    assert.deepEqual(withAlias.catalog.restaurants[0].dishes[0].imageReference,
      { id: offered, imageDishId: referenceId, imageUrl: image('reference') })
    await db.query('update private.dish_illustration_references set reference_id=$1,image_dish_id=null', [referenceId])
    await db.query("select set_config('test.revision','',false)")
    assert.deepEqual(await check(null), { revision: null, catalog: ready.catalog })
    await db.exec('delete from private.dish_illustration_references')
    assert.deepEqual(await check(null), { revision: null, catalog: original })
  } finally { await db.close() }
})
