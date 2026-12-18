"""Creates a small synthetic ODIM HDF5 composite in the layout MeteoSwiss
uses for its open radar data (Swiss LV95 grid, 1 km, 710 x 640 pixels).

It contains a single rain cell centred on Brugg AG (LV95 2658000 / 1259000)
so the tests can check that decoding and reprojection place it correctly.

Usage: python3 tests/fixtures/make_odim_fixture.py
Requires: h5py, numpy
"""

import h5py
import numpy as np

XSIZE, YSIZE, SCALE = 710, 640, 1000.0
E0, N0 = 2255000.0, 1480000.0  # upper left corner of the grid
GAIN, OFFSET, NODATA, UNDETECT = 0.5, 0.0, 255, 0


def lv95_to_wgs84(east, north):
    y = (east - 2600000) / 1e6
    x = (north - 1200000) / 1e6
    lam = 2.6779094 + 4.728982 * y + 0.791484 * y * x + 0.1306 * y * x * x - 0.0436 * y ** 3
    phi = 16.9023892 + 3.238272 * x - 0.270978 * y * y - 0.002528 * x * x - 0.0447 * y * y * x - 0.014 * x ** 3
    return phi * 100 / 36, lam * 100 / 36


data = np.full((YSIZE, XSIZE), UNDETECT, dtype=np.uint8)
cols = np.arange(XSIZE)
rows = np.arange(YSIZE)
cc, rr = np.meshgrid(cols, rows)
east = E0 + (cc + 0.5) * SCALE
north = N0 - (rr + 0.5) * SCALE
dist = np.hypot(east - 2658000, north - 1259000)
rate = np.where(dist < 15000, 20.0 * (1 - dist / 15000), 0)  # up to 20 mm/h
data = np.where(rate > 0, np.round(rate / GAIN), UNDETECT).astype(np.uint8)
data[:5, :] = NODATA  # a band of missing data at the top

with h5py.File("tests/fixtures/odim_synthetic.h5", "w") as f:
    what = f.create_group("what")
    what.attrs["object"] = np.bytes_("COMP")
    what.attrs["date"] = np.bytes_("20261217")
    what.attrs["time"] = np.bytes_("235000")
    where = f.create_group("where")
    where.attrs["projdef"] = np.bytes_("+proj=somerc +lat_0=46.9524055555556 +lon_0=7.43958333333333 +k_0=1 +x_0=2600000 +y_0=1200000 +ellps=bessel +units=m +no_defs")
    where.attrs["xsize"] = np.int64(XSIZE)
    where.attrs["ysize"] = np.int64(YSIZE)
    where.attrs["xscale"] = np.float64(SCALE)
    where.attrs["yscale"] = np.float64(SCALE)
    for name, (e, n) in {
        "UL": (E0, N0),
        "UR": (E0 + XSIZE * SCALE, N0),
        "LL": (E0, N0 - YSIZE * SCALE),
        "LR": (E0 + XSIZE * SCALE, N0 - YSIZE * SCALE),
    }.items():
        lat, lon = lv95_to_wgs84(e, n)
        where.attrs[name + "_lat"] = np.float64(lat)
        where.attrs[name + "_lon"] = np.float64(lon)
    ds = f.create_group("dataset1")
    ds.create_group("what").attrs["product"] = np.bytes_("COMP")
    d1 = ds.create_group("data1")
    dw = d1.create_group("what")
    dw.attrs["quantity"] = np.bytes_("RATE")
    dw.attrs["gain"] = np.float64(GAIN)
    dw.attrs["offset"] = np.float64(OFFSET)
    dw.attrs["nodata"] = np.float64(NODATA)
    dw.attrs["undetect"] = np.float64(UNDETECT)
    d1.create_dataset("data", data=data, compression="gzip", compression_opts=6)

print("written tests/fixtures/odim_synthetic.h5")
