'use strict'

/**
 * Conversion between WGS84 and the Swiss LV95 grid (EPSG:2056).
 *
 * Uses the approximate formulas published by swisstopo
 * ("Formeln und Konstanten fuer die Berechnung der Schweizerischen
 * schiefachsigen Zylinderprojektion"). Accuracy is about 1 m inside
 * Switzerland, which is far below the 1 km pixel size of the radar
 * composite, also near the edge of the composite.
 */

function wgs84ToLv95(lat, lng) {
  const phi = (lat * 3600 - 169028.66) / 10000
  const lambda = (lng * 3600 - 26782.5) / 10000

  const east =
    2600072.37 +
    211455.93 * lambda -
    10938.51 * lambda * phi -
    0.36 * lambda * phi * phi -
    44.54 * lambda * lambda * lambda

  const north =
    1200147.07 +
    308807.95 * phi +
    3745.25 * lambda * lambda +
    76.63 * phi * phi -
    194.56 * lambda * lambda * phi +
    119.79 * phi * phi * phi

  return { east, north }
}

function lv95ToWgs84(east, north) {
  const y = (east - 2600000) / 1000000
  const x = (north - 1200000) / 1000000

  const lambda = 2.6779094 + 4.728982 * y + 0.791484 * y * x + 0.1306 * y * x * x - 0.0436 * y * y * y

  const phi = 16.9023892 + 3.238272 * x - 0.270978 * y * y - 0.002528 * x * x - 0.0447 * y * y * x - 0.014 * x * x * x

  return { lat: (phi * 100) / 36, lng: (lambda * 100) / 36 }
}

module.exports = { wgs84ToLv95, lv95ToWgs84 }
