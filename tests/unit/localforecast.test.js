const assert = require('node:assert/strict')
const { test, describe } = require('node:test')

const {
  LocalForecastSource,
  latestRunFromItem,
  parsePointTable,
  findPoint,
  readPointRows,
  buildBars,
  parseStamp
} = require('../../backend/localforecast')

const POINTS_CSV = [
  'point_id;point_type_id;station_abbr;postal_code;point_name;point_height_masl',
  '1;1;BUS;;Buchs/Aarau;387',
  '521000;2;;5210;Windisch;359',
  '521001;2;;5210;Hausen;400',
  '118802;2;;1188;St-George;925'
].join('\n')

function csvFor(param, pointRows) {
  const lines = [`point_id;point_type_id;Date;${param}`]
  for (const [id, type, stamp, value] of pointRows) {
    lines.push(`${id};${type};${stamp};${value}`)
  }
  return lines.join('\n') + '\n'
}

function chunked(text, size = 17) {
  const bytes = new TextEncoder().encode(text)
  return (async function* () {
    for (let i = 0; i < bytes.length; i += size) {
      yield bytes.slice(i, i + size)
    }
  })()
}

describe('local forecast', () => {
  test('parseStamp reads UTC stamps', () => {
    assert.equal(parseStamp('202612181500'), Date.UTC(2026, 11, 18, 15, 0))
    assert.equal(parseStamp('nope'), null)
  })

  test('findPoint prefers pointId, then postal code and name', () => {
    const rows = parsePointTable(POINTS_CSV)
    assert.equal(rows.length, 4)
    assert.equal(findPoint(rows, { postalCode: 5210 }).point_name, 'Windisch')
    assert.equal(findPoint(rows, { postalCode: '5210', pointName: 'haus' }).point_id, '521001')
    assert.equal(findPoint(rows, { pointId: 118802 }).point_name, 'St-George')
    assert.equal(findPoint(rows, { pointId: 1, pointTypeId: 1 }).station_abbr, 'BUS')
    assert.equal(findPoint(rows, { postalCode: 9999 }), null)
  })

  test('latestRunFromItem picks the newest complete run', () => {
    const base = 'https://data.geo.admin.ch/x/'
    const item = {
      assets: {
        'vnut12.lssw.202612181400.rre150h0.csv': { href: base + 'a' },
        'vnut12.lssw.202612181400.rreq90h0.csv': { href: base + 'b' },
        'vnut12.lssw.202612181500.rre150h0.csv': { href: base + 'c' },
        'vnut12.lssw.202612181500.tre200h0.csv': { href: base + 'd' }
      }
    }
    assert.deepEqual(latestRunFromItem(item, ['rre150h0']), {
      run: '202612181500',
      urls: { rre150h0: base + 'c' }
    })
    assert.equal(latestRunFromItem(item, ['rre150h0', 'rreq90h0']).run, '202612181400')
    assert.equal(latestRunFromItem({}, ['rre150h0']), null)
  })

  test('readPointRows keeps only the point and stops after its rows', async () => {
    const text = csvFor('rre150h0', [
      [118802, 2, '202612181600', '0.0'],
      [521000, 2, '202612181600', '0.4'],
      [521000, 2, '202612181700', '1.2'],
      [521000, 1, '202612181700', '9.9'],
      [521001, 2, '202612181600', '7.0'],
      [521000, 2, '202612181800', '5.5']
    ])
    let stopped = false
    const rows = await readPointRows(chunked(text), 'rre150h0', { point_id: '521000', point_type_id: '2' }, () => {
      stopped = true
    })
    assert.equal(stopped, true)
    assert.deepEqual(rows, [
      { time: Date.UTC(2026, 11, 18, 16), value: 0.4 },
      { time: Date.UTC(2026, 11, 18, 17), value: 1.2 }
    ])
  })

  test('readPointRows reads to the end when the point is last', async () => {
    const text = csvFor('rre150h0', [
      [1, 2, '202612181600', '0.0'],
      [521000, 2, '202612181600', '0.3'],
      [521000, 2, '202612181700', '-']
    ])
    const rows = await readPointRows(chunked(text, 5), 'rre150h0', { point_id: '521000', point_type_id: '2' }, () => {})
    assert.deepEqual(rows, [
      { time: Date.UTC(2026, 11, 18, 16), value: 0.3 },
      { time: Date.UTC(2026, 11, 18, 17), value: null }
    ])
  })

  test('readPointRows rejects unknown columns', async () => {
    await assert.rejects(
      readPointRows(chunked('a;b;c\n1;2;3\n'), 'rre150h0', { point_id: '1', point_type_id: '2' }, () => {}),
      /unexpected columns/
    )
  })

  test('buildBars starts with the running hour', () => {
    const h = (n) => Date.UTC(2026, 11, 18, n)
    const series = {
      sum: [15, 16, 17, 18, 19, 20, 21, 22, 23].map((n) => ({ time: h(n), value: n - 15 })),
      q90: [16, 17].map((n) => ({ time: h(n), value: 10 }))
    }
    const bars = buildBars(series, 6, h(15) + 20 * 60000)
    assert.equal(bars.length, 6)
    assert.deepEqual(bars[0], { start: h(15), end: h(16), mm: 1, q10: null, q90: 10 })
    assert.equal(bars[5].end, h(21))
  })

  test('LocalForecastSource resolves the point, finds the run and caches it', async () => {
    const h = (n) => Date.UTC(2026, 11, 18, n)
    const csv = csvFor(
      'rre150h0',
      [5, 6, 7, 8, 9].map((n) => [521000, 2, `20261218${10 + n}00`, String(n / 10)])
    )
    let csvDownloads = 0
    const fetchImpl = async (url) => {
      if (url.endsWith('meta_point.csv')) {
        return new Response(POINTS_CSV)
      }
      if (url.includes('/items/20261218-ch')) {
        return Response.json({
          assets: { 'vnut12.lssw.202612181500.rre150h0.csv': { href: 'https://data.geo.admin.ch/run15.csv' } }
        })
      }
      if (url.endsWith('run15.csv')) {
        csvDownloads++
        return new Response(csv)
      }
      return new Response('', { status: 404 })
    }
    const source = new LocalForecastSource({ fetchImpl, log: { log() {}, error() {} } })
    const now = new Date(h(15) + 10 * 60000)
    const result = await source.getForecast({ postalCode: 5210, hours: 3 }, now)
    assert.equal(result.point.name, 'Windisch')
    assert.equal(result.run, h(15))
    assert.deepEqual(
      result.bars.map((b) => b.mm),
      [0.6, 0.7, 0.8]
    )
    assert.equal(result.attribution, 'Source: MeteoSwiss')
    await source.getForecast({ postalCode: 5210, hours: 3 }, now)
    assert.equal(csvDownloads, 1)
  })
})
