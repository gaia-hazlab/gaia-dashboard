// The staged-stores layer skips STAC items it cannot draw instead of throwing.  Run: node tests/test_stac_footprints.mjs
// Reads stacFootprints() out of site/app.js and runs it against an in-memory catalog.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const src = readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
const def = src.match(/async function stacFootprints[\s\S]*?\n}\n/);
assert.ok(def, "stacFootprints not found in site/app.js");
const square = { type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]] };
const files = {
  "https://x.org/catalog.json": { links: ["a", "b", "c", "d", "e"].map(k => ({ rel: "item", href: `./${k}.json` })) },
  "https://x.org/a.json": { id: "a", geometry: square, bbox: [0, 0, 1, 1], assets: { data: { href: "./a.zarr" } }, properties: { title: "A" } },
  "https://x.org/b.json": { id: "b", geometry: square, bbox: [0, 0, 1, 1], properties: {} },                       // no assets
  "https://x.org/c.json": { id: "c", geometry: square, assets: { data: { href: "./c.zarr" } }, properties: {} },   // no bbox
  "https://x.org/d.json": { id: "d", geometry: square, bbox: [0, 0, -5, 1, 1, 5], assets: { data: { href: "./d.zarr" } } }, // 3D bbox, no properties
  "https://x.org/e.json": { id: "e", bbox: [0, 0, 1, 1], assets: { data: { href: "./e.zarr" } }, properties: {} },          // no geometry
};
const stacFootprints = new Function("getJSON", "abs", "ZARR_VIEWER", "STAC_BROWSER", `${def[0]}; return stacFootprints;`)(
  async u => files[u], (h, b) => new URL(h, b).href, "https://viewer/", "https://browser/");
const fc = await stacFootprints("https://x.org/catalog.json");
assert.deepEqual(fc.features.map(f => f.properties.name), ["A", "d"]);
assert.ok(fc.features[0].properties["open in zarr-viewer"].includes(encodeURIComponent("https://x.org/a.zarr")));
assert.ok(fc.features[1].properties["open in zarr-viewer"].includes("lng=0.5000"), "3D bbox reads west/east correctly");
console.log("ok - staged-store footprints skip items without assets, bbox or geometry");
