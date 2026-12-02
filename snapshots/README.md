# Snapshots

Small GeoJSON copies of project layers that are not yet published as files by the projects themselves.
They are data, not code: nobody edits them by hand. Each one disappears when its project publishes its own
file or STAC collection; the layer in `catalog/<project>.toml` then points at that URL instead.

| Folder | Copied from | Date | Replace when |
|---|---|---|---|
| `cascadia-offshore/` | stations, moment tensors and plate boundaries inlined in the Cascadia Catalog v4 Atlas page, `denolle-lab.github.io/cascadia_obs_ensemble/` (Atlas built 2026-11-22) | 2026-11-26 | the Atlas data moves out of the page into files |
| `coszo/` | `coszo.org/atlas/atlas/sensors.json` and `sites.json` (bundle built 2026-11-16) | 2026-11-26 | COSZO publishes GeoJSON or STAC |
| `mt-rainier/` | receivers, source points and mesh outline from `denolle-lab.github.io/mt-rainier-source-simulation/gfdb/recip_1km_v1/index.json` | 2026-11-26 | the simulator repository publishes a collection |
| `peters-dome/` | `gaia-hazlab/gaia-peters-dome` `docs/atlas/data/` (`scripts/build_atlas.py`, store commit `242d6e1`) | 2026-11-26 | the atlas reads the gaia-cli store directly (gaia-peters-dome#6 review) |

The Cascadia events (172,340, catalog v4) are deliberately absent: the catalog paper is not out.
