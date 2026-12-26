import { createClient } from '@supabase/supabase-js'

// Included only in the ios-supabase-test bundle. The native simulator harness
// consumes a one-time fixture from the fresh app's private data container.
export async function simulatorClient(config) {
  const credentials = globalThis.helpeatTestIdentity
  delete globalThis.helpeatTestIdentity
  if (location.protocol !== 'capacitor:' || location.hostname !== 'localhost'
      || config.url !== 'http://127.0.0.1:54321' || !credentials) {
    throw new Error('signInRequired')
  }
  const client = createClient(config.url, config.key, {
    auth: { persistSession: credentials.simulateApple === true, detectSessionInUrl: false, autoRefreshToken: false },
  })
  const login = async () => {
    const { email, password } = credentials
    const signed = await client.auth.signInWithPassword({ email, password })
    if (signed.error || !signed.data.session) throw new Error('signInRequired')
  }
  if (credentials.simulateApple === true) return { client, login }
  await login()
  return { client }
}
