import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { test } from 'node:test'
import viteConfig from '../vite.config.mjs'

test('the native bundle stays local and demo-only in the Pages production environment', async t => {
  t.mock.property(process, 'env', {
    VITE_HELPEAT_ENABLE_REAL: 'true',
    VITE_HELPEAT_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    VITE_HELPEAT_DAILY_MAP: 'true',
    VITE_HELPEAT_OUTING_MAP: 'true',
    VITE_HELPEAT_OUTING_V12: 'production-c',
  })
  const capacitor = JSON.parse(await readFile(new URL('../capacitor.config.json', import.meta.url), 'utf8'))
  const ios = viteConfig({ mode: 'ios' })
  assert.equal(basename(ios.build.outDir), capacitor.webDir)
  assert.equal(capacitor.server?.url, undefined)
  assert.equal(ios.base, './')
  assert.equal(ios.define.__HELPEAT_STATIC_DEMO__, true)
  assert.equal(JSON.parse(ios.define.__HELPEAT_REAL_CONFIG__), null)
  assert.equal(JSON.parse(ios.define.__HELPEAT_OUTING_V12__), null)

  const pages = viteConfig({ mode: 'production' })
  assert.notEqual(ios.build.outDir, pages.build.outDir)
  assert.equal(pages.base, '/helpeat/')
  assert.equal(JSON.parse(pages.define.__HELPEAT_REAL_CONFIG__).outingCatalogueC, true)
})

test('the simulator sync build accepts only a publishable key and always targets loopback', t => {
  const env = { VITE_HELPEAT_ENABLE_REAL: 'true', VITE_HELPEAT_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_pages' }
  t.mock.property(process, 'env', env)
  const build = () => viteConfig({ mode: 'ios-supabase-test' })
  assert.throws(build, /local publishable key/)
  env.HELPEAT_SIMULATOR_PUBLISHABLE_KEY = 'sb_secret_test'
  assert.throws(build, /local publishable key/)
  env.HELPEAT_SIMULATOR_PUBLISHABLE_KEY = 'sb_publishable_simulator'
  const ios = build()
  assert.equal(ios.base, './')
  assert.equal(basename(ios.build.outDir), 'dist-ios')
  assert.deepEqual(JSON.parse(ios.define.__HELPEAT_REAL_CONFIG__), {
    url: 'http://127.0.0.1:54321', key: env.HELPEAT_SIMULATOR_PUBLISHABLE_KEY,
  })
  assert.equal(JSON.parse(viteConfig({ mode: 'production' }).define.__HELPEAT_SIMULATOR_SYNC__), false)
})

test('Apple development uses an explicit test endpoint and key, independently of Pages', t => {
  const env = { HELPEAT_SIMULATOR_PUBLISHABLE_KEY: 'sb_publishable_test', VITE_HELPEAT_ENABLE_REAL: 'true' }
  t.mock.property(process, 'env', env)
  const build = () => viteConfig({ mode: 'ios-apple-dev' })
  assert.equal(JSON.parse(build().define.__HELPEAT_REAL_CONFIG__).url, 'http://127.0.0.1:54321')
  assert.equal(JSON.parse(build().define.__HELPEAT_SIMULATOR_SYNC__), false)
  env.HELPEAT_APPLE_TEST_URL = 'https://ihuztjkblywzjdruusdj.supabase.co'
  assert.throws(build, /development Supabase project/)
  env.HELPEAT_APPLE_TEST_URL = 'https://aaaaaaaaaaaaaaaaaaaa.supabase.co'
  assert.equal(JSON.parse(build().define.__HELPEAT_REAL_CONFIG__).appleDevelopment, true)
})
