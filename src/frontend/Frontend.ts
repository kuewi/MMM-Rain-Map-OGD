import * as L from 'leaflet'
import * as Log from 'logger'
import {
  changeSubstituteModuleVisibility,
  getIconColor,
  rainConditions,
  sanitizeAndFilterFrames,
  RainFrame
} from './Utils'
import { calculateRetryDelay } from './Retry'
import { DWD_WMS_URL, dwdForecastAfter, dwdTimeframes } from './Dwd'
import { Config, LocalForecastConfig } from '../types/Config'
import { WeatherPayload, CurrentWeatherPayload, OpenWeatherPayload } from '../types/MagicMirror'

// Global or injected variable declarations

const radarProviders = {
  rainviewer: {
    apiUrl: 'https://api.rainviewer.com/public/weather-maps.json',
    tileUrl: 'https://tilecache.rainviewer.com',
    maxZoom: 7,
    attribution: 'Radar: RainViewer'
  },
  librewxr: {
    apiUrl: 'https://api.librewxr.net/public/weather-maps.json',
    tileUrl: 'https://api.librewxr.net',
    maxZoom: Infinity,
    attribution: 'Radar: LibreWXR'
  },
  // Open Government Data: rendered by node_helper.js from the official radar files
  meteoswiss: {
    apiUrl: '',
    tileUrl: '',
    maxZoom: Infinity,
    attribution: 'Source: MeteoSwiss'
  },
  // Open Government Data: WMS of Deutscher Wetterdienst
  dwd: {
    apiUrl: '',
    tileUrl: DWD_WMS_URL,
    maxZoom: Infinity,
    attribution: 'Quelle: Deutscher Wetterdienst'
  }
} as const

interface LocalBar {
  start: number
  end: number
  mm: number | null
  q10: number | null
  q90: number | null
}

interface LocalForecastPayload {
  requestId: string
  ok: boolean
  error?: string
  point?: { id: string; type: string; name: string; postalCode?: string }
  run?: number
  bars?: LocalBar[]
  attribution?: string
}

interface HelperFramesPayload {
  requestId: string
  ok: boolean
  error?: string
  bounds?: [[number, number], [number, number]] | null
  attribution?: string
  frames?: { time: number; url: string }[]
}

function getRadarProvider(config: Config) {
  const provider = config.provider || 'rainviewer'
  const defaults = radarProviders[provider] || radarProviders.rainviewer
  const baseUrl = config.providerUrl?.replace(/\/$/, '')

  if (provider === 'librewxr' && baseUrl) {
    return {
      ...defaults,
      apiUrl: `${baseUrl}/public/weather-maps.json`,
      tileUrl: baseUrl
    }
  }

  return defaults
}

Module.register<Config>('MMM-Rain-Map-OGD', {
  defaults: {
    provider: 'rainviewer',
    animationSpeedMs: 800,
    colorizeTime: true,
    colorScheme: 2,
    defaultZoomLevel: 6,
    displayClockSymbol: true,
    displayTime: true,
    displayTimeline: true,
    displayHoursBeforeRain: -1,
    invertColors: false,
    substituteModules: [],
    substitudeModules: [], // Deprecated - will be removed in future versions, use substituteModules instead.
    extraDelayLastFrameMs: 2000,
    extraDelayCurrentFrameMs: 5000,
    markers: [
      { lat: 49.41, lng: 8.717, color: 'red' },
      { lat: 48.856, lng: 2.35, color: 'green' }
    ],
    mapPositions: [
      { lat: 49.41, lng: 8.717, zoom: 7, loops: 1 },
      { lat: 49.41, lng: 8.717, zoom: 5, loops: 2 },
      { lat: 48.856, lng: 2.35, zoom: 5, loops: 1 },
      { lat: 48.856, lng: 2.35, zoom: 7, loops: 2 },
      { lat: 49.15, lng: 6.154, zoom: 4, loops: 2 }
    ],

    mapUrl: 'https://a.tile.openstreetmap.de/{z}/{x}/{y}.png',
    mapHeight: '420px',
    mapWidth: '420px',
    maxHistoryFrames: 6,
    maxForecastFrames: 0, // Forecast currently unavailable in RainViewer free API
    radarOpacity: 1,
    timeFormat: config.timeFormat || 24,
    timezone: null,
    updateIntervalInSeconds: 600,
    frameIntervalMinutes: 10, // Used by meteoswiss and dwd, which publish every 5 minutes
    showAttribution: true,
    dwdLayer: 'dwd:Radar_rv_product_1x1km_ger',
    dwdDelayMinutes: 10,
    forecastProvider: null, // 'dwd': continue MeteoSwiss frames with the DWD nowcast (up to +2 h)
    localForecast: null // e.g. { postalCode: 5210, hours: 6 }: hourly MeteoSwiss local forecast below the map
  },

  /**
   * Runtime state for the rain map animation.
   * @property {number} animationPosition - Current frame index in animation
   * @property {number|null} animationTimer - setTimeout ID for animation loop
   * @property {number|null} updateTimer - setTimeout ID for the next data update
   * @property {number} updateCycleId - Identifies the active update loop
   * @property {AbortController|null} abortController - Controller to cancel pending fetches
   * @property {L.Map|null} map - Leaflet map instance
   * @property {number} mapPosition - Current index in mapPositions array
   * @property {number} numHistoryFrames - Number of past radar frames
   * @property {number} numForecastFrames - Number of future radar frames
   * @property {number} loopNumber - Current loop count for position cycling
   * @property {Map<number, L.TileLayer>|null} radarLayers - Radar tile layers keyed by timestamp
   * @property {HTMLSpanElement|null} timeDiv - Time display element
   * @property {HTMLSpanElement} [sliderDiv] - Timeline slider element
   * @property {HTMLSpanElement} [timelineDiv] - Timeline background element
   * @property {Array<{time: number, path: string}>} timeframes - Radar frame data from API
   * @property {number} [percentPerFrame] - Timeline percentage per frame
   * @property {number} retryCount - Number of consecutive failed API requests
   * @property {number} nextRetryDelay - Delay in ms before next retry attempt
   * @property {boolean} isHiddenDueToNoRain - Tracks if module is hidden because no rain is expected
   */
  runtimeData: {
    animationPosition: 0,
    animationTimer: null,
    updateTimer: null,
    updateCycleId: 0,
    abortController: null,
    map: null,
    mapPosition: 0,
    numHistoryFrames: 0,
    numForecastFrames: 0,
    loopNumber: 1,
    radarLayers: null,
    timeDiv: null,
    timeframes: [],
    retryCount: 0,
    nextRetryDelay: 0,
    isHiddenDueToNoRain: false,
    imageBounds: null,
    helperRequestId: 0,
    pendingHelper: null,
    localDiv: null,
    localTimer: null,
    localPayload: null
  },

  getTranslations() {
    return {
      en: 'translations/en.json',
      de: 'translations/de.json'
    }
  },

  getStyles() {
    return ['font-awesome.css', 'leaflet.css', 'MMM-Rain-Map-OGD.css']
  },

  getDom() {
    // Create app-wrapper
    const app = document.createElement('div')
    app.classList.add('rain-map-wrapper')
    if (this.config.invertColors) {
      app.classList.add('inverted-colors')
    }

    // Create time-wrapper
    if (this.config.displayTime) {
      const timeWrapperDiv = document.createElement('div')
      timeWrapperDiv.classList.add('rain-map-time-wrapper')
      timeWrapperDiv.innerHTML = `${this.config.displayClockSymbol ? "<i class='fas fa-clock'></i>" : ''}`
      this.runtimeData.timeDiv = document.createElement('span')
      this.runtimeData.timeDiv.classList.add('rain-map-time')
      timeWrapperDiv.appendChild(this.runtimeData.timeDiv)

      if (this.config.displayTimeline) {
        const timelineWrapper = document.createElement('span')
        timelineWrapper.classList.add('rain-map-timeline-wrapper')

        this.runtimeData.sliderDiv = document.createElement('span')
        this.runtimeData.sliderDiv.classList.add('rain-map-timeslider')
        timelineWrapper.appendChild(this.runtimeData.sliderDiv)
        this.runtimeData.timelineDiv = document.createElement('span')
        this.runtimeData.timelineDiv.classList.add('rain-map-timeline')
        timelineWrapper.appendChild(this.runtimeData.timelineDiv)

        timeWrapperDiv.appendChild(timelineWrapper)
      }

      app.appendChild(timeWrapperDiv)
    }

    // Create map
    const mapDiv = document.createElement('div')
    mapDiv.style.height = this.config.mapHeight
    mapDiv.style.width = this.config.mapWidth
    // The frame keeps the attribution in the corner of the map, also with content below the map
    const mapFrame = document.createElement('div')
    mapFrame.classList.add('rain-map-frame')
    mapFrame.style.width = this.config.mapWidth
    mapFrame.appendChild(mapDiv)
    app.appendChild(mapFrame)

    // Data source attribution (required by the open data terms of MeteoSwiss and DWD)
    if (this.config.showAttribution) {
      const attributionDiv = document.createElement('div')
      attributionDiv.classList.add('rain-map-attribution')
      const sources: string[] = [getRadarProvider(this.config).attribution]
      if (this.config.provider === 'meteoswiss' && this.config.forecastProvider === 'dwd') {
        sources.push(radarProviders.dwd.attribution)
      }
      attributionDiv.textContent = `${sources.join(' | ')} | Map: © OpenStreetMap`
      mapFrame.appendChild(attributionDiv)
    }

    // Hourly local forecast below the map
    if (this.config.localForecast) {
      const localDiv = document.createElement('div')
      localDiv.classList.add('rain-map-local')
      localDiv.style.width = this.config.mapWidth
      this.runtimeData.localDiv = localDiv
      if (this.runtimeData.localPayload) {
        this.renderLocalForecast(this.runtimeData.localPayload)
      }
      app.appendChild(localDiv)
    }

    // Temporary add app-wrapper to body, otherwise leaflet won't initialize correctly
    document.body.appendChild(app)

    const firstPosition = this.config.mapPositions[0]

    this.runtimeData.map = new L.Map(mapDiv, {
      zoomControl: false,
      trackResize: false,
      attributionControl: false
    }).setView([firstPosition.lat, firstPosition.lng], firstPosition.zoom)

    // Sanitize map URL
    new L.TileLayer(this.config.mapUrl.split('$').join('')).addTo(this.runtimeData.map)

    for (const marker of this.config.markers) {
      new L.Marker([marker.lat, marker.lng], {
        icon: new L.Icon({
          iconUrl: this.file(`img/marker-icon-2x-${getIconColor(marker)}.png`),
          shadowUrl: this.file(`img/marker-shadow.png`),
          iconSize: [25, 41],
          iconAnchor: [12, 41],
          shadowSize: [41, 41],
          shadowAnchor: [12, 41]
        })
      }).addTo(this.runtimeData.map)
    }

    // Once the map is initialized, we can remove the app-wrapper from the body and return it to the getDom() function
    document.body.removeChild(app)

    return app
  },

  start() {
    this.runtimeData.radarLayers = new Map()
    this.runtimeData.pendingHelper = new Map()

    // Report the browser side to the server log, where it is easy to read on a mirror
    this.reportToServer(`started with provider ${this.config.provider || 'rainviewer'}`)
    window.addEventListener('error', (event: ErrorEvent) => {
      if (String(event.filename || '').includes('MMM-Rain-Map-OGD')) {
        this.reportToServer(`browser error: ${event.message} (${event.filename}:${event.lineno})`)
      }
    })
    window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
      const reason = event.reason instanceof Error ? event.reason.stack || event.reason.message : String(event.reason)
      if (reason.includes('MMM-Rain-Map-OGD') || reason.includes('Rain-Map')) {
        this.reportToServer(`unhandled rejection: ${reason}`)
      }
    })

    if ((this.config.substitudeModules?.length || 0) > 0 && (this.config.substituteModules?.length || 0) === 0) {
      Log.warn(
        'MMM-Rain-Map-OGD: config key "substitudeModules" is deprecated. Please use "substituteModules" instead.'
      )
    }
    if ((this.config.substitudeModules?.length || 0) > 0 && (this.config.substituteModules?.length || 0) > 0) {
      Log.warn(
        'MMM-Rain-Map-OGD: Both "substituteModules" and deprecated "substitudeModules" are set. Using "substituteModules".'
      )
    }

    const radarProvider = getRadarProvider(this.config)
    const configuredColorScheme = this.config.colorScheme
    if (radarProvider === radarProviders.rainviewer && configuredColorScheme !== 2) {
      Log.warn(
        `MMM-Rain-Map-OGD: colorScheme ${configuredColorScheme} is ignored for RainViewer free API. Using colorScheme 2 (Universal Blue).`
      )
      this.config.colorScheme = 2
    }

    if (!Number.isFinite(this.config.radarOpacity)) {
      Log.warn('MMM-Rain-Map-OGD: radarOpacity must be a number between 0 and 1. Using the default value 1.')
      this.config.radarOpacity = 1
    } else if (this.config.radarOpacity < 0 || this.config.radarOpacity > 1) {
      Log.warn(`MMM-Rain-Map-OGD: radarOpacity ${this.config.radarOpacity} is outside the range 0-1. Clamping it.`)
      this.config.radarOpacity = Math.min(1, Math.max(0, this.config.radarOpacity))
    }

    // Warn about forecast unavailability once at startup
    if (radarProvider === radarProviders.rainviewer && this.config.maxForecastFrames > 0) {
      Log.warn(
        'MMM-Rain-Map-OGD: Forecast frames are currently unavailable. ' +
          "RainViewer's free API no longer provides forecast/nowcast data. " +
          'Set maxForecastFrames to 0 to suppress this warning.'
      )
    }

    const maxZoom = radarProvider.maxZoom
    if (maxZoom !== Infinity && this.config.defaultZoomLevel > maxZoom) {
      Log.warn(
        `MMM-Rain-Map-OGD: defaultZoomLevel ${this.config.defaultZoomLevel} exceeds the maximum zoom level supported by the RainViewer radar tile API (${maxZoom}). Clamping to ${maxZoom}.`
      )
      this.config.defaultZoomLevel = maxZoom
    }
    for (const position of this.config.mapPositions) {
      if (maxZoom !== Infinity && position.zoom !== undefined && position.zoom > maxZoom) {
        Log.warn(
          `MMM-Rain-Map-OGD: zoom ${position.zoom} in mapPositions exceeds the maximum zoom level supported by the RainViewer radar tile API (${maxZoom}). Clamping to ${maxZoom}.`
        )
        position.zoom = maxZoom
      }
    }

    this.startUpdateLoop()
    this.play()
    this.startLocalForecastLoop()
  },

  startLocalForecastLoop() {
    if (this.runtimeData.localTimer) {
      clearTimeout(this.runtimeData.localTimer)
      this.runtimeData.localTimer = null
    }
    const options: LocalForecastConfig | null | undefined = this.config.localForecast
    if (!options) {
      return
    }
    void this.requestLocalForecast(options).then((payload: LocalForecastPayload) => {
      if (payload.ok) {
        this.runtimeData.localPayload = payload
      } else {
        this.reportToServer(`local forecast unavailable: ${payload.error}`)
      }
      this.renderLocalForecast(payload)
      const minutes = Math.max(5, Number(options.updateIntervalMinutes) || 15)
      this.runtimeData.localTimer = setTimeout(() => this.startLocalForecastLoop(), minutes * 60000)
    })
  },

  requestLocalForecast(options: LocalForecastConfig): Promise<LocalForecastPayload> {
    const requestId = `${this.identifier}-local-${++this.runtimeData.helperRequestId}`
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.runtimeData.pendingHelper.delete(requestId)
        resolve({ requestId, ok: false, error: 'timeout' })
      }, 180000)
      this.runtimeData.pendingHelper.set(requestId, (payload: LocalForecastPayload) => {
        clearTimeout(timer)
        resolve(payload)
      })
      this.sendSocketNotification('RAINMAP_OGD_LOCAL_REQUEST', {
        requestId,
        options: {
          postalCode: options.postalCode,
          pointName: options.pointName,
          pointId: options.pointId,
          pointTypeId: options.pointTypeId,
          hours: options.hours ?? 6,
          showRange: options.showRange ?? true
        }
      })
    })
  },

  renderLocalForecast(payload: LocalForecastPayload) {
    const container: HTMLElement | null = this.runtimeData.localDiv
    if (!container) {
      return
    }
    const options: LocalForecastConfig = this.config.localForecast || {}

    if (!payload.ok || !payload.bars || payload.bars.length === 0) {
      // Keep showing the last good forecast if there is one
      if (this.runtimeData.localPayload && this.runtimeData.localPayload !== payload) {
        this.renderLocalForecast(this.runtimeData.localPayload)
        return
      }
      container.textContent = ''
      const info = document.createElement('div')
      info.classList.add('rain-map-local-title')
      info.textContent = this.translate('LOCAL_UNAVAILABLE')
      container.appendChild(info)
      return
    }
    container.textContent = ''

    const now = Date.now()
    const bars = payload.bars.filter((b) => b.end > now)
    if (bars.length === 0) {
      return
    }
    const hourLabel = (ms: number) =>
      new Date(ms).toLocaleTimeString([], {
        hour: '2-digit',
        hour12: this.config.timeFormat !== 24,
        timeZone: this.config.timezone || undefined
      })
    const name = payload.point?.name || ''
    const title = document.createElement('div')
    title.classList.add('rain-map-local-title')
    const template = options.title || this.translate('LOCAL_TITLE', { name, hours: String(bars.length) })
    title.textContent = template.replace('{name}', name).replace('{hours}', String(bars.length))
    container.appendChild(title)

    const showRange = options.showRange !== false
    const total = bars.reduce((sum, b) => sum + (b.mm || 0), 0)
    const rangeMax = showRange ? bars.reduce((max, b) => Math.max(max, b.q90 || 0), 0) : 0
    if (total < 0.05 && rangeMax < 0.1) {
      const dry = document.createElement('div')
      dry.classList.add('rain-map-local-dry')
      dry.textContent = this.translate('LOCAL_DRY', { time: hourLabel(bars[bars.length - 1].end) })
      container.appendChild(dry)
      return
    }

    const scale = Math.max(
      Number(options.minScaleMm) || 2,
      ...bars.map((b) => Math.max(b.mm || 0, showRange ? b.q90 || 0 : 0))
    )
    const row = document.createElement('div')
    row.classList.add('rain-map-local-bars')
    for (const bar of bars) {
      const mm = bar.mm || 0
      const cell = document.createElement('div')
      cell.classList.add('rain-map-local-bar')

      const column = document.createElement('div')
      column.classList.add('rain-map-local-column')
      const height = Math.min(100, (mm / scale) * 100)
      if (mm >= 0.1) {
        const value = document.createElement('span')
        value.classList.add('rain-map-local-value')
        value.textContent = mm.toFixed(1)
        value.style.bottom = `${height}%`
        column.appendChild(value)
      }
      const fill = document.createElement('div')
      fill.classList.add('rain-map-local-fill')
      fill.style.height = `${height}%`
      if (mm >= 2.5) {
        fill.classList.add('heavy')
      } else if (mm >= 0.5) {
        fill.classList.add('moderate')
      }
      column.appendChild(fill)
      if (showRange && bar.q90 !== null && bar.q90 > 0) {
        const range = document.createElement('div')
        range.classList.add('rain-map-local-range')
        const low = Math.min(100, ((bar.q10 || 0) / scale) * 100)
        const high = Math.min(100, (bar.q90 / scale) * 100)
        range.style.bottom = `${low}%`
        range.style.height = `${Math.max(1, high - low)}%`
        column.appendChild(range)
      }
      cell.appendChild(column)

      const hour = document.createElement('span')
      hour.classList.add('rain-map-local-hour')
      hour.textContent = hourLabel(bar.start)
      cell.appendChild(hour)
      row.appendChild(cell)
    }
    container.appendChild(row)

    const unit = document.createElement('div')
    unit.classList.add('rain-map-local-unit')
    unit.textContent = this.translate('LOCAL_TOTAL', { total: total.toFixed(1) })
    container.appendChild(unit)
  },

  startUpdateLoop() {
    if (this.runtimeData.updateTimer) {
      clearTimeout(this.runtimeData.updateTimer)
    }
    const updateCycleId = ++this.runtimeData.updateCycleId
    this.runtimeData.updateTimer = null

    void this.loadData().finally(() => {
      // Skip if suspend()/resume() started a newer cycle while this fetch was in flight
      if (this.runtimeData.updateCycleId !== updateCycleId) {
        return
      }
      const updateDelay = this.runtimeData.nextRetryDelay || this.config.updateIntervalInSeconds * 1000
      this.runtimeData.updateTimer = setTimeout(() => {
        this.startUpdateLoop()
      }, updateDelay)
    })
  },

  play() {
    // Clear any existing timer to prevent multiple timers running in parallel
    // (can happen when module is shown/hidden by carousel)
    if (this.runtimeData.animationTimer) {
      clearTimeout(this.runtimeData.animationTimer)
    }

    let extraDelay = 0
    if (this.runtimeData.animationPosition === this.runtimeData.timeframes.length - 1) {
      extraDelay = this.config.extraDelayLastFrameMs
    } else if (this.runtimeData.animationPosition === this.runtimeData.numHistoryFrames - 1) {
      extraDelay = this.config.extraDelayCurrentFrameMs
    }

    this.runtimeData.animationTimer = setTimeout(() => {
      this.tick()
      this.play()
    }, this.config.animationSpeedMs + extraDelay)
  },

  tick() {
    if (!this.runtimeData.map || this.runtimeData.timeframes.length === 0) {
      return
    }

    const nextAnimationPosition =
      this.runtimeData.animationPosition < this.runtimeData.timeframes.length - 1
        ? this.runtimeData.animationPosition + 1
        : 0

    // Manage map positions
    if (nextAnimationPosition === 0 && this.config.mapPositions.length > 1) {
      const currentMapPosition = this.config.mapPositions[this.runtimeData.mapPosition]

      if (this.runtimeData.loopNumber === (currentMapPosition.loops || 1)) {
        this.runtimeData.loopNumber = 1
        const nextMapPosition =
          this.runtimeData.mapPosition === this.config.mapPositions.length - 1 ? 0 : this.runtimeData.mapPosition + 1
        this.runtimeData.mapPosition = nextMapPosition
        const nextPosition = this.config.mapPositions[nextMapPosition]
        this.runtimeData.map.setView(
          new L.LatLng(nextPosition.lat, nextPosition.lng),
          nextPosition.zoom || this.config.defaultZoomLevel,
          {
            animation: false
          }
        )
      } else {
        this.runtimeData.loopNumber += 1
      }
    }

    // Manage radar layers
    const currentTimeframe = this.runtimeData.timeframes[this.runtimeData.animationPosition]
    const currentRadarLayer = this.runtimeData.radarLayers.get(currentTimeframe.time)

    const nextTimeframe = this.runtimeData.timeframes[nextAnimationPosition]
    const nextRadarLayer = this.runtimeData.radarLayers.get(nextTimeframe.time)

    if (nextRadarLayer) {
      nextRadarLayer.setOpacity(this.config.radarOpacity)
    }
    if (currentRadarLayer) {
      currentRadarLayer.setOpacity(0.001)
    }

    // Manage time
    if (this.config.displayTime) {
      const date = new Date(nextTimeframe.time * 1000)
      const timeString = date.toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        hour12: this.config.timeFormat !== 24,
        timeZone: this.config.timezone || undefined
      })
      this.runtimeData.timeDiv.innerHTML = timeString

      if (this.config.colorizeTime) {
        if (nextAnimationPosition < this.runtimeData.numHistoryFrames - 1) {
          this.runtimeData.timeDiv.classList = 'rain-map-time rain-map-history'
        } else if (nextAnimationPosition === this.runtimeData.numHistoryFrames - 1) {
          this.runtimeData.timeDiv.classList = 'rain-map-time rain-map-now'
        } else {
          this.runtimeData.timeDiv.classList = 'rain-map-time rain-map-forecast'
        }
      }

      if (this.config.displayTimeline) {
        this.runtimeData.sliderDiv.style.left = `${this.runtimeData.percentPerFrame * nextAnimationPosition}%`
      }
    }
    this.runtimeData.animationPosition = nextAnimationPosition
  },

  async loadData() {
    // Abort any pending fetch
    this.runtimeData.abortController?.abort()
    this.runtimeData.abortController = new AbortController()

    try {
      const radarProvider = getRadarProvider(this.config)
      const provider = this.config.provider || 'rainviewer'

      let historyFrames: RainFrame[]
      let forecastFrames: RainFrame[]
      if (provider === 'meteoswiss') {
        const result: HelperFramesPayload = await this.requestHelperFrames()
        if (!result.ok || !result.bounds) {
          Log.error('MMM-Rain-Map-OGD: MeteoSwiss frames unavailable', result.error)
          this.reportToServer(`MeteoSwiss frames unavailable: ${result.error}`)
          return
        }
        this.runtimeData.imageBounds = result.bounds
        historyFrames = (result.frames || []).map((f: { time: number; url: string }) => ({ time: f.time, path: f.url }))
        forecastFrames = []
        const newest = historyFrames.at(-1)
        if (this.config.forecastProvider === 'dwd' && newest && this.config.maxForecastFrames > 0) {
          forecastFrames = dwdForecastAfter(
            newest.time * 1000,
            this.config.maxForecastFrames,
            this.config.frameIntervalMinutes,
            this.config.dwdDelayMinutes
          ).map((f) => ({ ...f, kind: 'wms' as const }))
        }
      } else if (provider === 'dwd') {
        ;({ historyFrames, forecastFrames } = dwdTimeframes(
          this.config.maxHistoryFrames,
          this.config.maxForecastFrames,
          this.config.frameIntervalMinutes,
          this.config.dwdDelayMinutes
        ))
      } else {
        const fetched = await this.fetchTileFrames(radarProvider.apiUrl)
        if (!fetched) {
          return
        }
        ;({ historyFrames, forecastFrames } = fetched)
      }
      this.applyFrames(historyFrames, forecastFrames, radarProvider.tileUrl, provider)
    } catch (err) {
      // Ignore abort errors (expected when suspend() is called)
      if (err instanceof Error && err.name === 'AbortError') {
        return
      }
      this.runtimeData.retryCount = 0
      this.runtimeData.nextRetryDelay = 0
      Log.error('Error fetching radar data', err)
      this.reportToServer(`loading radar data failed: ${err instanceof Error ? err.stack || err.message : String(err)}`)
    }
  },

  async fetchTileFrames(apiUrl: string): Promise<{ historyFrames: RainFrame[]; forecastFrames: RainFrame[] } | null> {
    {
      const response = await fetch(apiUrl, {
        signal: this.runtimeData.abortController.signal,
        cache: 'no-store'
      })

      if (response.status === 429) {
        this.runtimeData.retryCount++
        this.runtimeData.nextRetryDelay = calculateRetryDelay(
          this.runtimeData.retryCount,
          response.headers.get('Retry-After')
        )
        Log.warn(
          `Rate limited (429). Retry attempt ${this.runtimeData.retryCount} in ${this.runtimeData.nextRetryDelay}ms`
        )
        return null
      }

      this.runtimeData.retryCount = 0
      this.runtimeData.nextRetryDelay = 0

      if (!response.ok) {
        Log.error('Error fetching radar timeframes', response.statusText)
        return null
      }

      const results = await response.json()

      // Sanitize and filter new frames
      return sanitizeAndFilterFrames(results, this.config)
    }
  },

  createRadarLayer(timeframe: RainFrame, tileUrl: string, provider: string, opacity: number): L.Layer {
    if (timeframe.kind === 'wms') {
      return this.createWmsLayer(timeframe, opacity)
    }
    if (provider === 'meteoswiss' && this.runtimeData.imageBounds) {
      return new L.ImageOverlay(timeframe.path, this.runtimeData.imageBounds, { opacity, zIndex: 2 })
    }
    if (provider === 'dwd') {
      return this.createWmsLayer(timeframe, opacity, tileUrl)
    }
    return new L.TileLayer(`${tileUrl}${timeframe.path}/256/{z}/{x}/{y}/${this.config.colorScheme}/1_1.png`, {
      tileSize: 256,
      opacity,
      zIndex: 2
    })
  },

  createWmsLayer(timeframe: RainFrame, opacity: number, tileUrl: string = DWD_WMS_URL): L.Layer {
    return new L.TileLayer.WMS(tileUrl, {
      layers: this.config.dwdLayer,
      format: 'image/png',
      transparent: true,
      version: '1.3.0',
      tileSize: 256,
      opacity,
      zIndex: 2,
      time: timeframe.path
    } as L.WMSOptions)
  },

  reportToServer(message: string) {
    try {
      this.sendSocketNotification('RAINMAP_OGD_CLIENT_LOG', { identifier: this.identifier, message })
    } catch {
      // Logging must never break the module
    }
  },

  requestHelperFrames(): Promise<HelperFramesPayload> {
    const requestId = `${this.identifier}-${++this.runtimeData.helperRequestId}`
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.runtimeData.pendingHelper.delete(requestId)
        resolve({ requestId, ok: false, error: 'timeout' })
      }, 120000)
      this.runtimeData.pendingHelper.set(requestId, (payload: HelperFramesPayload) => {
        clearTimeout(timer)
        resolve(payload)
      })
      this.sendSocketNotification('RAINMAP_OGD_FRAMES_REQUEST', {
        provider: 'meteoswiss',
        requestId,
        count: this.config.maxHistoryFrames,
        intervalMinutes: this.config.frameIntervalMinutes
      })
    })
  },

  socketNotificationReceived(notification: string, payload: HelperFramesPayload | LocalForecastPayload) {
    if ((notification !== 'RAINMAP_OGD_FRAMES' && notification !== 'RAINMAP_OGD_LOCAL') || !payload?.requestId) {
      return
    }
    const callback = this.runtimeData.pendingHelper?.get(payload.requestId)
    if (callback) {
      this.runtimeData.pendingHelper.delete(payload.requestId)
      callback(payload)
    }
  },

  applyFrames(historyFrames: RainFrame[], forecastFrames: RainFrame[], tileUrl: string, provider: string) {
    {
      this.runtimeData.numHistoryFrames = historyFrames.length
      this.runtimeData.numForecastFrames = forecastFrames.length
      this.runtimeData.timeframes = [...historyFrames, ...forecastFrames]

      // Clear old radar layers using our tracked Map to avoid the Leaflet
      // eachLayer + removeLayer mutation bug (modifying _layers during iteration
      // can silently skip layers, leaving old frames visible at opacity 1).
      for (const layer of this.runtimeData.radarLayers.values()) {
        this.runtimeData.map.removeLayer(layer)
      }
      this.runtimeData.radarLayers.clear()

      this.runtimeData.animationPosition = 0
      if (this.runtimeData.timeframes.length === 0) {
        if (this.runtimeData.timeDiv) {
          this.runtimeData.timeDiv.textContent = ''
        }
        if (this.runtimeData.sliderDiv) {
          this.runtimeData.sliderDiv.style.left = '0%'
        }
        if (this.runtimeData.timelineDiv) {
          this.runtimeData.timelineDiv.style.background = ''
        }
        return
      }

      // Add new radar layers
      for (const timeframe of this.runtimeData.timeframes) {
        const radarLayer = this.createRadarLayer(
          timeframe,
          tileUrl,
          provider,
          timeframe.time === this.runtimeData.timeframes[0].time ? this.config.radarOpacity : 0.001
        )
        this.runtimeData.radarLayers.set(timeframe.time, radarLayer)
        if (!this.runtimeData.map.hasLayer(radarLayer)) {
          this.runtimeData.map.addLayer(radarLayer)
        }
      }

      // Prepare timeline
      if (this.config.displayTimeline) {
        this.runtimeData.percentPerFrame =
          100 / (this.runtimeData.numHistoryFrames + this.runtimeData.numForecastFrames)
        const historyPart = (this.runtimeData.numHistoryFrames - 1) * this.runtimeData.percentPerFrame
        const forecastPart = this.runtimeData.numForecastFrames * this.runtimeData.percentPerFrame
        this.runtimeData.timelineDiv.style.background = `linear-gradient(to right, var(--color-history) 0% ${historyPart}%, var(--color-now) ${historyPart}% ${
          historyPart + this.runtimeData.percentPerFrame
        }%, var(--color-forecast) ${forecastPart}%)`
      }

      Log.log(`MMM-Rain-Map-OGD: loaded ${this.runtimeData.timeframes.length} ${provider} frames.`)
      this.reportToServer(`showing ${this.runtimeData.timeframes.length} ${provider} frames`)
    }
  },

  suspend() {
    // Clear animation timer
    if (this.runtimeData.animationTimer) {
      clearTimeout(this.runtimeData.animationTimer)
      this.runtimeData.animationTimer = null
    }
    // Clear update interval
    this.runtimeData.updateCycleId++
    if (this.runtimeData.updateTimer) {
      clearTimeout(this.runtimeData.updateTimer)
      this.runtimeData.updateTimer = null
    }
    // Abort pending fetch
    this.runtimeData.abortController?.abort()
  },

  resume() {
    // Restart update cycle and animation
    this.startUpdateLoop()
    this.play()
  },

  notificationReceived(
    notificationIdentifier: string,
    payload: WeatherPayload | CurrentWeatherPayload | OpenWeatherPayload
  ) {
    // MagicMirror's core broadcasts notifications without a try/catch, so one bad
    // payload here would otherwise stop delivery to every other module as well.
    try {
      this.dispatchNotification(notificationIdentifier, payload)
    } catch (err) {
      Log.error(`MMM-Rain-Map-OGD: Failed to handle notification "${notificationIdentifier}"`, err)
    }
  },

  dispatchNotification(
    notificationIdentifier: string,
    payload: WeatherPayload | CurrentWeatherPayload | OpenWeatherPayload
  ) {
    if (this.config.displayHoursBeforeRain < 0) {
      return
    }

    switch (notificationIdentifier) {
      case 'DOM_OBJECTS_CREATED':
        changeSubstituteModuleVisibility(false, this.config)
        break

      case 'CURRENTWEATHER_TYPE':
        if (this.config.displayHoursBeforeRain === 0) {
          const currentCondition = (payload as CurrentWeatherPayload).type
          this.handleCurrentWeatherCondition(currentCondition)
        }
        break

      case 'OPENWEATHER_FORECAST_WEATHER_UPDATE':
      case 'OPENWEATHER_ONE_CALL_FORECAST_WEATHER_UPDATE':
        if (this.config.displayHoursBeforeRain === 0) {
          const currentCondition = (payload as OpenWeatherPayload).current?.weather?.[0]?.icon
          this.handleCurrentWeatherCondition(currentCondition)
        }
        break

      case 'WEATHER_UPDATED':
        if (this.config.displayHoursBeforeRain > 0) {
          this.handleWeatherUpdate(payload as WeatherPayload)
        }
        break
    }
  },

  handleWeatherUpdate(update: WeatherPayload) {
    const hourlyData = update.hourlyArray
    if (!Array.isArray(hourlyData)) {
      return
    }
    let closestRain = Infinity
    const now = Date.now()
    for (const entry of hourlyData) {
      if (rainConditions.some((condition) => entry.weatherType.includes(condition))) {
        if (entry.date - now < closestRain) {
          closestRain = entry.date - now
        }
      }
    }
    closestRain = closestRain / 1000 / 60 / 60 // convert to hours
    Log.log('Next rain will be in %.1f hours.', closestRain)
    if (closestRain < this.config.displayHoursBeforeRain) {
      this.handleCurrentWeatherCondition('rain')
    } else {
      this.handleCurrentWeatherCondition('')
    }
  },

  handleCurrentWeatherCondition(currentCondition: string) {
    if (currentCondition && rainConditions.some((condition) => currentCondition.includes(condition))) {
      // Rain detected - show module if it was hidden due to no rain
      if (this.runtimeData.isHiddenDueToNoRain) {
        this.runtimeData.isHiddenDueToNoRain = false
        changeSubstituteModuleVisibility(false, this.config)
        this.show(300, undefined, { lockString: this.identifier })
        // Restart animation if not running
        if (!this.runtimeData.animationTimer) {
          this.play()
        }
      }
    } else {
      // No rain - hide module if currently shown
      if (!this.runtimeData.isHiddenDueToNoRain) {
        this.runtimeData.isHiddenDueToNoRain = true
        this.hide(300, undefined, { lockString: this.identifier })
        // Stop animation to save resources
        if (this.runtimeData.animationTimer) {
          clearTimeout(this.runtimeData.animationTimer)
          this.runtimeData.animationTimer = null
        }
        changeSubstituteModuleVisibility(true, this.config)
      }
    }
  }
})
