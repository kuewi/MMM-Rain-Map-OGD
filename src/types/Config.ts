export interface Config {
  provider?: 'rainviewer' | 'librewxr' | 'meteoswiss' | 'dwd'
  providerUrl?: string
  animationSpeedMs: number
  colorizeTime: boolean
  colorScheme: number
  defaultZoomLevel: number
  displayClockSymbol: boolean
  displayTime: boolean
  displayTimeline: boolean
  displayHoursBeforeRain: number
  substituteModules?: string[]
  substitudeModules?: string[]
  extraDelayLastFrameMs: number
  extraDelayCurrentFrameMs: number
  invertColors: boolean
  markers: Marker[]
  radarOpacity: number
  mapPositions: MapPosition[]
  mapUrl: string
  mapHeight: string
  mapWidth: string
  maxHistoryFrames: number
  maxForecastFrames: number
  timeFormat: number
  timezone: string | null
  updateIntervalInSeconds: number
  frameIntervalMinutes: number
  showAttribution: boolean
  dwdLayer: string
  dwdDelayMinutes: number
}

export interface Marker {
  lat: number
  lng: number
  color?: string
}

interface MapPosition {
  lat: number
  lng: number
  zoom: number
  loops?: number
}
