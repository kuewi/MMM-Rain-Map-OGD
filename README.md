# MMM-Rain-Map-OGD

A rain radar map for [MagicMirror²](https://magicmirror.builders/) with **official open government radar data**:

- **MeteoSwiss** (Switzerland): national radar composite, every 5 minutes, about one minute delay
- **Deutscher Wetterdienst (DWD)** (Germany): national radar composite with a two hour nowcast
- **RainViewer** and **LibreWXR** (worldwide), as in the original module

This module is a fork of [MMM-RAIN-MAP](https://github.com/jalibu/MMM-RAIN-MAP) by [Jalibu](https://github.com/jalibu) (Jan Litzenburger). All map, marker, animation and visibility features come from there. Thank you for the great work! The original is MIT licensed, and so is this fork.

## What this fork adds

- `provider: 'meteoswiss'`: reads the official MeteoSwiss radar files (product RZC, precipitation rate in mm/h, Open Government Data) and shows them on the map. The files are converted to images by the module's backend (`node_helper.js`) and kept in memory only, so nothing is written to the SD card of a Raspberry Pi.
- `provider: 'dwd'`: shows the radar composite of Deutscher Wetterdienst from its public WMS service, including forecast frames.
- `forecastProvider: 'dwd'`: continues the MeteoSwiss frames with the DWD nowcast (up to 2 hours ahead). It covers Germany and the border regions, so in Switzerland only the north.
- `localForecast`: hourly precipitation for one place (MeteoSwiss local forecast, about 6'000 points such as postal codes) as small bars below the map, up to 24 hours ahead. The first hours include the MeteoSwiss nowcasting.
- A small attribution line in the corner of the map that names the data source, as required by the open data terms. It can be switched off with `showAttribution: false` if you show the source elsewhere.
- The structure for further national open data sources: tile providers, WMS providers and file based providers (backend) each have their own code path.

## Data sources and terms of use

| Provider        | Coverage                                         | Update    | Forecast                 | Terms / attribution                                                                                                                    |
| --------------- | ------------------------------------------------ | --------- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `meteoswiss`    | Switzerland and surroundings (710x640 km)        | 5 minutes | no                       | [MeteoSwiss Open Data](https://opendatadocs.meteoswiss.ch/), free use, cite "Source: MeteoSwiss"                                       |
| `localForecast` | one point (postal code, station, mountain point) | 1 hour    | hourly, up to 24 h shown | [MeteoSwiss Open Data](https://opendatadocs.meteoswiss.ch/e-forecast-data/e4-local-forecast-data), free use, cite "Source: MeteoSwiss" |
| `dwd`           | Germany and border regions                       | 5 minutes | up to 2 h                | [DWD Geoserver](https://maps.dwd.de/), see [dwd.de/copyright](https://www.dwd.de/copyright), cite "Quelle: Deutscher Wetterdienst"     |
| `rainviewer`    | worldwide                                        | 10 min    | no                       | [RainViewer API](https://www.rainviewer.com/api.html)                                                                                  |
| `librewxr`      | worldwide                                        | varies    | depends                  | [LibreWXR](https://github.com/JoshuaKimsey/LibreWXR)                                                                                   |

The map background is OpenStreetMap (© OpenStreetMap contributors).

## Installation

Navigate to the `MagicMirror/modules` directory and execute the following command

```sh
git clone https://github.com/kuewi/MMM-Rain-Map-OGD
cd MMM-Rain-Map-OGD
npm install --omit=dev
```

`npm install --omit=dev` installs the two libraries the backend needs for MeteoSwiss (`h5wasm` to read HDF5 files, `pngjs` to create the images). The other providers work without it.

## Configuration

### Configuration example

Add the module configuration into the `MagicMirror/config/config.js` file:

<!-- prettier-ignore -->
```javascript
    {
      module: "MMM-Rain-Map-OGD",
      position: "top_left",
      config: {
        animationSpeedMs: 800,
        colorizeTime: true,
        defaultZoomLevel: 6,
        displayTime: true,
        displayTimeline: true,
        displayClockSymbol: true,
        displayHoursBeforeRain: -1,
        extraDelayLastFrameMs: 2000,
        extraDelayCurrentFrameMs: 5000,
        invertColors: false,
        markers: [
          { lat: 49.41, lng: 8.717, color: "red" },
          { lat: 48.856, lng: 2.35, color: "green" }
        ],
        mapPositions: [
          { lat: 49.41, lng: 8.717, zoom: 7, loops: 1 },
          { lat: 49.41, lng: 8.717, zoom: 5, loops: 2 },
          { lat: 48.856, lng: 2.35, zoom: 5, loops: 1 },
          { lat: 48.856, lng: 2.35, zoom: 7, loops: 2 },
          { lat: 49.15, lng: 6.154, zoom: 4, loops: 2 }
        ],
        mapUrl: "https://a.tile.openstreetmap.de/{z}/{x}/{y}.png",
        provider: "rainviewer",
        // For a self-hosted LibreWXR instance, use:
        // provider: "librewxr",
        // providerUrl: "http://192.168.1.20:8080",
        mapHeight: "420px", // must be a pixel value (no percent)
        mapWidth: "420px", // must be a pixel value (no percent)
        maxHistoryFrames: 6,
        radarOpacity: 0.9,
        substituteModules: [],
        updateIntervalInSeconds: 600,
      },
    },
```

### Configuration options

| Option                     | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `animationSpeedMs`         | Determines how fast the frames are played. <br><br>**Type:** `int` <br> **Default value:** `800` (time per frame in milliseconds)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `colorizeTime`             | Set true, to colorize the timestamps. <br><br>**Type:** `boolean` <br> **Default value:** `true`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `colorScheme`              | ⚠️ **RainViewer free API limitation**: only color scheme `2` (Universal Blue) is available. Other values are ignored and the module uses `2`.<br><br>**Type:** `number` <br> **Default value:** `2`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `defaultZoomLevel`         | Fallback/default zoom value that is used if it is not explicitly set in a MapPostion. <br><br>**Type:** `int`<br>**Range:** `0 (whole world) - 7 (city level)` — limited by RainViewer radar tile API<br> **Default value:** `6`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `displayTime`              | Set true, to display the time for each frame. <br><br>**Type:** `boolean` <br> **Default value:** `true`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `displayClockSymbol`       | Set true, to display a clock symbol as time prefix. <br><br>**Type:** `boolean` <br> **Default value:** `true`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `displayTimeline`          | Set true, to display a timeline. <br><br>**Type:** `boolean` <br> **Default value:** `true`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `displayHoursBeforeRain`   | This option allows, to show or hide the map depending on the expected or current weather situation. The allowed values and options depend on your weather module which feeds the module with weather conditions under the hood.<br/><br/><b>Supported modules and different functionality</b><br/>Basic options, provided by all modules: If set to `0` the map shows up on rain, if set to `-1` the map is always displayed.<br/><ul><li>[weather](https://github.com/MagicMirrorOrg/MagicMirror/tree/master/modules/default/weather)<br>When used with type `hourly` allowes you to use the weather forecast data and to display the map when rain is expected within a defined number of hours by setting a value greater `0`.</li><li>[MMM-OpenWeatherForecast](https://github.com/Tom-Hirschberger/MMM-OpenWeatherForecast)</li><li>[MMM-OpenWeatherMapForecast](https://github.com/MarcLandis/MMM-OpenWeatherMapForecast)</li></ul>**Type:** `number` <br> **Default value:** `-1` |
| `extraDelayLastFrameMs`    | Add an extra delay to pause the animation on the last frame.<br><br>**Type:** `int` <br> **Default value:** `1000` (time in milliseconds)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `extraDelayCurrentFrameMs` | Add an extra delay to pause the animation on the frame for the current weather situation.<br><br>**Type:** `int` <br> **Default value:** `5000` (time in milliseconds)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `invertColors`             | Option to invert the colors of the map tiles. Can be used to display the map in a kind of dark mode.<br><br>**Type:** `boolean` <br> **Default value:** `false`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `markers`                  | Optional list of markers on the map.<br> See examples and Markers-Object documentation below for details. <br><br>**Type:** `array[Marker]` <br> **Default value:** `Sample set`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `mapPositions`             | **Required:** List of zoom/center positions for the map.<br> See examples and MapPosition-Object documentation below for details.<br>💡 **Tip:** You can get the latitude and longitude for your location from the URL bar at [openstreetmap.org](https://www.openstreetmap.org/). <br><br>**Type:** `array[MapPosition]` <br> **Default value:** `Sample set`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `mapHeight`                | Height of the map. Must be string with pixels and "px" postfix. Percentage values won't work.<br><br>**Type:** `string` (pixels) <br> **Default value:** `'420px'`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `mapWidth`                 | Width of the map. Must be a string with pixels and "px" postfix. Percentage values won't work.<br><br>**Type:** `string` (pixels) <br> **Default value:** `'420px'`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `mapUrl`                   | Option to use an alternative map. In most cases you are fine with the default but you can find more maps [here](https://wiki.openstreetmap.org/wiki/Tile_servers).<br><br>**Type:** `string`<br> **Default value:** `'https://a.tile.openstreetmap.de/{z}/{x}/{y}.png'`<br>**Official OSM server:** `'https://tile.openstreetmap.org/{z}/{x}/{y}.png'`<br>**Alternative uncolored map:** `'https://tiles.wmflabs.org/bw-mapnik/{z}/{x}/{y}.png'`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `provider`                 | Radar data provider.<br><br>**Possible values:** `'meteoswiss'`, `'dwd'`, `'rainviewer'`, `'librewxr'`<br>**Type:** `string`<br> **Default value:** `'rainviewer'`<br><br>LibreWXR uses `https://api.librewxr.net` by default. Set `providerUrl` to use a local or self-hosted LibreWXR instance.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `providerUrl`              | Base URL for a LibreWXR instance. Only used when `provider` is `'librewxr'`.<br><br>**Type:** `string`<br> **Default value:** `'https://api.librewxr.net'`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `maxHistoryFrames`         | Maximum number of history frames. There is one frame every 10 minutes. Setting this to 6 would show history radar layers of the last hour until now. If set to -1, all available history frames are shown.<br>As of today, the **API provides 12 history frames** -> 2h.<br><br>**Type:** `int` <br> **Default value:** `6` (1 hour of history to reduce API load)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `maxForecastFrames`        | ⚠️ **CURRENTLY UNAVAILABLE**: RainViewer's free API no longer provides forecast/nowcast data.<br><br>**Type:** `int` <br> **Default value:** `0`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `frameIntervalMinutes`     | Time between two frames for `meteoswiss` and `dwd`, which publish every 5 minutes. With `maxHistoryFrames: 6` and the default of 10 minutes, the last hour is shown.<br><br>**Type:** `int` (multiple of 5) <br> **Default value:** `10`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `showAttribution`          | Shows the data source in the lower right corner of the map. MeteoSwiss and DWD require the source to be named.<br><br>**Type:** `boolean` <br> **Default value:** `true`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `dwdLayer`                 | WMS layer used with `provider: 'dwd'`.<br><br>**Type:** `string` <br> **Default value:** `'dwd:Radar_rv_product_1x1km_ger'` (analysis and nowcast)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `dwdDelayMinutes`          | How far behind real time the newest DWD frame is requested, so it is already published.<br><br>**Type:** `int` <br> **Default value:** `10`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `forecastProvider`         | Forecast frames after the MeteoSwiss frames. `'dwd'` appends the DWD nowcast (up to 2 h, north of Switzerland only). Uses `maxForecastFrames` and `frameIntervalMinutes`.<br><br>**Type:** `'dwd'` or `null` <br> **Default value:** `null`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `localForecast`            | Hourly precipitation bars for one place below the map, from the MeteoSwiss local forecast. See [Local forecast below the map](#local-forecast-below-the-map).<br><br>**Type:** `object` or `null` <br> **Default value:** `null`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `radarOpacity`             | Controls the opacity of the radar layer. Lower values make the radar less prominent over the map.<br><br>**Type:** `number` <br> **Range:** `0` (transparent) - `1` (fully opaque)<br> **Default value:** `1`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `substituteModules`        | (Experimental) If `displayHoursBeforeRain` is set to `0` or higher, you can define a list of module names that are hidden in favor of the map. <br><br>**Type:** `array[string]` <br> **Default value:** `[]` <br> **Example:** `['MMM-Jast', 'calendar']`<br>Legacy alias: `substitudeModules` (deprecated)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `timeFormat`               | Option to override the MagicMirror's global time format to 12 or 24 for this module. <br><br>**Type:** `int` <br> **Default value:** `[Global Config]` or `24`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `updateIntervalInSeconds`  | Update interval for fetching new radar frames from the RainViewer.com API. (New frames are released every 10 minutes) <br><br>**Type:** `int` <br> **Default value:** `600` (10 minutes in seconds to align with API update frequency)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

Forecast availability depends on the selected provider. RainViewer's free API currently does not provide forecast frames, while LibreWXR can provide them when available from its configured data sources.

### Providers

#### MeteoSwiss (Switzerland)

```javascript
provider: 'meteoswiss',
maxHistoryFrames: 6,        // last hour
frameIntervalMinutes: 10,   // 5 for every published frame
mapPositions: [{ lat: 47.48, lng: 8.21, zoom: 8 }]
```

The radar images are rendered in the backend and served by MagicMirror itself under `/MMM-Rain-Map-OGD/meteoswiss/`. They are kept in memory (about 40 frames), the temporary HDF5 file is placed in `/dev/shm` (RAM) and deleted right after reading. Any zoom level can be used; at zoom 9 and above the 1 km grid of the radar becomes visible.

#### MeteoSwiss with DWD forecast

MeteoSwiss publishes no radar forecast as open data. `forecastProvider: 'dwd'` appends the DWD nowcast after the newest MeteoSwiss frame. It covers Germany and the border regions, so south of about Zurich the forecast frames stay empty, and the DWD colour scale differs from the MeteoSwiss one.

```javascript
provider: 'meteoswiss',
forecastProvider: 'dwd',
maxHistoryFrames: 6,
maxForecastFrames: 12,      // 12 x 10 min = 2 hours, the DWD maximum
frameIntervalMinutes: 10
```

#### Local forecast below the map

```javascript
localForecast: {
  postalCode: 5210,          // or pointId (+ pointTypeId: 1 station, 2 postal code, 3 mountain point)
  pointName: 'Windisch',     // optional, when a postal code has several points
  hours: 6,                  // number of hourly bars, 1-24
  showRange: true,           // line from the 10 % to the 90 % quantile on each bar
  updateIntervalMinutes: 15, // a new run is published every hour
  minScaleMm: 2              // bar height scale in mm, grows with the forecast
}
```

Each bar is the precipitation sum of one hour; the first bar is the running hour. The forecast files contain all points of Switzerland (up to 30 MB per parameter). The backend reads them as a stream, keeps only the rows of the chosen point and stops the download once they are read. A file is only downloaded once per hourly run. `node tools/selftest-local.js 5210` checks the point and the forecast on the device. The point list is [ogd-local-forecasting_meta_point.csv](https://data.geo.admin.ch/ch.meteoschweiz.ogd-local-forecasting/ogd-local-forecasting_meta_point.csv).

#### Deutscher Wetterdienst (Germany)

```javascript
provider: 'dwd',
maxHistoryFrames: 6,
maxForecastFrames: 6,       // up to 2 hours ahead
frameIntervalMinutes: 10
```

#### RainViewer and LibreWXR (worldwide)

RainViewer is used by default:

```javascript
provider: 'rainviewer'
```

To use the public LibreWXR service:

```javascript
provider: 'librewxr'
providerUrl: 'https://api.librewxr.net'
```

To use a self-hosted LibreWXR instance, set `providerUrl` to its base URL:

```javascript
provider: 'librewxr'
providerUrl: 'http://192.168.1.20:8080'
```

`providerUrl` is only used with `provider: "librewxr"`. Both providers use the same frame format, so the remaining module configuration is unchanged.

## Update the module

Just enter the module's directory, pull the update and install the dependencies:

```bash
cd ~/MagicMirror/modules/MMM-Rain-Map-OGD
git pull
npm install --omit=dev
```

### Marker Object

Markers are **visual pin icons** placed on the map at specific coordinates. They are purely decorative and do not define the visible map area. A typical use case is marking your home and workplace so you can easily spot them while watching the rain radar.

| Option  | Description                                                                                                                               |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `lat`   | **Required:** Marker's latitude.<br><br>**Type:** `float`                                                                                 |
| `lng`   | **Required:** Marker's longitude.<br><br>**Type:** `float`                                                                                |
| `color` | Marker's color.<br><br>**Possible values:** `'black','blue','gold','green','grey','orange','red','violet','yellow'`<br>**Type:** `string` |

### MapPosition Object

Map positions define the **visible map area** — where the map is centered and at what zoom level. The map cycles through all configured positions, staying at each one for the configured number of animation loops.

| Option  | Description                                                                                                                                                            |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lat`   | **Required:** Position's latitude.<br><br>**Type:** `float`                                                                                                            |
| `lng`   | **Required:** Position's longitude.<br><br>**Type:** `float`                                                                                                           |
| `zoom`  | Either set a zoom level or defaultZoomLevel is used.<br><br>**Range:** `0 (whole world) - 7 (city level)` — limited by RainViewer radar tile API<br>**Type:** `number` |
| `loops` | Number of loops/iterations until the map moves to the next position. If no number is set, a value of `1` is used.<br><br>**Type:** `number`                            |

## Roadmap

See [ROADMAP.md](ROADMAP.md), in particular the planned MeteoSwiss nowcasting map (radar forecast up to 6 hours) once its successor is published as open data.

## Contribution and Development

This module is written in TypeScript and compiled with Rollup.
The source files are located in the `/src` folder.
Compile target files with `node --run build`.

Contribution for this module is welcome!

## Thanks to

- Thanks to all supporters who gave a small [donation](https://www.buymeacoffee.com/jalibu) out of gratitude for my work.
- All testers for their feedback.
- [MMM-RAIN-RADAR by jojoduquartier](https://github.com/jojoduquartier/MMM-RAIN-RADAR) for inspiration.

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE.md) file for details.

## Changelog

All notable changes to this project will be documented in the [CHANGELOG.md](CHANGELOG.md) file.

## Credits

- Original module [MMM-RAIN-MAP](https://github.com/jalibu/MMM-RAIN-MAP) © 2021 Jalibu (Jan Litzenburger), MIT License
- Radar data: MeteoSwiss (Open Government Data), Deutscher Wetterdienst, RainViewer, LibreWXR
- Map: © OpenStreetMap contributors, [Leaflet](https://leafletjs.com/)
