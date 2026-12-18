'use strict'

/*
 * Self test for the MeteoSwiss local forecast, run on the MagicMirror device:
 *   cd ~/MagicMirror/modules/MMM-Rain-Map-OGD && node tools/selftest-local.js 5210
 * Argument: postal code (default 5210) or "id:<point_id>[:<point_type_id>]".
 * Prints the matched point, the run, how many rows were read and the bars.
 */

const { LocalForecastSource, findPoint } = require('../backend/localforecast')

const t0 = Date.now()
const step = (msg) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)} s] ${msg}`)

;(async () => {
  const arg = process.argv[2] || '5210'
  const options = arg.startsWith('id:')
    ? { pointId: arg.split(':')[1], pointTypeId: arg.split(':')[2] || 2 }
    : { postalCode: arg, pointName: process.argv[3] }
  options.hours = 6
  options.showRange = true

  const source = new LocalForecastSource({ log: console })
  const points = await source.loadPoints()
  step(`point list: ${points.length} points`)
  const all = points.filter(
    (p) => String(p.point_type_id) === '2' && String(p.postal_code) === String(options.postalCode)
  )
  if (all.length > 1) {
    step(`postal code ${options.postalCode} has ${all.length} points: ${all.map((p) => p.point_name).join(', ')}`)
  }
  const point = findPoint(points, options)
  step(`point: ${JSON.stringify(point)}`)

  const result = await source.getForecast(options)
  step(`run ${new Date(result.run).toISOString()}, ${result.bars.length} bars`)
  for (const bar of result.bars) {
    const local = new Date(bar.start).toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' })
    step(`  ab ${local}: ${bar.mm} mm (10%: ${bar.q10}, 90%: ${bar.q90})`)
  }
  const mem = Math.round(process.memoryUsage().rss / 1e6)
  step(`OK, RAM ${mem} MB`)
})().catch((err) => {
  step(`FEHLER: ${err.stack || err}`)
  process.exit(1)
})
