import fs from 'node:fs'

const MB = 1_000_000
export const DEFAULT_RESERVE = 1_000 * MB
export const DEFAULT_LOW_WATER = 500 * MB
export const DEFAULT_RATES = {
  Web: 2 * MB,
  Dashboard: 2 * MB,
  Android: 12 * MB,
  iOS: 12 * MB,
  Mobile: 12 * MB
}

const size = bytes =>
  bytes >= 1000 * MB ? (bytes / (1000 * MB)).toFixed(2) + ' GB' : Math.ceil(bytes / MB) + ' MB'

export function freeBytesAt(dir) {
  const stat = fs.statfsSync(dir)
  return stat.bavail * stat.bsize
}

export function createStorage({
  dataDir,
  starters = [],
  defaultSurface = 'Web',
  rates = DEFAULT_RATES,
  reserve = DEFAULT_RESERVE,
  lowWater = DEFAULT_LOW_WATER,
  maxMinutesLimit = 180
} = {}) {
  const perMinute = surface => rates[surface] ?? rates[defaultSurface] ?? 2 * MB

  function storagePlan(people, minutes, available = freeBytesAt(dataDir)) {
    if (
      !Number.isSafeInteger(people) ||
      people < 1 ||
      !Number.isInteger(minutes) ||
      minutes < 1 ||
      minutes > maxMinutesLimit
    ) {
      throw Error(`Choose at least one person and 1–${maxMinutesLimit} minutes`)
    }
    // Count extra residents without constructing identities or starting any sessions.
    const included = starters.slice(0, people)
    const rate = included.reduce(
      (sum, p) => sum + perMinute(p.surface || defaultSurface),
      (people - included.length) * perMinute(defaultSurface)
    )
    const setup = people * 10 * MB
    const estimated = setup + minutes * rate
    const required = estimated + reserve
    const fits = required <= available
    const maxMinutes = Math.max(0, Math.min(maxMinutesLimit, Math.floor((available - reserve - setup) / rate)))
    const summary = `${size(estimated)} estimated + ${size(reserve)} reserve · ${size(available)} free`
    const message = fits
      ? summary
      : `Insufficient disk space. ${size(required)} required including the reserve, ${size(available)} free. ` +
        (maxMinutes ? `Up to ${maxMinutes} min fit with this population. ` : '') +
        `Free ${size(required - available)} to keep these settings.`
    return { estimated, reserve, required, available, fits, maxMinutes, message }
  }

  function checkCaptureSpace(available = freeBytesAt(dataDir)) {
    if (available < lowWater) {
      throw Error(`Capture stopped with ${size(available)} free to preserve space for saving clips.`)
    }
  }

  return { storagePlan, checkCaptureSpace }
}
