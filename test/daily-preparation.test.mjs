import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { dailyRecommendationVersion } from '../public/catalog.mjs'
import { mealServiceTime } from '../public/time.mjs'
import { createHandler } from '../supabase/functions/helpeat-daily/index.mjs'
import { createPreparer } from '../supabase/functions/helpeat-daily-prepare/index.mjs'
import { buildPreselection, buildPreselectionWindows, validityWindow } from '../supabase/functions/helpeat-daily/preparation.mjs'

const user = 'aaaaaaaa-0000-4000-8000-000000000001'
const other = 'aaaaaaaa-0000-4000-8000-000000000002'
const run = 'aaaaaaaa-0000-4000-8000-000000000003'
const target = { date:'2026-12-01', meal:'breakfast' }
const now = () => new Date('2026-12-01T00:30:00Z')
const settings = { model:'gpt-6.1-terra', effort:'low' }
const location = { zone:'Khánh Hòa', coordinates:null }
const catalog = { source:'HOME Reviews',version:1, restaurants:[{
  id:'venue',name:'Quán thử',zone:location.zone,venueType:'street_food',
  hours:[{day:2,status:'parsed',intervals:[{start:360,end:540}]}],
  dishes:Array.from({length:13},(_,id)=>({id:'d-'+id,name:'Món '+id,enabled:true})),
}] }
const habits = { dishes:[], byMeal:{}, recent:[] }
const source = { ...location, catalog, target, today:target.date, locale:'vi', habits, meals:[],
  serviceTime:mealServiceTime(target,now()) }

test('prepares across opening boundaries and never reuses an address after closing', async () => {
  const menu = structuredClone(catalog)
  menu.restaurants[0].hours[0].intervals = [{start:360,end:370}]
  menu.restaurants.push({...structuredClone(menu.restaurants[0]), id:'venue-later',
    hours:[{day:2,status:'parsed',intervals:[{start:370,end:470}]}]})
  const scheduled = '2026-11-30T23:00:00Z'
  const input = {...source,catalog:menu,serviceTime:mealServiceTime(target,new Date(scheduled))}
  const prepared = await buildPreselectionWindows(input,settings,'revision','history',scheduled,'2026-12-01T01:00:00Z')
  assert.deepEqual(prepared.windows.map(w=>[w.validFrom,w.validUntil,w.restaurantIds[0][1][0]]),
    [[360,370,'venue'],[370,470,'venue-later']])
  assert.notEqual(prepared.windows[0].hash,prepared.windows[1].hash)
})

test('preparer uses the signed Cron input and never calls a provider', async () => {
  const endpoints = []
  const preparer = createPreparer(name=>({
    HELPEAT_PUSH_CRON_TOKEN:'local-test-only', SUPABASE_URL:'https://supabase.test',
    SUPABASE_SERVICE_ROLE_KEY:'mock-service',
  })[name], async (url, options) => {
    const path = new URL(url)
    assert.equal(path.host,'supabase.test')
    const name = path.pathname.split('/').at(-1)
    endpoints.push(name)
    if(name==='helpeat_daily_prep_claim')return Response.json({catalog,catalogueDigest:'current',jobs:[{
      ...target,id:run,scheduledAt:now().toISOString(),location,locale:'vi',today:target.date,meals:[],historyDigest:'history',habits,settings,
    }]})
    assert.equal(name,'helpeat_daily_prep_save')
    const {p_id,p_prepared}=JSON.parse(options.body)
    assert.equal(p_id,run)
    assert.equal(p_prepared.compact.body.reasoning.effort,'low')
    assert.equal(JSON.parse(p_prepared.compact.body.input).requested_count,10)
    assert.equal(p_prepared.validUntil,540)
    return Response.json(true)
  },now)
  const seconds=String(Math.floor(+now()/1000))
  const sign=prefix=>createHmac('sha256','local-test-only').update(prefix+seconds).digest('hex')
  const request=signature=>new Request('https://edge.test',{method:'POST',headers:{
    'x-helpeat-prepare-time':seconds,'x-helpeat-prepare-signature':signature,
  }})
  assert.equal((await preparer(request(sign('helpeat-meal-notifications:')))).status,401)
  assert.deepEqual(endpoints,[])
  assert.deepEqual(await (await preparer(request(sign('helpeat-daily-prepare:')))).json(),{claimed:1,prepared:1})
  assert.deepEqual(endpoints,['helpeat_daily_prep_claim','helpeat_daily_prep_save'])
  assert.deepEqual(validityWindow(catalog,location.zone,null,{date:target.date,time:'09:00'}),
    {validFrom:540,validUntil:1440})
})

test('a warm generation uses the exact cold payload and cache hash, then the AI cache takes precedence', async () => {
  const prepared=await buildPreselection(source,settings,'current','history')
  let usePreparation=false, cached=null
  const payloads=[], stat=[], hashes=[], dataReads=[]
  const handler=createHandler(name=>({
    SUPABASE_URL:'https://supabase.test',SUPABASE_ANON_KEY:'mock-anon',
    SUPABASE_SERVICE_ROLE_KEY:'mock-service',OPENAI_API_KEY:'mock-provider',
  })[name],async (url,options)=>{
    const path=new URL(url).pathname
    const arg=options.body && JSON.parse(options.body)
    if(path==='/auth/v1/user')return Response.json({id:user})
    const name=path.split('/').at(-1)
    if(name==='helpeat_google_user')return Response.json(user)
    if(name==='helpeat_daily_ai_config')return Response.json(settings)
    if(name==='helpeat_daily_prepared')return Response.json(usePreparation?{prepared,catalogueMs:10,historyMs:1,validationMs:12}:null)
    if(name==='helpeat_catalog_state')return new Response(null,{status:404})
    if(['helpeat_catalog','helpeat_habits','helpeat_meals'].includes(name)){
      dataReads.push(name)
      return Response.json({helpeat_catalog:catalog,helpeat_habits:habits,helpeat_meals:[]}[name])
    }
    if(name==='helpeat_daily_ai_reserve_for_format'){
      hashes.push(arg.p_hash)
      return Response.json(cached?{state:'success',id:run,result:cached}:{state:'reserved',id:run,excluded:[],format_version:'compact_v1'})
    }
    if(name==='helpeat_daily_ai_finish'){cached=arg.p_result;return Response.json(true)}
    if(name==='helpeat_daily_record_timings'){stat.push(arg.p_timings);return new Response(null,{status:204})}
    assert.equal(path,'/v1/responses')
    payloads.push(arg)
    const candidates=JSON.parse(arg.input).candidates
    return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({
      recommendations:candidates.slice(0,10).map(dish=>({dish_id:dish.dish_id,reason:'Un choix pour ce repas.'})),
    })}]}]})
  },now)
  const request=()=>new Request('https://edge.test',{method:'POST',headers:{authorization:'Bearer mock'},body:JSON.stringify({
    ...target,...location,recommendationVersion:dailyRecommendationVersion,
  })})
  const cold=await (await handler(request())).json()
  assert.equal(cold.recommendations.length,10)
  assert.equal(dataReads.length,3)
  usePreparation=true
  cached=null
  const warm=await (await handler(request())).json()
  assert.deepEqual(warm,cold)
  assert.deepEqual(payloads[1],payloads[0])
  assert.equal(hashes[1],hashes[0])
  assert.equal(dataReads.length,3)
  assert.equal(stat[0].preparedUsed,false)
  assert.equal(stat[1].preparedUsed,true)
  assert.equal(stat[1].selectionMs,0)
  assert.ok(['authMs','catalogueMs','historyMs','preparedLookupMs','preparedValidationMs','aiMs','saveMs','totalMs']
    .every(key=>Number.isFinite(stat[1][key])))
  assert.deepEqual(await (await handler(request())).json(),warm)
  assert.equal(payloads.length,2)
})

test('SQL schedules only recent accounts, validates revisions and removes preparations on erasure', async () => {
  const db=new PGlite()
  try{
    await db.exec(`create schema private; create schema auth; create role anon;create role authenticated;create role service_role;
      create table auth.users(id uuid primary key); create table auth.identities(user_id uuid,provider text);
      create table private.helpeat_daily_ai_runs(id uuid,state text,user_id uuid);
      create table private.helpeat_erasure_guard(subject_hash text, until_at timestamptz);
      create table public.helpeat_profiles(user_id uuid,locale text,zone text);
      create table public.helpeat_notification_settings(user_id uuid,breakfast time,lunch time,dinner time);
      create table public.helpeat_meals(id uuid,user_id uuid,meal_date date,meal_slot text,status text);
      create table public.helpeat_meal_items(meal_id uuid,user_id uuid,position integer,name text);
      create table private.sample_catalog(payload jsonb);
      create function public.helpeat_daily_ai_config(uuid) returns jsonb language sql as
        'select ''{"model":"gpt-6.1-terra","effort":"low"}''::jsonb';
      create function public.helpeat_catalog() returns jsonb language sql as 'select payload from private.sample_catalog';
      create function public.helpeat_habits() returns jsonb language sql as 'select ''{}''::jsonb';
      create function private.helpeat_erase_own_data() returns void language plpgsql as $$
        declare owner_id uuid:=current_setting('test.erase_user')::uuid;
        begin delete from private.helpeat_daily_ai_runs where user_id = owner_id; end
      $$;`)
    await db.exec(await readFile(new URL('../supabase/migrations/20261201101521_helpeat_daily_preparation.sql',import.meta.url),'utf8'))
    await db.query('insert into auth.users values ($1),($2)',[user,other])
    await db.query("insert into auth.identities values ($1,'google'),($2,'google')",[user,other])
    await db.query('insert into private.sample_catalog values($1)',[catalog])
    await db.query(`insert into private.helpeat_daily_activity values
      ($1,'2026-11-30 19:00Z',$3,'vi'),($2,'2026-11-20 19:00Z',$3,'vi')`,[user,other,location])
    const due=async timestamp=>(await db.query('select * from private.helpeat_daily_prep_due($1)',[timestamp])).rows
    assert.deepEqual((await due('2026-11-30 22:55Z')).map(job=>[job.user_id,job.meal]),[[user,'breakfast']])
    assert.deepEqual((await due('2026-12-01 02:55Z')).map(job=>job.meal),['lunch'])
    assert.deepEqual((await due('2026-12-01 09:25Z')).map(job=>job.meal),['dinner'])
    await db.query("insert into public.helpeat_notification_settings values($1,'07:15','10:00','16:30')",[user])
    assert.deepEqual(await due('2026-11-30 22:55Z'),[])
    assert.deepEqual((await due('2026-12-01 00:10Z')).map(job=>job.meal),['breakfast'])
    assert.equal((await db.query("select has_function_privilege('authenticated','public.helpeat_daily_prep_claim(bigint)','EXECUTE') allowed")).rows[0].allowed,false)
    const today=(await db.query("select (now() at time zone 'Asia/Ho_Chi_Minh')::date::text as d")).rows[0].d
    await db.query(`insert into private.helpeat_daily_preparations(user_id,meal_date,meal,scheduled_at,expires_at,location,locale,prepared)
      values($1,$2,'breakfast',($2::date+time '07:15') at time zone 'Asia/Ho_Chi_Minh',now()+interval '30 minutes',$3,'vi',
      jsonb_build_object('today',$2::text,'version',$4::text,'validFrom',420,'validUntil',540,
       'catalogueDigest',private.helpeat_daily_digest((select payload from private.sample_catalog)),
       'historyDigest',private.helpeat_daily_digest('[]'::jsonb)))`,[user,today,location,dailyRecommendationVersion])
    const get=async (id=user,minute=450,place=location,locale='vi')=>(await db.query(
      "select public.helpeat_daily_prepared($1,$2,'breakfast',$3,$4,$5,$6,false) as data",
      [id,today,place,locale,minute,dailyRecommendationVersion])).rows[0].data
    assert.ok((await get()).prepared)
    assert.equal(await get(other),null)
    assert.equal(await get(user,540),null)
    assert.equal(await get(user,450,{zone:'Hà Nội',coordinates:null}),null)
    assert.equal(await get(user,450,location,'fr'),null)
    await db.query('update private.sample_catalog set payload=$1',[{...catalog,restaurants:[]}])
    assert.deepEqual((await get()).catalog.restaurants,[])
    await db.query('update private.sample_catalog set payload=$1',[catalog])
    await db.query("insert into public.helpeat_meals values($1,$2,$3,'breakfast','confirmed')",[run,user,today])
    const invalidated=await get()
    assert.equal(invalidated.prepared,undefined)
    assert.equal(invalidated.meals.length,1)
    await db.query("select set_config('test.erase_user',$1,false)",[user])
    await db.exec('select private.helpeat_erase_own_data()')
    assert.equal((await db.query('select count(*)::int as n from private.helpeat_daily_preparations')).rows[0].n,0)
    await db.query(`insert into public.helpeat_notification_settings
      values($1, date_trunc('minute',(now()+interval '5 minutes') at time zone 'Asia/Ho_Chi_Minh')::time,
        '10:00','16:30') on conflict do nothing`,[other])
    const tick=(await db.query('select floor(extract(epoch from now()))::bigint as n')).rows[0].n
    const claim=async ()=>(await db.query('select public.helpeat_daily_prep_claim($1) as result',[tick])).rows[0].result
    const first=await claim()
    assert.ok(first.jobs.some(job=>job.meal==='breakfast'))
    assert.deepEqual((await claim()).jobs,[])
  }finally{await db.close()}
})
