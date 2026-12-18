'use strict'

/*
 * Backend of MMM-Rain-Map-OGD.
 *
 * Only used for radar sources that do not offer map tiles, currently
 * MeteoSwiss. It downloads the open radar files, renders them to PNG in
 * memory and serves them under /MMM-Rain-Map-OGD/meteoswiss/<name>.png.
 * Images are kept in RAM only; nothing is written to disk.
 */

const NodeHelper = require('node_helper')
const Log = require('logger')
const { MeteoSwissSource } = require('./backend/meteoswiss')
const { LocalForecastSource } = require('./backend/localforecast')

module.exports = NodeHelper.create({
  start() {
    this.meteoswiss = new MeteoSwissSource({ log: Log })
    this.localForecast = new LocalForecastSource({ log: Log })
    this.expressApp.get('/MMM-Rain-Map-OGD/meteoswiss/:name', (req, res) => {
      const name = String(req.params.name).replace(/\.png$/, '')
      const png = this.meteoswiss.getImage(name)
      if (!png) {
        res.status(404).end()
        return
      }
      res.set('Content-Type', 'image/png')
      res.set('Cache-Control', 'no-store')
      res.send(png)
    })
    Log.log('MMM-Rain-Map-OGD helper started')
  },

  async socketNotificationReceived(notification, payload) {
    if (notification === 'RAINMAP_OGD_CLIENT_LOG') {
      Log.log(`MMM-Rain-Map-OGD [browser ${payload?.identifier}]: ${payload?.message}`)
      return
    }
    if (notification === 'RAINMAP_OGD_LOCAL_REQUEST') {
      await this.handleLocalForecast(payload)
      return
    }
    if (notification !== 'RAINMAP_OGD_FRAMES_REQUEST' || payload?.provider !== 'meteoswiss') {
      return
    }
    const { requestId, count, intervalMinutes } = payload
    Log.log(`MMM-Rain-Map-OGD: MeteoSwiss frames requested (${count} frames, every ${intervalMinutes} min)`)
    try {
      const result = await this.meteoswiss.getFrames(count === -1 ? 12 : Math.max(1, count || 6), intervalMinutes || 10)
      const last = result.frames.at(-1)
      Log.log(
        `MMM-Rain-Map-OGD: ${result.frames.length} MeteoSwiss frames ready` +
          (last ? `, newest ${new Date(last.time * 1000).toISOString()}` : '')
      )
      this.sendSocketNotification('RAINMAP_OGD_FRAMES', {
        requestId,
        ok: true,
        bounds: result.bounds,
        attribution: result.attribution,
        frames: result.frames.map((f) => ({ time: f.time, url: `/MMM-Rain-Map-OGD/meteoswiss/${f.name}.png` }))
      })
    } catch (err) {
      Log.error('MMM-Rain-Map-OGD: MeteoSwiss request failed', err)
      this.sendSocketNotification('RAINMAP_OGD_FRAMES', { requestId, ok: false, error: String(err.message || err) })
    }
  },

  async handleLocalForecast(payload) {
    const { requestId, options } = payload || {}
    try {
      const result = await this.localForecast.getForecast(options || {})
      const total = result.bars.reduce((sum, b) => sum + (b.mm || 0), 0)
      Log.log(
        `MMM-Rain-Map-OGD: local forecast ${result.point.name} (${result.point.postalCode || result.point.id}), ` +
          `run ${new Date(result.run).toISOString()}, ${result.bars.length} h, ${total.toFixed(1)} mm`
      )
      this.sendSocketNotification('RAINMAP_OGD_LOCAL', { requestId, ok: true, ...result })
    } catch (err) {
      Log.error('MMM-Rain-Map-OGD: local forecast failed', err)
      this.sendSocketNotification('RAINMAP_OGD_LOCAL', { requestId, ok: false, error: String(err.message || err) })
    }
  }
})
