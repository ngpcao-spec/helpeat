import { sendNotification } from 'npm:web-push@4.0.0'
import { createHandler } from './notifications.mjs'

Deno.serve(createHandler((key: string) => Deno.env.get(key), sendNotification))
