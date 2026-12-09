import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { gzipSync } from 'node:zlib'
import { PGlite } from '@electric-sql/pglite'

const load = name => readFile(new URL(name, import.meta.url), 'utf8')
const owner = 'aaaaaaaa-0000-4000-8000-000000000001'
const benchmarkEnabled = Boolean(process.env.HELPEAT_CATALOG_BENCH)
const fixtureVenues = benchmarkEnabled ? 43 : 3

async function measure(action) {
  const cpuStart = process.cpuUsage()
  const started = performance.now()
  const value = await action()
  const wallMs = performance.now() - started
  const cpu = process.cpuUsage(cpuStart)
  return {value, wallMs, processCpuMs:(cpu.user+cpu.system)/1000}
}

async function repeat(action, count = 3) {
  const results = []
  for (let n=0; n<count; n++) results.push(await action())
  return results
}

test('publishes the same menu, prices, images, hours and ratings, with an atomic version and rollback', async () => {
  const db = new PGlite()
  try {
    await db.exec(await load('./fixtures/home-reviews-provisioning.sql'))
    await db.exec(await load('./fixtures/catalog-sources.sql'))
    await db.exec(await load('./fixtures/catalog-projection-sources.sql'))
    await db.exec(await load('../supabase/migrations/20261201003139_helpeat_outing_google_ratings.sql'))
    await db.exec(await load('../supabase/migrations/20261207153805_helpeat_retained_review_ratings.sql'))
    await db.exec(await load('../supabase/migrations/20261201101521_helpeat_daily_preparation.sql'))
    if (benchmarkEnabled) {
      const [old] = (await db.query(`select pg_get_functiondef(
        'public.helpeat_daily_prepared(uuid,date,text,jsonb,text,integer,text,boolean)'::regprocedure
      ) as source`)).rows
      await db.exec(old.source.replace('public.helpeat_daily_prepared(', 'private.helpeat_bench_daily_prepared('))
    }
    await db.exec(await load('../supabase/migrations/20261209003722_helpeat_catalog_projection.sql'))
    await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({
      sub: owner, app_metadata: {provider:'google'},
    })])
    await db.query('insert into auth.users(id) values ($1)', [owner])
    await db.query("insert into auth.identities values ($1,'google')", [owner])
    const receipts = Array.from({length:36}, (_, index) => {
      const dish = Math.floor(index / 2) + 1
      const variant = dish === 2
      return { rows:[index+1], name:'Món '+dish, context:variant?'general':'base',
        price:{ amountVnd: 30000, byContext:{ general:{ minVnd:30000+index*1000, maxVnd:35000+index*1000 } } },
        ...(variant ? { variantOf:{name:'Món 1'}, dietaryLabel:'fixture', display:{fr:'Variante',vi:'Món 2'} } : {}),
      }
    })
    await db.query(`insert into public.establishments(id,organization_id,name,google_id,place_id,address)
      select md5('venue'||n)::uuid,o.id,'Quán '||n,'CID-'||n,'PLACE-'||n,'Nha Trang, Việt Nam'
      from public.organizations o cross join generate_series(1,$1::int) n where o.created_by=$2`, [fixtureVenues,owner])
    await db.query(`insert into private.menu_dish_ai_runs (id,place_id,status,result,contract)
      select md5(e.place_id)::uuid,e.place_id,'succeeded',
        jsonb_build_object('restaurant_type',jsonb_build_object('value','street_food'),'normalizedOffers',$1::jsonb),
        'menu-dish-ai-v14' from public.establishments e`, [JSON.stringify(receipts)])
    await db.exec(`insert into private.menu_dish_ai_targets
      (scope,establishment_id,run_id,published_id,published_source_run,source_run)
      select private.dish_scope(e.id),e.id,r.id,r.id,'SOURCE-'||e.place_id,'SOURCE-'||e.place_id
      from public.establishments e join private.menu_dish_ai_runs r on r.place_id=e.place_id;
      insert into private.dish_names(id,name) select md5('dish'||n)::uuid,'Món '||n from generate_series(1,18) n;
      insert into private.restaurant_dishes(scope,dish_id,status,enabled)
      select t.scope,d.id,'confirmed',true from private.menu_dish_ai_targets t cross join private.dish_names d;
      insert into private.restaurant_dish_profiles(scope,specialty_id,specialty_origin,source_run)
      select t.scope,md5('dish1')::uuid,'manual',t.source_run from private.menu_dish_ai_targets t;
      insert into private.dish_menu_evidence (scope,run_id,dish_id,decision,original,source_row)
      select t.scope,t.published_source_run,md5('dish'||((n+1)/2))::uuid,'associated','{}',n
      from private.menu_dish_ai_targets t cross join generate_series(1,36) n;
      insert into private.google_place_profiles
      select e.id,e.organization_id,jsonb_build_object('identity',jsonb_build_object('name',e.name,'cid',e.google_id,
        'place_id',e.place_id,'city','Nha Trang','coordinates',jsonb_build_object('latitude',12.24,'longitude',109.19)),
        'hours','{"weekly":[{"day":2,"status":"parsed","intervals":[{"start":360,"end":600}]}]}'::jsonb)
      from public.establishments e;
      insert into private.dish_images values(md5('dish1')::uuid,'https://fixture.invalid/dish.webp','ai_generated');
      insert into public.reviews (organization_id,establishment_id,rating)
      select e.organization_id,e.id,case when n%3=0 then 4 else 5 end
      from public.establishments e cross join generate_series(1,150) n;
      analyze;`)

    const json = async (query, params) => (await db.query('select '+query+' as value',params)).rows[0].value
    const check = revision => json('public.helpeat_catalog_state($1)', [revision])
    const legacy = await check(null)
    assert.equal(legacy.revision,null)
    assert.equal(legacy.catalog.restaurants.length,fixtureVenues)
    const id = legacy.catalog.restaurants[0].id
    const scoped = await json('private.helpeat_build_catalog_projection(array[$1::uuid])',[id])
    assert.deepEqual(scoped.restaurants,[legacy.catalog.restaurants[0]])
    assert.equal(legacy.catalog.restaurants[0].dishes.find(d=>d.variantOf).priceVnd,30000)
    assert.equal(legacy.catalog.restaurants[0].homeReviewCount,150)
    const refresh = () => json('private.helpeat_refresh_catalog_projection()')
    const countQueue = () => json('(select count(*)::int from private.helpeat_catalog_changes)')
    const collect = async sql => {
      const {value,wallMs,processCpuMs} = await measure(()=>db.query('explain (analyze,buffers,format json) '+sql))
      const [{ 'QUERY PLAN': [plan] }] = value.rows
      return {sqlMs:plan['Execution Time'], wallMs, processCpuMs,
        hits:plan.Plan['Shared Hit Blocks'], reads:plan.Plan['Shared Read Blocks']}
    }
    const benchmark = {}
    if (benchmarkEnabled) {
      benchmark.legacy = await repeat(()=>collect('select public.helpeat_catalog()'))
      benchmark.builder = await repeat(()=>collect('select private.helpeat_build_catalog_projection(null)'))
    }

    await db.exec('update private.helpeat_catalog_publication set enabled=true')
    const publication = await measure(refresh)
    assert.equal(publication.value,fixtureVenues)
    const published = await check(null)
    assert.ok(published.revision)
    assert.deepEqual(published.catalog,legacy.catalog)
    assert.deepEqual(await check(published.revision), { revision:published.revision, catalog:null })
    if (benchmarkEnabled) {
      benchmark.firstPublication = publication
      benchmark.full = await repeat(()=>collect('select public.helpeat_catalog_state(null)'))
      benchmark.unchanged = await repeat(()=>collect("select public.helpeat_catalog_state('"+published.revision+"')"))
      const batch = async revision => {
        const {wallMs, processCpuMs} = await measure(async () => {
          for (let n=0; n<64; n++) await check(revision)
        })
        return {calls:64,wallMs,processCpuMs}
      }
      benchmark.fullBatch = await batch(null)
      benchmark.unchangedBatch = await batch(published.revision)
      benchmark.idleRefresh = await repeat(()=>measure(refresh))
      benchmark.sizes = [legacy.catalog,published,{revision:published.revision,catalog:null}].map(value=>{
        const bytes=Buffer.from(JSON.stringify(value))
        return {json:bytes.length,gzip:gzipSync(bytes).length}
      })
    }
    const today = await json("(statement_timestamp() at time zone 'Asia/Ho_Chi_Minh')::date::text")
    const location = {zone:'Nha Trang',coordinates:{lat:12.24,lng:109.19}}
    await db.query(`insert into private.helpeat_daily_activity values ($1,now(),$2,'vi')`, [owner,location])
    await db.query(`insert into private.helpeat_daily_preparations(user_id,meal_date,meal,scheduled_at,expires_at,location,locale,prepared)
      values ($1,$2,'breakfast',($2::date+time '06:00') at time zone 'Asia/Ho_Chi_Minh',now()+interval '20 min',$3,'vi',
        jsonb_build_object('today',$2::text,'version','fixture','catalogueDigest',$4::text,
          'historyDigest',private.helpeat_daily_digest('[]'::jsonb),
          'windows','[{"validFrom":360,"validUntil":370,"hash":"early"},{"validFrom":370,"validUntil":480,"hash":"later"}]'::jsonb))`,
      [owner,today,location,published.revision])
    const preparation = (minute, place=location, language='vi') => json(
      "public.helpeat_daily_prepared($1,$2,'breakfast',$3,$4,$5,'fixture',false)", [owner,today,place,language,minute])
    const later = await preparation(420)
    assert.equal(later.prepared.hash,'later')
    assert.equal(later.locationMatches,true)
    assert.equal((await preparation(420,{...location,coordinates:{...location.coordinates,lat:12.241}})).locationMatches,false)
    assert.equal(await preparation(420,{...location,zone:'Huế'}),null)
    assert.equal(await preparation(480),null)
    assert.equal(await preparation(420,location,'fr'),null)
    if (benchmarkEnabled) {
      const timePreparation = async action => {
        const {value, wallMs, processCpuMs} = await measure(action)
        assert.ok(value?.prepared)
        const {catalogueMs,historyMs,validationMs} = value
        return {catalogueMs,historyMs,validationMs,wallMs,processCpuMs}
      }
      benchmark.preparationAfter = await repeat(()=>timePreparation(()=>preparation(420)))
      const {value: livePreparation} = await db.query(`select prepared as value from private.helpeat_daily_preparations where user_id=$1`,
        [owner]).then(({rows})=>rows[0])
      await db.query('update private.helpeat_catalog_publication set enabled=false')
      const legacyDigest = await json('private.helpeat_daily_digest(private.helpeat_daily_sources($1,false))',[owner])
      await db.query('update private.helpeat_daily_preparations set prepared=$2 where user_id=$1', [owner,
        {...livePreparation,validFrom:370,validUntil:480,catalogueDigest:legacyDigest}])
      benchmark.preparationBefore = await repeat(()=>timePreparation(()=>json(
        "private.helpeat_bench_daily_prepared($1,$2,'breakfast',$3,'vi',420,'fixture',false)",[owner,today,location])), 1)
      await db.query('update private.helpeat_daily_preparations set prepared=$2 where user_id=$1',[owner,livePreparation])
      await db.query('update private.helpeat_catalog_publication set enabled=true')
    }
    await db.query(`insert into public.helpeat_meals (id,user_id,meal_date,meal_slot,status)
      values (gen_random_uuid(),$1,$2,'breakfast','confirmed')`, [owner,today])
    assert.equal((await preparation(420)).prepared,undefined)
    await db.query('delete from public.helpeat_meals where user_id=$1',[owner])

    await db.query(`update private.menu_dish_ai_targets t
      set published_normalized_offers=jsonb_set(r.result->'normalizedOffers','{0,price,byContext,general,minVnd}','41000')
      from private.menu_dish_ai_runs r where r.id=t.published_id and t.establishment_id=$1`, [id])
    await db.query(`update private.restaurant_dishes set enabled=false
      where scope=private.dish_scope($1) and dish_id=md5('dish18')::uuid`,[id])
    await db.query(`update private.google_place_profiles set profile=jsonb_set(profile,'{hours,weekly,0,intervals,0,end}','540')
      where establishment_id=$1`,[id])
    await db.query(`update public.reviews set rating=1 where establishment_id=$1`,[id])
    assert.equal(await countQueue(),1)
    assert.deepEqual(await check(published.revision),{revision:published.revision,catalog:null})
    const incremental = await measure(refresh)
    assert.equal(incremental.value,1)
    if (benchmarkEnabled) benchmark.incremental = incremental
    const updated = await check(null)
    const first = updated.catalog.restaurants[0]
    assert.notEqual(updated.revision,published.revision)
    assert.equal(first.dishes.length,17)
    assert.equal(first.dishes.find(d=>d.name==='Món 1').priceVnd,31000)
    assert.equal(first.hours[0].intervals[0].end,540)
    assert.equal(first.homeScore,1)
    assert.equal(await countQueue(),0)
    assert.equal(await preparation(420),null)
    assert.deepEqual(updated.catalog,await json('private.helpeat_add_review_ratings(private.helpeat_read_catalog())'))

    await db.query('update public.establishments set active=false where id=$1',[id])
    const withdrawn = await check(updated.revision)
    assert.notEqual(withdrawn.revision,updated.revision)
    assert.equal(withdrawn.catalog.restaurants.some(venue=>venue.id===id),false)
    assert.equal(await refresh(),1)
    assert.deepEqual((await check(null)).catalog,withdrawn.catalog)

    await db.exec(`update private.dish_images set image_url='https://fixture.invalid/updated.webp';
      delete from private.helpeat_catalog_changes;
      update private.helpeat_catalog_publication set reconciled_at=now()-interval '7 hours'`)
    assert.equal(await refresh(),fixtureVenues-1)
    const reconciled = await check(null)
    assert.notEqual(reconciled.revision,withdrawn.revision)
    assert.deepEqual(reconciled.catalog,await json('private.helpeat_add_review_ratings(private.helpeat_read_catalog())'))
    await json('private.helpeat_set_catalog_projection(false)')
    assert.deepEqual(await check(null),{revision:null,catalog:reconciled.catalog})
    await db.exec(`update private.dish_images set image_url='https://fixture.invalid/reactivated.webp';
      delete from private.helpeat_catalog_changes`)
    await json('private.helpeat_set_catalog_projection(true)')
    const reactivated = await check(null)
    assert.notEqual(reactivated.revision,reconciled.revision)
    assert.deepEqual(reactivated.catalog,await json('private.helpeat_add_review_ratings(private.helpeat_read_catalog())'))

    await db.exec('set role anon')
    await assert.rejects(()=>check(null),/permission denied/)
    await db.exec('reset role; set role authenticated')
    await assert.rejects(()=>json('private.helpeat_projected_catalog()'),/permission denied/)
    await assert.rejects(()=>json('public.helpeat_daily_prep_claim(0)'),/permission denied/)
    await db.query("select set_config('request.jwt.claims','{}',false)")
    await assert.rejects(()=>check(null),/HELPEAT_CATALOG_AUTH_REQUIRED/)
    if (benchmarkEnabled) console.log('Catalog benchmark',JSON.stringify(benchmark))
  } finally {
    await db.close()
  }
})
