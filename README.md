# GAIA dashboard

One 2D map of every GAIA HazLab project. It shows where each project's data are, the light layers
(stations, events, outlines) and who and what is exposed (people, buildings, infrastructure). Clicking a
project, or anything in it, links to that project's own 3D viewer. The 3D viewers live in their projects'
repositories, not here.

The map is built from a static [STAC](https://stacspec.org) catalog. The catalog is written as one small
TOML file per project, so adding a layer or a project means editing a text file, not the page.

**Live:** https://gaia-hazlab.github.io/gaia-dashboard/ (deployed from `main`).

## How it works

```
catalog/*.toml  ──►  build_catalog.py  ──►  _site/stac/*.json  ──►  site/app.js draws the map
(you edit these)     (checks + writes)      (never committed)       (reads the catalog in the browser)
```

1. Each `catalog/<project>.toml` lists the project's extent, its 3D viewer links and its layers.
2. `build_catalog.py` checks every file and writes the STAC catalog into `_site/stac/`, next to a copy of
   `site/` and `snapshots/`.
3. The page (`site/index.html`, `app.js`, `style.css`) reads `stac/catalog.json` and builds the project
   list, the layer menu, the legend and the popups from it. It has no build step and no framework;
   [Leaflet](https://leafletjs.com) 1.9.4 is the only library.
4. GitHub Actions runs the tests, builds `_site/` and deploys it to Pages on every push to `main`.

## Run it on your computer

Needs Python 3.11 or newer, nothing else.

```bash
python3 build_catalog.py                     # writes _site/
python3 -m http.server --directory _site 8000
```

Open http://localhost:8000. Useful links: `?project=peters-dome`, `?card=mt-rainier` (a project card),
`?on=eal-earthquake,bridges` (turn layers on by id).

Run the tests: `python3 -m unittest discover -s tests -v` (13 checks) and `node tests/test_popup_links.mjs`
(7 cases; Node is the only other tool, and only for this test). Both take under a second.

## Common tasks

**Add a layer to a project.** Append a `[[layers]]` block to `catalog/<project>.toml`:

```toml
[[layers]]
id = "gnss-stations"                       # unique within the project; used in ?on=
title = "GNSS stations (412)"
group = "Ground-based sensors"             # menu section
subgroup = "Geodetic"                      # heading inside the section
geojson = "https://example.org/gnss.geojson"
provider = "EarthScope"
style = { kind = "points", color = "#2a78d6" }
```

Then `python3 build_catalog.py`, reload the page, run the tests, open a pull request.

**Add a project.** Copy the smallest file (`catalog/coszo.toml`), change `id` (it must equal the file name),
`title`, `description`, `bbox` (west, south, east, north), `view` and `layers`, and add the id to
`projects` in `catalog/catalog.toml`. Put the project's viewers in `links` with `rel = "alternate"`: its 3D
viewer, and its Zarr store in [zarr-viewer](https://source-cooperative.github.io/zarr-viewer/) if gaia-cli
staged one. The card and every popup then link to them. Put the curated dataset behind the project in
`links` too: its repository and its published copy (Hugging Face) with `rel = "via"`, its DOI with
`rel = "cite-as"`; the card lists them under "Data". A project whose data are not published yet gets
a footprint, its viewer link and `status` rows, nothing copied (`catalog/cook-inlet-das.toml`).

**Staged data.** Every store staged with gaia-cli is listed in its STAC catalog
(`https://s3.kopah.uw.edu/gaia-scratch/gaia-cli/catalog.json`). The "Staged data" layer reads that catalog
when it is switched on and draws one footprint per store; the popup opens the store in zarr-viewer, in a
[STAC browser](https://browser.moregeo.it/external/s3.kopah.uw.edu/gaia-scratch/gaia-cli/catalog.json),
or as raw STAC JSON. A newly staged store appears without a change here. Try `?on=staged-stores`.

**Update the Washington station layers.** They come from
[gaia-hazlab/catalog](https://github.com/gaia-hazlab/catalog) at a pinned commit. Change `gaia_catalog`
in `catalog/catalog.toml` to the new commit and rebuild. Pinning means the map never changes by itself.

**Replace a snapshot.** When a project publishes its own file, point the layer's `geojson` at that URL and
delete the copy in `snapshots/` (see `snapshots/README.md` for where each one came from).

## Layer reference

Every layer has `id`, `title`, `group`, `subgroup` and **exactly one** source:

| Source key | Value | Drawn as |
|---|---|---|
| `geojson` | http(s) URL or `snapshots/...` path; `{name}` expands from `[refs]` | points, lines or polygons |
| `cog` | URL of a cloud-optimized GeoTIFF, with `render = { rescale = [[min, max]], colormap_name = "viridis", nodata = "nan" }` | tiles from titiler.xyz |
| `wms` | `{ href = "...", layers = ["..."], dimensions = { TIME = "2025-01-01" } }` | WMS tiles |
| `xyz` | tile URL with `{z}/{x}/{y}` | tiles |
| `stac` | URL of a STAC catalog whose items are Zarr stores (gaia-cli) | one footprint per store, popup links to zarr-viewer |
| `status` | text such as `"layer coming soon"` instead of a source | a greyed-out menu row |

Optional: `provider` (shown under the title), `on = true` (on when the project opens), `start`/`end`
(ISO dates; default to the project's), `style`.

`style.kind` decides how vector features look:

| kind | Keys | Looks like |
|---|---|---|
| `points` | `color`, optional `symbol` | 8 px circle with a black edge, or the sensor marker |
| `markers` | `color`, `radius` | circle of a fixed radius |
| `events` | `color`, `size_by` (a property), `size_scale = "sqrt"` with `size_k`, or linear with `size_offset` | circle sized by magnitude, power, ... |
| `lines` | `color`, `weight`, `dash` | lines |
| (none) | `color`, `weight`, `fill`, `fillOpacity` | polygon outlines or fills |
| `choropleth` | `property`, `breaks` (n values), `colors` (n + 1), `unit` (`"$"` or `"$/yr"`) | filled polygons and a legend |
| `categorical` | `property`, `values = { value = color }`, optional `labels`, `symbols` | one colour per value and a legend |

## Markers

The same sensor gets the same marker here and in every GAIA 3D atlas, 12 px on screen at any zoom:

| Sensor | `symbol` | Marker |
|---|---|---|
| Seismometer | `triangle-up` | ▲ black 1 px edge |
| Infrasound | `triangle-down` | ▼ black 1 px edge |
| Other point sensors | none | ● 8 px circle, black 1 px edge |

Upright triangles for seismometers are the common convention. Infrasound has none (the IMS network is drawn
with inverted triangles in seismo-acoustic papers, the Alaska Earthquake Center uses circles, an AVO map
uses diamonds); the inverted triangle pairs ground and air sensors. A test enforces it.

## What is in this repository

| Path | Lines | What |
|---|---|---|
| `site/app.js` | 285 | the map: popups, markers, styles and legend, STAC item to Leaflet layer, staged stores, menu, overview, boot |
| `site/style.css`, `site/index.html` | 134 | look and page skeleton |
| `build_catalog.py` | 160 | TOML to STAC, with checks; standard library only |
| `catalog/*.toml` | about 540 | the content: 6 projects and 2 shared collections (exposure, staged data), 49 layers |
| `tests/` | 115 | the checks listed below (Python, plus one Node file for popup links) |
| `snapshots/` | data | GeoJSON copied from projects that do not publish files yet |
| `.github/workflows/pages.yml` | 50 | test, build, deploy |

What the tests check: the build runs; every project is in the catalog; every layer has exactly one source;
every link is http(s) or a file that ships with the site; a `stac` layer becomes a catalog asset; ids are unique; sensor markers follow the
convention; the builder refuses two sources, no source, a `javascript:` URL (in a layer or a project link),
a project link without an http(s) `href`, and an unknown marker; popups turn only http(s) URLs into links
(`javascript:` and `data:` stay text); the staged-stores layer skips STAC items without a data asset, a bbox
or a geometry (`node tests/test_stac_footprints.mjs`).
What they do not check: that remote services answer (the gaia-cli catalog among them), and how the page looks. Before merging a change to
`site/`, open the page and click a project label, a feature and a layer toggle.

## Decisions on record

- **Static catalog, built in CI.** No server, no database. The generated STAC is not committed, so pull
  requests stay small.
- **TOML, not code, for content.** A layer is six to ten lines anyone can read.
- **Live services where they exist.** Exposure layers query FEMA, EIA, BTS and NASA services directly (one
  request each, all under their 2,000-record limit). Station layers from gaia-hazlab/catalog are pinned to a
  commit. Snapshots are temporary.
- **Two catalogs, two jobs.** The gaia-cli catalog describes Zarr stores and nothing else; this
  repository's catalog holds the projects, their context layers and the links to their curated datasets
  (review of gaia-hazlab/gaia-hazlab.github.io#65, 2026-12-03).
- **One repository per curated dataset.** A dataset (Peters Dome) has its own repository and a published
  store; gaia-cli stays the framework that stages it. The dashboard only links to them.
- **Staged stores are read live, not pinned.** The gaia-cli catalog changes whenever a store is staged
  or removed, and following it is the point; the layer says the stores may be temporary.
- **No build tools for the page.** Plain HTML, CSS and one script, so it still works in five years.

Open questions and history: gaia-hazlab/gaia-hazlab.github.io#65 (the mockup and its review) and #66.

## Licence

MIT, see `LICENSE`. Data layers keep their providers' terms; each layer names its provider.
