/**
 * Timeframes for the radar composite of Deutscher Wetterdienst (DWD).
 *
 * DWD publishes the composite as a WMS layer with a TIME dimension in
 * 5-minute steps, including a nowcast of up to two hours. No list of
 * available times is needed: they are derived from the current time.
 */

export const DWD_WMS_URL = 'https://maps.dwd.de/geoserver/dwd/wms'
export const DWD_STEP_MINUTES = 5
export const DWD_MAX_FORECAST_MINUTES = 120

export interface DwdTimeframe {
  time: number
  path: string
}

export function dwdTimeframes(
  maxHistoryFrames: number,
  maxForecastFrames: number,
  intervalMinutes: number,
  delayMinutes: number,
  now: number = Date.now()
): { historyFrames: DwdTimeframe[]; forecastFrames: DwdTimeframe[] } {
  const step = DWD_STEP_MINUTES * 60000
  const interval = Math.max(DWD_STEP_MINUTES, Math.round(intervalMinutes / DWD_STEP_MINUTES) * DWD_STEP_MINUTES) * 60000
  const latest = Math.floor((now - Math.max(0, delayMinutes) * 60000) / step) * step

  const frame = (t: number): DwdTimeframe => ({ time: t / 1000, path: new Date(t).toISOString() })

  const historyFrames: DwdTimeframe[] = []
  for (let i = Math.max(0, maxHistoryFrames) - 1; i >= 0; i--) {
    historyFrames.push(frame(latest - i * interval))
  }

  const forecastFrames: DwdTimeframe[] = []
  for (let i = 1; i <= Math.max(0, maxForecastFrames); i++) {
    if (i * interval > DWD_MAX_FORECAST_MINUTES * 60000) {
      break
    }
    forecastFrames.push(frame(latest + i * interval))
  }

  return { historyFrames, forecastFrames }
}

/**
 * DWD forecast frames that continue another radar source.
 * Starts one interval after `startMs` (the newest frame of that source) and
 * stops at the end of the DWD nowcast (two hours after its newest analysis).
 */
export function dwdForecastAfter(
  startMs: number,
  maxFrames: number,
  intervalMinutes: number,
  delayMinutes: number,
  now: number = Date.now()
): DwdTimeframe[] {
  const step = DWD_STEP_MINUTES * 60000
  const interval = Math.max(DWD_STEP_MINUTES, Math.round(intervalMinutes / DWD_STEP_MINUTES) * DWD_STEP_MINUTES) * 60000
  const latest = Math.floor((now - Math.max(0, delayMinutes) * 60000) / step) * step
  const end = latest + DWD_MAX_FORECAST_MINUTES * 60000
  const first = Math.floor(startMs / step) * step + interval

  const frames: DwdTimeframe[] = []
  for (let t = first; frames.length < Math.max(0, maxFrames) && t <= end; t += interval) {
    frames.push({ time: t / 1000, path: new Date(t).toISOString() })
  }
  return frames
}
