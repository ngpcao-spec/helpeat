import { dailyRecommendationLimit, dailyRecommendationVersion, homeCatalog, inArea } from '../../../public/catalog.mjs'
import { mealServiceTime, vietnamTime } from '../../../public/time.mjs'
import { compactProviderRequest } from './compact-request.mjs'
import { prepareRecommendationContext, prompt } from './recommendation.mjs'

export const dailyPreparationVersion = dailyRecommendationVersion + '-main-dishes-v1'

export function serviceMinute(time) {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
}

export function validityWindow(catalog, zone, coordinates, serviceTime) {
  const boundaries = openingBoundaries(catalog, zone, coordinates, serviceTime.date)
  const minute = serviceMinute(serviceTime.time)
  return { validFrom: boundaries.findLast(change => change <= minute), validUntil: boundaries.find(change => change > minute) }
}

function openingBoundaries(catalog, zone, coordinates, date) {
  const day = new Date(date + 'T00:00:00Z').getUTCDay()
  const boundaries = new Set([0, 1440])
  for (const venue of inArea(homeCatalog(catalog), zone, coordinates)) {
    for (const entry of venue.hours) {
      const offset = entry.day === day ? 0 : entry.day === (day + 6) % 7 ? 1440 : null
      if (offset === null || entry.status !== 'parsed') continue
      for (const { start, end } of entry.intervals) {
        for (const change of [start - offset, end - offset]) {
          if (change > 0 && change < 1440) boundaries.add(change)
        }
      }
    }
  }
  return [...boundaries].sort((a, b) => a - b)
}

export async function dailyCacheKey(context, addresses, effort) {
  const key = { cacheVersion: dailyRecommendationVersion, prompt, settings: { model: 'gpt-5.5', effort }, context,
    primaryRestaurants: [...addresses], recommendationLimit: dailyRecommendationLimit }
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(key)))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

export async function buildPreselection(input, settings, catalogueDigest, historyDigest) {
  const window = validityWindow(input.catalog, input.zone, input.coordinates, input.serviceTime)
  const selection = await prepareWindow(input, settings, window)
  return selection && {
    version: dailyPreparationVersion, today: input.today, model: settings.model, effort: settings.effort,
    catalogueDigest, historyDigest, ...selection,
  }
}

export async function buildPreselectionWindows(input, settings, catalogueDigest, historyDigest, scheduledAt, expiresAt) {
  const start = serviceMinute(input.serviceTime.time)
  const expires = vietnamTime(new Date(expiresAt))
  const end = expires.date === input.target.date ? serviceMinute(expires.time) : 1440
  const boundaries = openingBoundaries(input.catalog, input.zone, input.coordinates, input.target.date)
  const starts = [start, ...boundaries.filter(change => change > start && change < end)].slice(0, 12)
  const scheduled = vietnamTime(new Date(scheduledAt))
  const windows = []
  for (const from of starts) {
    if (from >= end) break
    const until = Math.min(end, boundaries.find(change => change > from))
    const minutesAfterSchedule = from - serviceMinute(scheduled.time)
    const instant = new Date(Date.parse(scheduledAt) + minutesAfterSchedule * 60_000)
    const serviceTime = mealServiceTime(input.target, instant)
    const selection = await prepareWindow({ ...input, serviceTime }, settings, { validFrom: from, validUntil: until })
    if (!selection) continue
    const previous = windows.at(-1)
    if (previous?.hash === selection.hash && previous.validUntil === from) previous.validUntil = until
    else windows.push(selection)
  }
  return windows.length ? { version: dailyPreparationVersion, today: input.today, model: settings.model,
    effort: settings.effort, catalogueDigest, historyDigest, windows } : null
}

async function prepareWindow(input, settings, window) {
  const { context, restaurantIdsByDish, restaurantHoursByDish } = prepareRecommendationContext(input)
  if (!context.candidates.length) return null
  const compact = compactProviderRequest(context, restaurantIdsByDish, settings)
  return {
    ...window,
    hash: await dailyCacheKey(context, restaurantIdsByDish, settings.effort),
    candidates: context.candidates.map(({ dish_id }) => ({ dish_id })),
    restaurantIds: [...restaurantIdsByDish], restaurantHours: [...restaurantHoursByDish],
    compact: { body: compact.body, candidates: compact.candidates.map(({ dish_id }) => ({ dish_id })),
      dishIds: [...compact.dishIds] },
  }
}
