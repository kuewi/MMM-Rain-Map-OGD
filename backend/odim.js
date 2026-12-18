'use strict'

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { PNG } = require('pngjs')
const { wgs84ToLv95, lv95ToWgs84 } = require('./swissgrid')
const { rateToRgba } = require('./colors')

/*
 * Reads ODIM HDF5 radar composites on the Swiss LV95 grid (as published
 * by MeteoSwiss) and renders them as transparent PNG images in Web
 * Mercator, ready for a Leaflet ImageOverlay.
 *
 * h5wasm's Node build reads files from the real file system, so the
 * downloaded file is written to RAM (/dev/shm on Linux) and removed right
 * after reading. Nothing is written to the SD card of a Raspberry Pi.
 */

let h5wasmPromise = null
function loadH5wasm() {
  if (!h5wasmPromise) {
    h5wasmPromise = import('h5wasm/node').then(async (mod) => {
      await mod.ready
      return mod
    })
  }
  return h5wasmPromise
}

function ramDir() {
  return fs.existsSync('/dev/shm') ? '/dev/shm' : os.tmpdir()
}

function attr(group, name, fallback) {
  const a = group.attrs[name]
  if (!a) {
    return fallback
  }
  const v = a.value
  if (typeof v === 'bigint') {
    return Number(v)
  }
  if (Array.isArray(v) || ArrayBuffer.isView(v)) {
    return typeof v[0] === 'bigint' ? Number(v[0]) : v[0]
  }
  return v
}

/**
 * Decodes an ODIM composite from a buffer.
 * Returns { width, height, values: Float32Array (mm/h, NaN = no data),
 *           grid: { east0, north0, dx, dy }, time: Date|null }
 */
async function decodeOdim(buffer) {
  const h5 = await loadH5wasm()
  const file = path.join(ramDir(), `rainmap-ogd-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.h5`)
  h5.FS.writeFile(file, new Uint8Array(buffer))
  let f
  try {
    f = new h5.File(file, 'r')
    const where = f.get('where')
    const width = attr(where, 'xsize')
    const height = attr(where, 'ysize')
    const dx = attr(where, 'xscale', 1000)
    const dy = attr(where, 'yscale', 1000)
    const ulLat = attr(where, 'UL_lat')
    const ulLon = attr(where, 'UL_lon')
    if (!width || !height || !Number.isFinite(ulLat) || !Number.isFinite(ulLon)) {
      throw new Error('ODIM file without usable /where attributes')
    }

    // The upper left corner is given in WGS84. Snap it back onto the
    // regular LV95 grid to remove the small error of the conversion.
    const ul = wgs84ToLv95(ulLat, ulLon)
    const east0 = Math.round(ul.east / dx) * dx
    const north0 = Math.round(ul.north / dy) * dy

    const dataWhat = f.get('dataset1/data1/what')
    const gain = attr(dataWhat, 'gain', 1)
    const offset = attr(dataWhat, 'offset', 0)
    const nodata = attr(dataWhat, 'nodata', NaN)
    const undetect = attr(dataWhat, 'undetect', NaN)
    const raw = f.get('dataset1/data1/data').value

    const values = new Float32Array(width * height)
    for (let i = 0; i < values.length; i++) {
      const r = Number(raw[i])
      if (r === nodata) {
        values[i] = NaN
      } else if (r === undetect) {
        values[i] = 0
      } else {
        values[i] = r * gain + offset
      }
    }

    let time = null
    const what = f.get('what')
    const date = String(attr(what, 'date', ''))
    const hhmmss = String(attr(what, 'time', ''))
    if (/^\d{8}$/.test(date) && /^\d{6}$/.test(hhmmss)) {
      time = new Date(
        Date.UTC(+date.slice(0, 4), +date.slice(4, 6) - 1, +date.slice(6, 8), +hhmmss.slice(0, 2), +hhmmss.slice(2, 4))
      )
    }

    return { width, height, values, grid: { east0, north0, dx, dy }, time }
  } finally {
    try {
      f?.close()
    } finally {
      h5.FS.unlink(file)
    }
  }
}

const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))
const invMercY = (y) => (360 / Math.PI) * Math.atan(Math.exp(y)) - 90

/**
 * Builds the lookup from output pixels (Web Mercator) to source pixels.
 * Depends only on the grid, so it is computed once and reused per frame.
 */
function buildProjection(src, outWidth = 900) {
  const { width, height, grid } = src
  const { east0, north0, dx, dy } = grid
  let south = 90
  let north = -90
  let west = 180
  let east = -180
  const steps = 20
  for (let i = 0; i <= steps; i++) {
    for (const [e, n] of [
      [east0 + (width * dx * i) / steps, north0],
      [east0 + (width * dx * i) / steps, north0 - height * dy],
      [east0, north0 - (height * dy * i) / steps],
      [east0 + width * dx, north0 - (height * dy * i) / steps]
    ]) {
      const p = lv95ToWgs84(e, n)
      south = Math.min(south, p.lat)
      north = Math.max(north, p.lat)
      west = Math.min(west, p.lng)
      east = Math.max(east, p.lng)
    }
  }

  const yTop = mercY(north)
  const yBottom = mercY(south)
  const xSpan = ((east - west) * Math.PI) / 180
  const outHeight = Math.max(1, Math.round((outWidth * (yTop - yBottom)) / xSpan))
  const index = new Int32Array(outWidth * outHeight).fill(-1)

  for (let row = 0; row < outHeight; row++) {
    const lat = invMercY(yTop - ((row + 0.5) / outHeight) * (yTop - yBottom))
    for (let col = 0; col < outWidth; col++) {
      const lng = west + ((col + 0.5) / outWidth) * (east - west)
      const p = wgs84ToLv95(lat, lng)
      const sc = Math.floor((p.east - east0) / dx)
      const sr = Math.floor((north0 - p.north) / dy)
      if (sc >= 0 && sc < width && sr >= 0 && sr < height) {
        index[row * outWidth + col] = sr * width + sc
      }
    }
  }

  return {
    key: `${east0},${north0},${dx},${dy},${width},${height},${outWidth}`,
    outWidth,
    outHeight,
    index,
    bounds: [
      [south, west],
      [north, east]
    ]
  }
}

/** Renders decoded values with a projection into a PNG buffer. */
function renderPng(src, projection) {
  const png = new PNG({ width: projection.outWidth, height: projection.outHeight })
  const { index } = projection
  const cache = new Map()
  for (let i = 0; i < index.length; i++) {
    const j = index[i]
    const o = i * 4
    if (j < 0) {
      png.data[o + 3] = 0
      continue
    }
    const v = src.values[j]
    const key = Number.isNaN(v) ? -1 : Math.round(v * 100)
    let rgba = cache.get(key)
    if (!rgba) {
      rgba = rateToRgba(v)
      cache.set(key, rgba)
    }
    png.data[o] = rgba[0]
    png.data[o + 1] = rgba[1]
    png.data[o + 2] = rgba[2]
    png.data[o + 3] = rgba[3]
  }
  return PNG.sync.write(png, { colorType: 6 })
}

module.exports = { decodeOdim, buildProjection, renderPng }
