/**
 * Demo configuration for MMM-Rain-Map-OGD module development
 * This config is used for testing the module in isolation
 *
 * Usage: node --run demo
 */

const config = {
  port: 8080,
  address: 'localhost',
  language: 'de',
  logLevel: ['INFO', 'LOG', 'WARN', 'ERROR'],
  timeFormat: 24,
  units: 'metric',

  modules: [
    {
      module: 'alert'
    },
    {
      module: 'clock',
      position: 'bottom_right',
      config: {
        timeFormat: 'HH:mm:ss'
      }
    },

    {
      module: 'MMM-Rain-Map-OGD',
      header: 'RainViewer',
      position: 'top_left',
      config: {
        provider: 'rainviewer',
        radarOpacity: 0.9
      }
    },
    {
      module: 'MMM-Rain-Map-OGD',
      header: 'MeteoSwiss',
      position: 'bottom_left',
      config: {
        provider: 'meteoswiss',
        forecastProvider: 'dwd',
        maxHistoryFrames: 6,
        maxForecastFrames: 12,
        frameIntervalMinutes: 10,
        mapPositions: [{ lat: 47.48, lng: 8.21, zoom: 8 }],
        markers: [{ lat: 47.48, lng: 8.21, color: 'red' }],
        localForecast: { postalCode: 5210, hours: 6 }
      }
    },
    {
      module: 'MMM-Rain-Map-OGD',
      header: 'DWD',
      position: 'bottom_right',
      config: {
        provider: 'dwd',
        maxHistoryFrames: 6,
        maxForecastFrames: 6,
        mapPositions: [{ lat: 49.41, lng: 8.717, zoom: 6 }]
      }
    },
    {
      module: 'MMM-Rain-Map-OGD',
      header: 'LibreWXR',
      position: 'top_right',
      config: {
        provider: 'librewxr',
        providerUrl: 'https://api.librewxr.net',
        radarOpacity: 0.9
      }
    }
  ]
}

/*************** DO NOT EDIT THE LINE BELOW ***************/
if (typeof module !== 'undefined') {
  module.exports = config
}
