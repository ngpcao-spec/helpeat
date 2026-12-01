import { dailyRecommendationLimit, dailyRecommendationVersion, homeCatalog, inArea } from '../../../public/catalog.mjs'
import { compactProviderRequest } from './compact-request.mjs'
import { prepareRecommendationContext, prompt } from './recommendation.mjs'

export function serviceMinute(time) {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
}

export function validityWindow(catalog, zone, coordinates, serviceTime) {
  const day = new Date(serviceTime.date + 'T00:00:00Z').getUTCDay()
  const minute = serviceMinute(serviceTime.time)
  let validFrom = 0, validUntil = 1440
  for (const venue of inArea(homeCatalog(catalog), zone, coordinates)) {
    for (const entry of venue.hours) {
      const offset = entry.day === day ? 0 : entry.day === (day + 6) % 7 ? 1440 : null
      if (offset === null || entry.status !== 'parsed') continue
      for (const { start, end } of entry.intervals) {
        for (const change of [start - offset, end - offset]) {
          if (change <= minute) validFrom = Math.max(validFrom, change)
          else validUntil = Math.min(validUntil, change)
        }
      }
    }
  }
  return { validFrom, validUntil }
}

export async function dailyCacheKey(context, addresses, effort) {
  const key = { cacheVersion: dailyRecommendationVersion, prompt, settings: { model: 'gpt-5.5', effort }, context,
    primaryRestaurants: [...addresses], recommendationLimit: dailyRecommendationLimit }
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(key)))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

export async function buildPreselection(input, settings, catalogueDigest, historyDigest) {
  const { context, restaurantIdsByDish, restaurantHoursByDish } = prepareRecommendationContext(input)
  if (!context.candidates.length) return null
  const compact = compactProviderRequest(context, restaurantIdsByDish, settings)
  return {
    version: dailyRecommendationVersion, today: input.today, model: settings.model, effort: settings.effort,
    ...validityWindow(input.catalog, input.zone, input.coordinates, input.serviceTime), catalogueDigest, historyDigest,
    hash: await dailyCacheKey(context, restaurantIdsByDish, settings.effort),
    candidates: context.candidates.map(({ dish_id }) => ({ dish_id })),
    restaurantIds: [...restaurantIdsByDish], restaurantHours: [...restaurantHoursByDish],
    compact: { body: compact.body, candidates: compact.candidates.map(({ dish_id }) => ({ dish_id })),
      dishIds: [...compact.dishIds] },
  }
}
