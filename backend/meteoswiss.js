'use strict'

const { decodeOdim, buildProjection, renderPng } = require('./odim')

/*
 * MeteoSwiss open radar data (Open Government Data).
 * Collection: ch.meteoschweiz.ogd-radar-precip on data.geo.admin.ch
 * Product RZC ("PRECIP"): precipitation rate in mm/h, Swiss composite,
 * every 5 minutes, ODIM HDF5 on the LV95 grid.
 * Terms: free use, source must be cited as "Source: MeteoSwiss".
 */

const STAC_ITEM_URL = 'https://data.geo.admin.ch/api/stac/v1/collections/ch.meteoschweiz.ogd-radar-precip/items/'
const ATTRIBUTION = 'Source: MeteoSwiss'

/** Parses an RZC asset name such as "rzc263512350vl.001.h5" into a UTC Date. */
function parseRzcName(name) {
  const m = /^rzc(\d{2})(\d{3})(\d{2})(\d{2})\w*\.\d+\.h5$/i.exec(name)
  if (!m) {
    return null
  }
  const year = 2000 + Number(m[1])
  const dayOfYear = Number(m[2])
  return new Date(Date.UTC(year, 0, dayOfYear, Number(m[3]), Number(m[4])))
}

function itemIdForDate(date) {
  const y = date.getUTCFullYear()
  const mo = String(date.getUTCMonth() + 1).padStart(2, '0')
  const d = String(date.getUTCDate()).padStart(2, '0')
  return `${y}${mo}${d}-ch`
}

/** Extracts RZC frames (name, href, time) from a STAC item, sorted by time. */
function framesFromItem(item) {
  const frames = []
  for (const [name, asset] of Object.entries(item?.assets || {})) {
    const time = parseRzcName(name)
    if (time && asset?.href) {
      frames.push({ name, href: asset.href, time })
    }
  }
  return frames.sort((a, b) => a.time - b.time)
}

/**
 * Picks the newest frame and then steps back in the given interval.
 * Returns at most `count` frames, oldest first.
 */
function selectFrames(frames, count, intervalMinutes) {
  if (frames.length === 0 || count <= 0) {
    return []
  }
  const byTime = new Map(frames.map((f) => [f.time.getTime(), f]))
  const newest = frames[frames.length - 1]
  const result = []
  for (let i = 0; result.length < count && i < count * 3; i++) {
    const t = newest.time.getTime() - i * intervalMinutes * 60000
    const f = byTime.get(t)
    if (f) {
      result.push(f)
    }
  }
  return result.reverse()
}

class MeteoSwissSource {
  constructor({ fetchImpl = globalThis.fetch, log = console, maxCachedFrames = 40, imageWidth = 900 } = {}) {
    this.fetch = fetchImpl
    this.log = log
    this.maxCachedFrames = maxCachedFrames
    this.imageWidth = imageWidth
    this.images = new Map() // name -> { png, time }
    this.projection = null
  }

  async listFrames(now = new Date()) {
    const days = [now, new Date(now.getTime() - 86400000)]
    let frames = []
    for (const day of days) {
      const res = await this.fetch(STAC_ITEM_URL + itemIdForDate(day), {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(30000)
      })
      if (res.status === 404) {
        continue
      }
      if (!res.ok) {
        throw new Error(`STAC request failed: ${res.status} ${res.statusText}`)
      }
      frames = frames.concat(framesFromItem(await res.json()))
      if (frames.length >= 24) {
        break
      }
    }
    return frames.sort((a, b) => a.time - b.time)
  }

  /** Downloads a file; a stalled download is retried once. */
  async download(frame) {
    let lastError
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const res = await this.fetch(frame.href, { signal: AbortSignal.timeout(20000) })
        if (!res.ok) {
          throw new Error(`Download of ${frame.name} failed: ${res.status}`)
        }
        return Buffer.from(await res.arrayBuffer())
      } catch (err) {
        lastError = err
      }
    }
    throw lastError
  }

  async renderFrame(frame) {
    const cached = this.images.get(frame.name)
    if (cached) {
      return cached
    }
    const decoded = await decodeOdim(await this.download(frame))
    const key = `${decoded.grid.east0},${decoded.grid.north0},${decoded.grid.dx},${decoded.grid.dy},${decoded.width},${decoded.height},${this.imageWidth}`
    if (!this.projection || this.projection.key !== key) {
      this.projection = buildProjection(decoded, this.imageWidth)
    }
    const entry = { png: renderPng(decoded, this.projection), time: frame.time }
    this.images.set(frame.name, entry)
    while (this.images.size > this.maxCachedFrames) {
      this.images.delete(this.images.keys().next().value)
    }
    return entry
  }

  /**
   * Returns { frames: [{ time (unix s), name }], bounds, attribution }.
   * Frames that fail to download are skipped.
   */
  async getFrames(count, intervalMinutes) {
    const selected = selectFrames(await this.listFrames(), count, intervalMinutes)
    const frames = []
    for (const frame of selected) {
      try {
        await this.renderFrame(frame)
        frames.push({ time: Math.round(frame.time.getTime() / 1000), name: frame.name })
      } catch (err) {
        this.log.warn(`MMM-Rain-Map-OGD: skipping MeteoSwiss frame ${frame.name}: ${err.message}`)
      }
    }
    return { frames, bounds: this.projection?.bounds || null, attribution: ATTRIBUTION }
  }

  getImage(name) {
    return this.images.get(name)?.png || null
  }
}

module.exports = { MeteoSwissSource, parseRzcName, itemIdForDate, framesFromItem, selectFrames, ATTRIBUTION }
