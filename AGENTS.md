# AGENTS.md

Instructions for AI coding agents working in this repository. People should read `README.md`; everything
an agent needs that is not there is here. Keep this repository maintainable by a person without AI: small,
plain, no new tools.

## What this is

A static 2D map of every GAIA HazLab project. `catalog/*.toml` (content) is turned into a STAC 1.1.0
catalog by `build_catalog.py`; `site/app.js` reads that catalog in the browser with Leaflet 1.9.4.
Deployed to GitHub Pages by `.github/workflows/pages.yml`.

## Commands

```bash
python3 build_catalog.py                          # build _site/ (fails loudly on a bad TOML)
python3 -m unittest discover -s tests -v          # 13 checks, < 1 s
node tests/test_popup_links.mjs                    # popup links are http(s) only
node tests/test_stac_footprints.mjs                # staged-store layer skips incomplete STAC items
python3 -m http.server --directory _site 8000     # view at http://localhost:8000
```

Run the build and both tests before every commit. Python 3.11+, standard library only; Node only for the
popup-link test.

## Invariants (do not break)

1. **No dependencies.** The builder and the tests use the standard library only. The page uses Leaflet from
   unpkg with its SRI hash, nothing else. No npm, no bundler, no framework, no new CDN.
2. **Never commit `_site/`** or any generated STAC. It is built in CI.
3. **Content lives in TOML.** Add or change layers and projects in `catalog/`, never in `site/` or the
   builder. A project's file name equals its `id` and the id is listed in `catalog/catalog.toml`.
4. **Exactly one source per layer** (`geojson`, `cog`, `stac`, `wms`, `xyz`) or a `status`.
5. **Links are http(s)** or files under `snapshots/`. Popup links are built only from http(s) URLs
   (`extractUrl` in `site/app.js`); keep it that way.
6. **Pin upstream refs.** URLs into other repositories use a `{name}` from `[refs]` in `catalog/catalog.toml`,
   pinned to a commit SHA, never to `refs/heads/main`. One exception: the `stac` layer in
   `catalog/staged.toml` reads the live gaia-cli catalog on purpose (README, "Decisions on record").
7. **Markers:** seismometer `triangle-up`, infrasound `triangle-down`, black edge, 12 px. Other point
   sensors are 8 px circles. A test enforces it.
8. **Viewers stay out.** This page links to 3D viewers and to zarr-viewer (`rel = "alternate"`); it does
   not render 3D or read Zarr.
9. **Size budget.** `site/app.js` under 300 lines, `build_catalog.py` under 200. If a change needs more,
   say why in the pull request; prefer removing code.

## File map

| File | Responsibility |
|---|---|
| `catalog/catalog.toml` | project order, pinned `[refs]` |
| `catalog/<project>.toml` | one project: extent, view, links, layers |
| `build_catalog.py` | validate TOML, write STAC items, collections and the root catalog into `_site/stac/` |
| `site/app.js` | sections in order: helpers, popups, markers, styles and legend, `layerFor` (STAC item to Leaflet layer), `stacFootprints` (gaia-cli catalog to footprints), menu, overview, project view, boot |
| `site/style.css`, `site/index.html` | look and skeleton |
| `snapshots/` | copied GeoJSON, provenance in `snapshots/README.md`; data, do not edit by hand |
| `tests/test_catalog.py` | builder and catalog checks |
| `tests/test_popup_links.mjs` | `extractUrl` keeps popup links to http(s) |

## STAC fields the page reads

Item: `properties.title`, `gaia:group`, `gaia:subgroup`, `gaia:on`, `gaia:style`, `gaia:status`,
`providers[0].name`, `renders.default` (render extension); `assets.data.href` and `.type`
(`application/json` means a remote STAC catalog of Zarr stores, read by `stacFootprints`); links with
`rel` `wms` (`wms:layers`, `wms:dimensions`) or `xyz` (web-map-links extension).
Collection: `title`, `description`, `extent.spatial.bbox[0]`, `gaia:view` (`center`, `zoom`, optional
`label = "ne"`), `gaia:role = "context"` (shared layers, no footprint; several allowed), links `alternate` (3D
viewers, zarr-viewer), `via` (dataset repository, published dataset) and `cite-as` (DOI), all http(s)
and `item`. If you add a field, document it in `README.md` ("Layer reference") in the same commit.

## Before you open a pull request

- Build and tests pass.
- If `site/` changed: serve `_site/`, then click a project label (card opens with its 3D links), "Show its
  2D layers here", one feature popup, and one layer toggle. Say in the pull request that you did.
- Keep the description short: what changed, how to check it, which files to read. Generated or copied
  files do not count toward review size; hand-written lines do.
