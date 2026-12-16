import { isDate, vietnamTime } from './time.mjs'

const mealTimes = { breakfast: '07:00', lunch: '12:00', dinner: '19:00' }
export const outingMoments = [...Object.keys(mealTimes), 'now', 'custom']

export function defaultOutingVisit(now = new Date()) {
  const { date, time } = vietnamTime(now)
  if (time >= '21:30') {
    return { date: vietnamTime(new Date(+now + 86_400_000)).date, moment: 'lunch', time: '' }
  }
  const moment = Object.keys(mealTimes).find(meal => time <= mealTimes[meal]) ?? 'now'
  return { date, moment, time: '' }
}

export function outingVisit({ date, moment, time }, now = new Date()) {
  const local = vietnamTime(now)
  const day = moment === 'now' ? local.date : date
  const hour = moment === 'now' ? local.time : mealTimes[moment] ?? time
  if (!outingMoments.includes(moment) || !isDate(day) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(hour ?? '')) return null
  const visitDateTime = day + 'T' + hour
  if (visitDateTime < local.date + 'T' + local.time) return null
  return { date: day, time: hour, visitDateTime }
}

export function outingDateLabel(date, locale) {
  if (!isDate(date)) return ''
  return new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric',
  }).format(new Date(date))
}

export function outingVisitLabel(visitDateTime, locale) {
  return new Intl.DateTimeFormat(locale, {
    timeZone: 'Asia/Ho_Chi_Minh', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(new Date(visitDateTime + '+07:00'))
}
