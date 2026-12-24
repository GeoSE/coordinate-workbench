<div dir="rtl">

# Coordinate Workbench

כלי גאוגרפי שרץ בדפדפן, בלי התקנה ובלי הרשמה: **https://geose.github.io/coordinate-workbench/**

- המרת קואורדינטות בין WGS84 ‏(DD, DMS, DDM) לרשתות ישראל EPSG:2039 ו-EPSG:6991, וקליטת קישורי Google Maps ו-Waze.
- ניהול טבלאות נקודות: ייבוא וייצוא של CSV, Excel, GeoJSON, KML, GPX, וייבוא Shapefile.
- מפה עם שמורות טבע וגנים, שכבות GIS מקובץ או משירות, וצילומי Sentinel-2.
- חתך גבהים, מדידות, ניתוח מרחבי וייצוא מפות ל-PNG ול-PDF.

הקבצים והנקודות מעובדים בדפדפן. בחירת מפה או שירות מקוון, ולחיצה על המפה (לקבלת גובה), שולחות בקשה לשירות המתאים.

## דיוק

ההמרות נבדקו מול PROJ 9.8.1 ב-510 נקודות, בסטייה מרבית של 0.13 מ"מ. זהו דיוק החישוב: הדיוק המוצהר של ההתמרות הוא 0.5 מ' ל-EPSG:2039 ‏(EPSG:9676) ו-0.1 מ' ל-EPSG:6991 ‏(EPSG:9189). הכלי אינו מיועד לעבודה קדסטרית, ושכבת השמורות אינה מסמך סטטוטורי.

</div>

## Structure

Static site, no build step. `index.html` loads plain scripts from `js/`.

| Path | Content |
|---|---|
| `js/geodesy.js`, `js/parse.js` | Coordinate engine and input parser (no DOM, no network) |
| `js/map.js`, `js/layers.js`, `js/raster.js`, `js/sat.js` | Map, GIS layers, GeoTIFF/COG access, Sentinel-2 |
| `js/io.js`, `js/export.js`, `js/geocode.js` | Import/export, map export, offline place lookup |
| `js/store.js`, `js/ui.js`, `js/core.js` | State, interface, shared helpers |
| `data/` | Offline map data (TopoJSON / JSON) |
| `vendor/` | Third-party libraries |

To run locally: `python -m http.server`, then open `http://localhost:8000`.

## Data sources

| Data | Source and terms |
|---|---|
| Borders, coast, lakes, rivers, roads | Natural Earth (public domain) |
| Places | Israel Central Bureau of Statistics via `arikw/israeli-localities`; GeoNames (CC BY 4.0) |
| Reserves and parks | Israel Nature and Parks Authority layer of 11 Jan 2026, via `almog/inpa-boundaries`, simplified to about 3 m |
| Base maps | OpenStreetMap (ODbL), HOT/OSM France, OpenTopoMap (CC BY-SA), Esri World Imagery, EOxCloudless 2025 (CC BY-NC-SA 4.0, non-commercial) |
| Sentinel-2 L2A | Copernicus, via Element 84 Earth Search |
| Elevation, land cover, burned area | Copernicus DEM GLO-30, ESA WorldCover 2021, MODIS MCD64A1, via Microsoft Planetary Computer |
| Climate | NASA POWER |

## Libraries

OpenLayers (BSD-2), proj4js (MIT), GeographicLib (MIT), geotiff.js (MIT), shpjs (MIT), SheetJS CE (Apache-2.0), jsPDF (MIT).

## License

The code in this repository is under the MIT license (`LICENSE`). It does not cover the libraries in `vendor/`, the data in `data/`, or the online services: each keeps its own terms, listed above.
