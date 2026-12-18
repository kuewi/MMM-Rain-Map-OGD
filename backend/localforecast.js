'use strict'

/*
 * MeteoSwiss local forecasts (Open Government Data).
 * Collection: ch.meteoschweiz.ogd-local-forecasting on data.geo.admin.ch
 * Point forecasts for about 6'000 points (postal codes, stations, mountain
 * points), new run every hour. The first hours include the nowcasting.
 * Files: one CSV per run and parameter with all points, Latin-1, ";" separated,
 * time as YYYYMMDDHHMM in UTC. Hourly sums are valid for the hour that ends
 * at the time stamp.
 * Terms: free use, source must be cited as "Source: MeteoSwiss".
 */

const COLLECTION = 'ch.meteoschweiz.ogd-local-forecasting'
const STAC_ITEM_URL = `https://data.geo.admin.ch/api/stac/v1/collections/${COLLECTION}/items/`
const META_POINT_URL = `https://data.geo.admin.ch/${COLLECTION}/ogd-local-forecasting_meta_point.csv`
const ATTRIBUTION = 'Source: MeteoSwiss'

const PARAM_SUM = 'rre150h0'
const PARAM_Q10 = 'rreq10h0'
const PARAM_Q90 = 'rreq90h0'

function itemIdForDate(date) {
  const y = date.getUTCFullYear()
  const mo = String(date.getUTCMonth() + 1).padStart(2, '0')
  const d = String(date.getUTCDate()).padStart(2, '0')
  return `${y}${mo}${d}-ch`
}

/** "202612181500" (UTC) -> milliseconds */
function parseStamp(stamp) {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(String(stamp).trim())
  if (!m) {
    return null
  }
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]))
}

/**
 * Finds the newest run that has all wanted parameters.
 * Asset names look like "vnut12.lssw.202612181500.rre150h0.csv".
 * Returns { run, urls: { param: href } } or null.
 */
function latestRunFromItem(item, params) {
  const runs = new Map()
  for (const [name, asset] of Object.entries(item?.assets || {})) {
    const m = /\.(\d{12})\.(\w+)\.csv$/i.exec(name)
    if (!m || !asset?.href || !params.includes(m[2])) {
      continue
    }
    if (!runs.has(m[1])) {
      runs.set(m[1], {})
    }
    runs.get(m[1])[m[2]] = asset.href
  }
  const complete = [...runs.entries()]
    .filter(([, urls]) => params.every((p) => urls[p]))
    .sort(([a], [b]) => (a < b ? 1 : -1))
  if (complete.length === 0) {
    return null
  }
  return { run: complete[0][0], urls: complete[0][1] }
}

/** Splits one CSV line with ";" and strips quotes. */
function splitLine(line) {
  return line.split(';').map((v) => v.trim().replace(/^"(.*)"$/, '$1'))
}

/** Parses the point metadata CSV text into objects keyed by column name. */
function parsePointTable(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '')
  if (lines.length === 0) {
    return []
  }
  const header = splitLine(lines[0])
  return lines.slice(1).map((line) => {
    const cells = splitLine(line)
    const row = {}
    header.forEach((h, i) => {
      row[h] = cells[i]
    })
    return row
  })
}

/**
 * Picks one point from the metadata.
 * - pointId (+ pointTypeId, default 2 = postal code) wins if given
 * - otherwise postalCode, optionally narrowed by pointName
 */
function findPoint(rows, { pointId, pointTypeId, postalCode, pointName } = {}) {
  if (pointId !== undefined && pointId !== null && pointId !== '') {
    const type = String(pointTypeId ?? 2)
    return rows.find((r) => String(r.point_id) === String(pointId) && String(r.point_type_id) === type) || null
  }
  if (postalCode !== undefined && postalCode !== null && postalCode !== '') {
    const matches = rows.filter((r) => String(r.point_type_id) === '2' && String(r.postal_code) === String(postalCode))
    if (pointName) {
      const wanted = String(pointName).toLowerCase()
      const named = matches.find((r) =>
        String(r.point_name || '')
          .toLowerCase()
          .includes(wanted)
      )
      if (named) {
        return named
      }
    }
    return matches[0] || null
  }
  return null
}

/**
 * Reads the CSV stream line by line and keeps the rows of one point.
 * The rows of one point are expected to be contiguous; once they end, the
 * download is stopped so the rest of the file (up to ~30 MB) is not loaded.
 * Returns [{ time, value }] sorted by time.
 */
async function readPointRows(chunks, param, point, stop) {
  const decoder = new TextDecoder('latin1')
  let buffer = ''
  let header = null
  let idx = null
  let seen = false
  let done = false
  const rows = []

  const handle = (line) => {
    if (line.trim() === '') {
      return
    }
    const cells = splitLine(line)
    if (!header) {
      header = cells
      const lower = header.map((h) => h.toLowerCase())
      idx = {
        id: lower.indexOf('point_id'),
        type: lower.indexOf('point_type_id'),
        time: lower.findIndex((h) => h === 'date' || h === 'time' || h.includes('date') || h.includes('time')),
        value: lower.indexOf(param.toLowerCase())
      }
      if (idx.id < 0 || idx.type < 0 || idx.time < 0 || idx.value < 0) {
        throw new Error(`unexpected columns in ${param}: ${header.join(';')}`)
      }
      return
    }
    const match = cells[idx.id] === String(point.point_id) && cells[idx.type] === String(point.point_type_id)
    if (match) {
      seen = true
      const time = parseStamp(cells[idx.time])
      const value = Number.parseFloat(String(cells[idx.value]).replace(',', '.'))
      if (time !== null) {
        rows.push({ time, value: Number.isFinite(value) ? value : null })
      }
    } else if (seen) {
      done = true
    }
  }

  for await (const chunk of chunks) {
    buffer += decoder.decode(chunk, { stream: true })
    let nl
    while ((nl = buffer.indexOf('\n')) >= 0) {
      handle(buffer.slice(0, nl))
      buffer = buffer.slice(nl + 1)
      if (done) {
        break
      }
    }
    if (done) {
      break
    }
  }
  if (done) {
    try {
      stop()
    } catch {
      // the download is no longer needed
    }
  } else {
    buffer += decoder.decode()
    handle(buffer)
  }
  return rows.sort((a, b) => a.time - b.time)
}

/**
 * Builds the hourly bars from now on.
 * Each bar covers the hour that ends at `end`; the first bar is the hour
 * that is running now.
 */
function buildBars(series, hours, now = Date.now()) {
  const byTime = new Map()
  for (const [key, rows] of Object.entries(series)) {
    for (const r of rows) {
      if (!byTime.has(r.time)) {
        byTime.set(r.time, { end: r.time })
      }
      byTime.get(r.time)[key] = r.value
    }
  }
  return [...byTime.values()]
    .filter((b) => b.end > now)
    .sort((a, b) => a.end - b.end)
    .slice(0, Math.max(1, hours))
    .map((b) => ({
      start: b.end - 3600000,
      end: b.end,
      mm: b.sum ?? null,
      q10: b.q10 ?? null,
      q90: b.q90 ?? null
    }))
}

class LocalForecastSource {
  constructor({ fetchImpl = globalThis.fetch, log = console } = {}) {
    this.fetch = fetchImpl
    this.log = log
    this.points = null
    this.pointsLoadedAt = 0
    this.cache = new Map() // key -> { run, result }
  }

  async fetchWithTimeout(url, ms, signal) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), ms)
    const onAbort = () => controller.abort()
    signal?.addEventListener('abort', onAbort)
    try {
      const res = await this.fetch(url, { signal: controller.signal })
      return { res, controller, timer, cleanup: () => signal?.removeEventListener('abort', onAbort) }
    } catch (err) {
      clearTimeout(timer)
      throw err
    }
  }

  async loadPoints(now = Date.now()) {
    if (this.points && now - this.pointsLoadedAt < 86400000) {
      return this.points
    }
    const { res, timer, cleanup } = await this.fetchWithTimeout(META_POINT_URL, 30000)
    try {
      if (!res.ok) {
        throw new Error(`point list HTTP ${res.status}`)
      }
      const buf = new Uint8Array(await res.arrayBuffer())
      this.points = parsePointTable(new TextDecoder('latin1').decode(buf))
      this.pointsLoadedAt = now
      return this.points
    } finally {
      clearTimeout(timer)
      cleanup()
    }
  }

  async latestRun(params, now = new Date()) {
    for (const day of [now, new Date(now.getTime() - 86400000)]) {
      const { res, timer, cleanup } = await this.fetchWithTimeout(STAC_ITEM_URL + itemIdForDate(day), 30000)
      try {
        if (!res.ok) {
          continue
        }
        const run = latestRunFromItem(await res.json(), params)
        if (run) {
          return run
        }
      } finally {
        clearTimeout(timer)
        cleanup()
      }
    }
    return null
  }

  /**
   * options: { postalCode, pointName, pointId, pointTypeId, hours, showRange }
   * Returns { point, run, bars, attribution }.
   */
  async getForecast(options = {}, now = new Date()) {
    const hours = Math.min(24, Math.max(1, Number(options.hours) || 6))
    const params = options.showRange ? [PARAM_SUM, PARAM_Q10, PARAM_Q90] : [PARAM_SUM]

    const points = await this.loadPoints(now.getTime())
    const point = findPoint(points, options)
    if (!point) {
      throw new Error(
        `no forecast point for ${options.pointId ? `pointId ${options.pointId}` : `postal code ${options.postalCode}`}`
      )
    }

    const run = await this.latestRun(params, now)
    if (!run) {
      throw new Error('no local forecast run found')
    }

    const key = `${point.point_type_id}:${point.point_id}:${params.join(',')}`
    let series = this.cache.get(key)?.run === run.run ? this.cache.get(key).series : null
    if (!series) {
      series = {}
      const names = { [PARAM_SUM]: 'sum', [PARAM_Q10]: 'q10', [PARAM_Q90]: 'q90' }
      for (const param of params) {
        series[names[param]] = await this.safeRead(run.urls[param], param, point)
      }
      this.cache.set(key, { run: run.run, series })
    }

    return {
      point: { id: point.point_id, type: point.point_type_id, name: point.point_name, postalCode: point.postal_code },
      run: parseStamp(run.run),
      bars: buildBars(series, hours, now.getTime()),
      attribution: ATTRIBUTION
    }
  }

  /** Reads one parameter of the given point. */
  async safeRead(url, param, point) {
    const { res, controller, timer, cleanup } = await this.fetchWithTimeout(url, 120000)
    try {
      if (!res.ok || !res.body) {
        throw new Error(`${param} HTTP ${res.status}`)
      }
      return await readPointRows(res.body, param, point, () => controller.abort())
    } finally {
      clearTimeout(timer)
      cleanup()
    }
  }
}

module.exports = {
  LocalForecastSource,
  latestRunFromItem,
  parsePointTable,
  findPoint,
  readPointRows,
  buildBars,
  parseStamp,
  ATTRIBUTION
}
