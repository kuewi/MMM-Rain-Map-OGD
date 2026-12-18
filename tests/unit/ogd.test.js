const assert = require('node:assert/strict')
const { test, describe } = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
const { PNG } = require('pngjs')

const { wgs84ToLv95, lv95ToWgs84 } = require('../../backend/swissgrid')
const { rateToRgba } = require('../../backend/colors')
const { decodeOdim, buildProjection, renderPng } = require('../../backend/odim')
const {
  MeteoSwissSource,
  parseRzcName,
  itemIdForDate,
  framesFromItem,
  selectFrames
} = require('../../backend/meteoswiss')

const fixture = (name) => path.join(__dirname, '../fixtures', name)

/** Loads src/frontend/Dwd.ts (no imports) by transpiling it to CommonJS. */
function loadDwd() {
  const source = fs.readFileSync(path.join(__dirname, '../../src/frontend/Dwd.ts'), 'utf8')
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } })
  const mod = { exports: {} }
  new Function('module', 'exports', outputText)(mod, mod.exports)
  return mod.exports
}

describe('Swiss grid conversion', () => {
  test('Bern reference point matches LV95 origin', () => {
    const p = wgs84ToLv95(46.95108, 7.43864)
    assert.ok(Math.abs(p.east - 2600000) < 50)
    assert.ok(Math.abs(p.north - 1200000) < 50)
  })

  test('round trip stays within a few metres across the composite', () => {
    for (const [e, n] of [
      [2658000, 1259000],
      [2255000, 1480000],
      [2965000, 840000]
    ]) {
      const ll = lv95ToWgs84(e, n)
      const back = wgs84ToLv95(ll.lat, ll.lng)
      assert.ok(Math.abs(back.east - e) < 100, `east ${back.east} vs ${e}`)
      assert.ok(Math.abs(back.north - n) < 100, `north ${back.north} vs ${n}`)
    }
  })
})

describe('Colour scale', () => {
  test('no rain is transparent, rain is opaque', () => {
    assert.equal(rateToRgba(0)[3], 0)
    assert.equal(rateToRgba(NaN)[3], 0)
    assert.ok(rateToRgba(0.5)[3] > 0)
  })

  test('heavier rain gets a different colour', () => {
    assert.notDeepEqual(rateToRgba(0.5), rateToRgba(30))
  })
})

describe('MeteoSwiss asset names', () => {
  test('parses RZC names to UTC times', () => {
    assert.equal(parseRzcName('rzc263512350vl.001.h5').toISOString(), '2026-12-17T23:50:00.000Z')
    assert.equal(parseRzcName('tzc263512350vl.801.h5'), null)
    assert.equal(parseRzcName('cpc263512350_00060.801.h5'), null)
  })

  test('builds the daily STAC item id in UTC', () => {
    assert.equal(itemIdForDate(new Date('2026-12-18T00:30:00+01:00')), '20261217-ch')
  })

  test('extracts and sorts RZC frames from a real STAC item', () => {
    const item = JSON.parse(fs.readFileSync(fixture('stac_item_20261217.json'), 'utf8'))
    const frames = framesFromItem(item)
    assert.deepEqual(
      frames.map((f) => f.name),
      ['rzc263512340vl.001.h5', 'rzc263512345vl.001.h5', 'rzc263512350vl.001.h5']
    )
  })

  test('selects frames in the requested interval, oldest first', () => {
    const t = (m) => ({ name: `f${m}`, time: new Date(Date.UTC(2026, 11, 17, 23, m)) })
    const frames = [t(20), t(25), t(30), t(35), t(40), t(45), t(50)]
    assert.deepEqual(
      selectFrames(frames, 3, 10).map((f) => f.name),
      ['f30', 'f40', 'f50']
    )
    assert.deepEqual(selectFrames([], 3, 10), [])
  })
})

describe('ODIM decoding and rendering', () => {
  test('decodes grid, time and values of the synthetic composite', async () => {
    const src = await decodeOdim(fs.readFileSync(fixture('odim_synthetic.h5')))
    assert.deepEqual(src.grid, { east0: 2255000, north0: 1480000, dx: 1000, dy: 1000 })
    assert.equal(src.time.toISOString(), '2026-12-17T23:50:00.000Z')
    assert.ok(Number.isNaN(src.values[0]), 'nodata band is NaN')
    const col = Math.floor((2658000 - 2255000) / 1000)
    const row = Math.floor((1480000 - 1259000) / 1000)
    assert.ok(src.values[row * src.width + col] > 15, 'rain cell centre has heavy rain')
  })

  test('places the rain cell on Brugg AG after reprojection', async () => {
    const src = await decodeOdim(fs.readFileSync(fixture('odim_synthetic.h5')))
    const projection = buildProjection(src, 900)
    const img = PNG.sync.read(renderPng(src, projection))
    let sx = 0
    let sy = 0
    let n = 0
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) {
        if (img.data[(y * img.width + x) * 4 + 3] > 0) {
          sx += x
          sy += y
          n++
        }
      }
    }
    const [[south, west], [north, east]] = projection.bounds
    const merc = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))
    const lng = west + ((sx / n + 0.5) / img.width) * (east - west)
    const y = merc(north) - ((sy / n + 0.5) / img.height) * (merc(north) - merc(south))
    const lat = (360 / Math.PI) * Math.atan(Math.exp(y)) - 90
    assert.ok(Math.abs(lat - 47.4792) < 0.01, `lat ${lat}`)
    assert.ok(Math.abs(lng - 8.2081) < 0.01, `lng ${lng}`)
  })
})

describe('MeteoSwissSource with a mocked network', () => {
  test('returns frames, bounds and attribution and serves PNGs from memory', async () => {
    const item = JSON.parse(fs.readFileSync(fixture('stac_item_20261217.json'), 'utf8'))
    const h5 = fs.readFileSync(fixture('odim_synthetic.h5'))
    const calls = []
    const fetchImpl = async (url) => {
      calls.push(url)
      if (url.includes('/items/')) {
        return { ok: true, status: 200, json: async () => item }
      }
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => h5.buffer.slice(h5.byteOffset, h5.byteOffset + h5.length)
      }
    }
    const source = new MeteoSwissSource({ fetchImpl, log: { warn() {} } })
    source.listFrames = async () => framesFromItem(item)
    const result = await source.getFrames(2, 5)
    assert.equal(result.frames.length, 2)
    assert.equal(result.attribution, 'Source: MeteoSwiss')
    assert.ok(Array.isArray(result.bounds))
    const png = source.getImage(result.frames[1].name)
    assert.equal(png.subarray(1, 4).toString(), 'PNG')

    // A second request uses the cached images
    const downloads = calls.length
    await source.getFrames(2, 5)
    assert.equal(calls.length, downloads)
  })
})

describe('DWD timeframes', () => {
  const { dwdTimeframes } = loadDwd()
  const now = Date.UTC(2026, 11, 17, 23, 57, 30)

  test('history ends at the latest available 5-minute step', () => {
    const { historyFrames } = dwdTimeframes(3, 0, 10, 10, now)
    assert.deepEqual(
      historyFrames.map((f) => f.path),
      ['2026-12-17T23:25:00.000Z', '2026-12-17T23:35:00.000Z', '2026-12-17T23:45:00.000Z']
    )
  })

  test('forecast is limited to two hours', () => {
    const { forecastFrames } = dwdTimeframes(1, 50, 30, 10, now)
    assert.equal(forecastFrames.length, 4)
    assert.equal(forecastFrames.at(-1).path, '2026-12-18T01:45:00.000Z')
  })

  test('forecast after MeteoSwiss continues from its newest frame', () => {
    const { dwdForecastAfter } = loadDwd()
    const newestMeteoSwiss = Date.UTC(2026, 11, 17, 23, 40)
    const frames = dwdForecastAfter(newestMeteoSwiss, 100, 10, 10, now)
    assert.equal(frames[0].path, '2026-12-17T23:50:00.000Z')
    // DWD nowcast ends two hours after its newest analysis (23:45)
    assert.equal(frames.at(-1).path, '2026-12-18T01:40:00.000Z')
    assert.equal(frames.length, 12)
    assert.equal(dwdForecastAfter(newestMeteoSwiss, 3, 30, 10, now).length, 3)
    assert.equal(dwdForecastAfter(newestMeteoSwiss, 0, 10, 10, now).length, 0)
  })
})
