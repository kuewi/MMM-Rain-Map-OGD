# Roadmap

## Radar forecast for Switzerland (MeteoSwiss nowcasting)

Status: waiting for MeteoSwiss to publish the successor of INCA-CH as open data (announced for 2027-2028).

### Goal

A forecast map for Switzerland up to 6 hours ahead, for example every 30 minutes, after the MeteoSwiss radar frames. This would replace `forecastProvider: 'dwd'`, which only covers the north of Switzerland and ends after 2 hours.

### Current situation (December 2026)

- The MeteoSwiss radar product RZC in the open data collection `ch.meteoschweiz.ogd-radar-precip` contains measurements only, no forecast.
- The nowcasting system INCA-CH computes precipitation (`RP`, 5-minute values) up to 6 hours ahead on a 1 km grid, updated every 5 to 10 minutes. It combines radar, extrapolation and the ICON-CH1-EPS model. Source: [Short-term forecast data](https://opendatadocs.meteoswiss.ch/e-forecast-data/e1-short-term-forecast-data).
- INCA data is only available on request, as NetCDF on the Swiss LV03 grid (EPSG 21781), through an SFTP server with a personal ed25519 key. MeteoSwiss charges a one-time setup fee (CHF 220 excl. VAT, as of December 2026), gives no SLA and offers support during office hours only.
- MeteoSwiss will shut down the SFTP server once the successor is available as open data: announced at least one month in advance, shut down at the latest two months later.
- The successor will have a new grid, new output parameters and new parameter names. A parallel phase with both systems is planned.

Decision: INCA is not integrated. Access is personal (other users of this module would each need their own paid access), the product ends with the successor, and the format will change. The module instead shows the free MeteoSwiss local forecast (`localForecast`, hourly, about 6'000 points), which includes the nowcasting in its first 6 hours.

### Rejected alternative: ICON-CH1/CH2 model output

ICON-CH1-EPS (33 h, about 1 km) and ICON-CH2-EPS (120 h, about 2.1 km) are open data, but only hourly, on the native icosahedral grid and as GRIB2. Half-hourly frames would be interpolated, the model places showers less accurately than an extrapolated radar, and regridding on a Raspberry Pi is expensive. Source: [Numerical weather forecasting model ICON-CH1/2-EPS](https://opendatadocs.meteoswiss.ch/e-forecast-data/e2-e3-numerical-weather-forecasting-model).

### How to notice the release

- Changelog pages on [opendatadocs.meteoswiss.ch](https://opendatadocs.meteoswiss.ch/), section E (Forecast data)
- Source repository of the documentation: [MeteoSwiss/opendata](https://github.com/MeteoSwiss/opendata) (watch releases or the folder `docs/e-forecast-data`)
- New STAC collections on [data.geo.admin.ch](https://data.geo.admin.ch/api/stac/v1/collections) with `meteoschweiz` and `nowcast` in their id

### Implementation sketch once it is available

1. New backend source `backend/nowcast.js` next to `backend/meteoswiss.js`: list the newest run via STAC, download only the needed lead times (for example +30, +60, ... +360 min), decode, render to PNG in memory like the radar.
2. Reuse the colour scale of `backend/colors.js` so radar and forecast look the same.
3. Option `forecastProvider: 'meteoswiss'` with `maxForecastFrames` and `frameIntervalMinutes` (30 by default for the forecast part).
4. Keep files in RAM (`/dev/shm`) only, as for the radar, to protect SD cards.
5. Refresh every 15 to 30 minutes, not every 5 minutes: a 30-minute frame changes little between runs, and the files are large.
6. Tests with a small synthetic file in `tests/fixtures`, like `odim_synthetic.h5`.

## Further open data sources

- Austria (GeoSphere Austria), France (Météo-France), Italy: check licence, format and coverage near the Swiss border.
