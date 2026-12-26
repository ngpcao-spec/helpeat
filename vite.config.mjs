import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { googleTestPreview } from './supabase/auth-rollout/google-test-preview.mjs'

const root = fileURLToPath(new URL('./public/', import.meta.url))
const pwaAssets = ['manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'privacy.html']

export default defineConfig(({ mode }) => {
  const iosSyncTest = mode === 'ios-supabase-test'
  const appleDev = mode === 'ios-apple-dev'
  const native = mode === 'ios' || iosSyncTest || appleDev
  const testKey = process.env.HELPEAT_SIMULATOR_PUBLISHABLE_KEY
  if ((iosSyncTest || appleDev) && !/^sb_publishable_[\w-]+$/.test(testKey ?? '')) {
    throw new Error('The isolated simulator requires a local publishable key')
  }
  // Native builds never inherit Pages settings.
  const env = native ? {} : process.env
  const outDir = fileURLToPath(new URL(native ? './dist-ios/' : './dist/', import.meta.url))
  const realKey = env.VITE_HELPEAT_SUPABASE_PUBLISHABLE_KEY
  const realEnabled = env.VITE_HELPEAT_ENABLE_REAL === 'true'
  const outingV12 = env.VITE_HELPEAT_OUTING_V12
  const outingPilot = outingV12 === 'pilot'
  const outingCatalogueC = outingV12 === 'production-c'
  const googleTest = googleTestPreview(env)
  const outingMapPreview = env.VITE_HELPEAT_OUTING_MAP_PREVIEW === 'true'
  const mapValidation = outingMapPreview || env.VITE_HELPEAT_DAILY_MAP_PREVIEW === 'true'
  const dailyMap = mapValidation || (realEnabled && !outingPilot && env.VITE_HELPEAT_DAILY_MAP === 'true')
  const outingMap = outingMapPreview || (realEnabled && (outingCatalogueC || outingV12 === 'production')
    && env.VITE_HELPEAT_OUTING_MAP === 'true')
  const productionUrl = 'https://ihuztjkblywzjdruusdj.supabase.co'
  const appleUrl = process.env.HELPEAT_APPLE_TEST_URL || 'http://127.0.0.1:54321'
  if (appleDev && appleUrl !== 'http://127.0.0.1:54321'
      && (!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(appleUrl) || appleUrl === productionUrl)) {
    throw new Error('Select the loopback stack or a dedicated development Supabase project')
  }
  if ((realEnabled || mapValidation) && !/^sb_publishable_[\w-]+$/.test(realKey ?? '')) {
    throw new Error('A Supabase publishable key is required for an approved real-mode build')
  }
  if (outingPilot && (!realEnabled || googleTest)) throw new Error('The outing pilot requires a real Supabase build')
  if (mapValidation && (realEnabled || googleTest || outingV12)) {
    throw new Error('The map validation build must use only the read-only catalogue preview')
  }

  return {
    root,
    publicDir: false,
    envDir: false,
    base: native ? './' : outingMapPreview ? '/helpeat-openfreemap-validation/v2/'
      : mapValidation ? '/helpeat-openfreemap-validation/' : outingPilot ? '/helpeat/pilot-v12/' : '/helpeat/',
    server: googleTest?.listen,
    preview: outingV12 === 'local' ? { host: '127.0.0.1', proxy: {
      '/helpeat/api/outing-v12': 'http://127.0.0.1:4317',
    } } : googleTest?.listen,
    define: {
      __HELPEAT_STATIC_DEMO__: true,
      __HELPEAT_APPLE_DEV__: JSON.stringify(appleDev),
      __HELPEAT_SIMULATOR_SYNC__: JSON.stringify(iosSyncTest),
      __HELPEAT_DAILY_MAP__: JSON.stringify(dailyMap),
      __HELPEAT_OUTING_MAP__: JSON.stringify(outingMap),
      __HELPEAT_DAILY_MAP_PREVIEW__: JSON.stringify(mapValidation),
      __HELPEAT_OUTING_V12__: JSON.stringify(outingMapPreview || outingCatalogueC ? 'production'
        : ['local', 'pilot', 'production'].includes(outingV12) ? outingV12 : null),
      __HELPEAT_REAL_CONFIG__: JSON.stringify(appleDev ? { url: appleUrl, key: testKey, appleDevelopment: true } : iosSyncTest ? {
        url: 'http://127.0.0.1:54321', key: testKey,
      } : googleTest?.client ?? (realEnabled || mapValidation ? {
        url: productionUrl, key: realKey,
        ...(outingPilot ? { outingPilot: true, origin: 'https://ngpcao-spec.github.io' } : {}),
        ...(outingCatalogueC ? { outingCatalogueC: true } : {}),
      } : null)),
    },
    build: {
      outDir, emptyOutDir: true, assetsInlineLimit: 0,
      rolldownOptions: native ? { output: { codeSplitting: false } } : undefined,
    },
    plugins: [googleTest?.plugin, {
      name: 'helpeat-pwa',
      apply: 'build',
      async closeBundle() {
        await Promise.all(pwaAssets.map(file => copyFile(resolve(root, file), resolve(outDir, file))))
        if (native) return
        if (dailyMap || outingMap) {
          const licenses = resolve(outDir, 'licenses')
          await mkdir(licenses, { recursive: true })
          await copyFile(resolve(root, '../node_modules/maplibre-gl/LICENSE.txt'), resolve(licenses, 'MapLibre-GL-JS.txt'))
        }
        if (googleTest || outingPilot || mapValidation) {
          const file = resolve(outDir, 'manifest.webmanifest')
          const manifest = JSON.parse(await readFile(file, 'utf8'))
          const appName = manifest.name
          manifest.name = appName + (outingMapPreview ? ' · Bản đồ V2'
            : mapValidation ? ' · Bản đồ thử' : outingPilot ? ' · Light V12' : ' · Validation')
          manifest.short_name = appName + (outingMapPreview ? ' V2'
            : mapValidation ? ' · Carte' : outingPilot ? ' V12' : ' Test')
          if (outingMapPreview) manifest.start_url = './#outing'
          else if (!mapValidation) manifest.start_url = outingPilot ? './' : './?mode=real#today'
          await writeFile(file, JSON.stringify(manifest, null, 2))
        }
        if (realEnabled && !outingPilot) {
          // Existing installed pilot shortcuts retain their manifest identity and private session.
          const manifest = JSON.parse(await readFile(resolve(outDir, 'manifest.webmanifest'), 'utf8'))
          manifest.id = './?mode=pilot'
          await writeFile(resolve(outDir, 'manifest-pilot.webmanifest'), JSON.stringify(manifest, null, 2))
        }
        const files = (await readdir(outDir, { recursive: true, withFileTypes: true }))
          .filter(entry => entry.isFile() && !['index.html', 'sw.js'].includes(entry.name))
          .map(entry => relative(outDir, resolve(entry.parentPath, entry.name)).split(sep).join('/'))
          .sort()
        const source = await readFile(resolve(root, 'sw.js'), 'utf8')
        const template = outingPilot || mapValidation ? source.split("self.addEventListener('push',")[0] : source
        const digest = createHash('sha256').update(template)
        for (const file of files) digest.update(await readFile(resolve(outDir, file)))
        const html = await readFile(resolve(outDir, 'index.html'))
        const release = digest.update(html).digest('hex').slice(0, 16)
        await writeFile(resolve(outDir, 'app-shell-' + release + '.html'), html)
        const worker = template.replace("const release = 'source'", "const release = '" + release + "'")
          .replace(/const assetFiles = \[[\s\S]*?\]\r?\n/,
            'const assetFiles = ' + JSON.stringify(files.filter(file => !file.endsWith('.mp4')
              && !file.startsWith('licenses/') && !/^assets\/(?:daily-map-|maplibre-gl-)(?!validation-)/.test(file))) + '\n')
          .replace(/const mediaFiles = \[[\s\S]*?\]\r?\n/,
            'const mediaFiles = ' + JSON.stringify(files.filter(file => file.endsWith('.mp4'))) + '\n')
        await writeFile(resolve(outDir, 'sw.js'), worker)
      },
    }],
  }
})
