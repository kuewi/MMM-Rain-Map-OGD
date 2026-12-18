'use strict'

/**
 * Colour scale for precipitation rates in mm/h.
 * Classes follow the usual radar presentation: light blue for drizzle,
 * blue and green for moderate rain, yellow to red for heavy rain and
 * violet for extreme intensities. Values below the first class stay
 * transparent so the map remains visible.
 */
const RATE_CLASSES = [
  { min: 0.1, color: [156, 229, 255] },
  { min: 0.4, color: [90, 169, 255] },
  { min: 1, color: [47, 99, 255] },
  { min: 2, color: [0, 179, 60] },
  { min: 4, color: [123, 220, 0] },
  { min: 6, color: [255, 230, 0] },
  { min: 10, color: [255, 154, 0] },
  { min: 20, color: [255, 42, 0] },
  { min: 40, color: [196, 0, 122] },
  { min: 60, color: [126, 0, 200] }
]

const ALPHA = 210

/**
 * Returns [r, g, b, a] for a rate in mm/h. NaN and values below the
 * first class are fully transparent.
 */
function rateToRgba(rate) {
  if (!Number.isFinite(rate) || rate < RATE_CLASSES[0].min) {
    return [0, 0, 0, 0]
  }
  let color = RATE_CLASSES[0].color
  for (const cls of RATE_CLASSES) {
    if (rate >= cls.min) {
      color = cls.color
    } else {
      break
    }
  }
  return [color[0], color[1], color[2], ALPHA]
}

module.exports = { RATE_CLASSES, rateToRgba }
