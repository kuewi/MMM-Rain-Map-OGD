'use strict'

/*
 * Self test for the MeteoSwiss backend, run on the MagicMirror device:
 *   cd ~/MagicMirror/modules/MMM-Rain-Map-OGD && node tools/selftest.js
 * Prints each step with its duration. Writes the newest frame as PNG to
 * /dev/shm (RAM) so it can be inspected without touching the SD card.
 */

const fs = require('node:fs')
const { MeteoSwissSource } = require('../backend/meteoswiss')

const t0 = Date.now()
const step = (msg) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)} s] ${msg}`)

;(async () => {
  step(`Node ${process.version}, fetch ${typeof fetch}`)
  const source = new MeteoSwissSource({ log: { warn: (m) => step(`WARN ${m}`) } })
  const frames = await source.listFrames()
  step(`STAC: ${frames.length} RZC frames, newest ${frames.at(-1)?.name} (${frames.at(-1)?.time.toISOString()})`)
  const result = await source.getFrames(3, 10)
  step(`rendered ${result.frames.length} frames, bounds ${JSON.stringify(result.bounds)}`)
  const last = result.frames.at(-1)
  if (last) {
    const png = source.getImage(last.name)
    const out = (fs.existsSync('/dev/shm') ? '/dev/shm' : require('node:os').tmpdir()) + '/rain-map-ogd-test.png'
    fs.writeFileSync(out, png)
    step(`newest frame ${last.name}: ${png.length} bytes -> ${out}`)
  }
  step('OK')
})().catch((err) => {
  step(`FEHLER: ${err.stack || err}`)
  process.exit(1)
})
