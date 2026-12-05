"""Build the dashboard into _site/: the page from site/, the STAC catalog from catalog/*.toml, and snapshots/.

Standard library only (Python 3.11+). Usage:  python3 build_catalog.py
Every check raises SystemExit with the file and layer at fault, so a broken TOML never reaches the page.
"""

import json
import shutil
import tomllib
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / "_site"
STAC_VERSION = "1.1.0"
RENDER = "https://stac-extensions.github.io/render/v2.0.0/schema.json"
WEB_MAP_LINKS = "https://stac-extensions.github.io/web-map-links/v1.2.0/schema.json"
COG = "image/tiff; application=geotiff; profile=cloud-optimized"
ASSET_TYPES = {"geojson": "application/geo+json", "cog": COG,
               "stac": "application/json"}         # stac: a remote STAC catalog of Zarr stores (gaia-cli)
SOURCES = (*ASSET_TYPES, "wms", "xyz")              # a layer has exactly one, or a `status` instead
SYMBOLS = {"triangle-up", "triangle-down"}          # GAIA marker convention (README, "Markers")


def fail(where, msg):
    raise SystemExit(f"{where}: {msg}")


def polygon(b):
    w, s, e, n = b
    return {"type": "Polygon", "coordinates": [[[w, s], [e, s], [e, n], [w, n], [w, s]]]}


def bbox_of(path):
    """Bounding box of a GeoJSON file, padded by 0.02 degrees."""
    xs, ys = [], []

    def walk(c):
        if isinstance(c[0], (int, float)):
            xs.append(c[0])
            ys.append(c[1])
        else:
            for x in c:
                walk(x)
    for f in json.loads(path.read_text())["features"]:
        walk(f["geometry"]["coordinates"])
    return [round(min(xs) - 0.02, 3), round(min(ys) - 0.02, 3), round(max(xs) + 0.02, 3), round(max(ys) + 0.02, 3)]


def resolve(href, refs, where):
    """Expand {ref} names; allow only http(s) URLs or files under snapshots/."""
    href = href.format(**refs)
    if href.startswith(("https://", "http://")):
        return href, None
    path = HERE / href
    if not href.startswith("snapshots/") or not path.is_file():
        fail(where, f"{href!r} is neither an http(s) URL nor a file under snapshots/")
    return "../../../" + href, path                  # relative to stac/<project>/<layer>/<layer>.json


def build_item(p, layer, refs, where):
    sources = [k for k in SOURCES if k in layer]
    if len(sources) + ("status" in layer) != 1:
        fail(where, f"needs exactly one of {SOURCES} or `status`, has {sources + (['status'] if 'status' in layer else [])}")
    style = layer.get("style", {})
    if style.get("symbol") and style["symbol"] not in SYMBOLS:
        fail(where, f"symbol {style['symbol']!r} not in {sorted(SYMBOLS)}")
    bbox, assets, links, exts = p["bbox"], {}, [], []
    props = {"title": layer["title"], "datetime": None, "start_datetime": layer.get("start", p.get("start")),
             "end_datetime": layer.get("end", p.get("end")), "gaia:group": layer["group"],
             "gaia:subgroup": layer["subgroup"], "gaia:on": layer.get("on", False)}
    if style:
        props["gaia:style"] = style
    if "status" in layer:
        props["gaia:status"] = layer["status"]
    if "provider" in layer:
        props["providers"] = [{"name": layer["provider"], "roles": ["producer"]}]
    kind = next((k for k in ASSET_TYPES if k in layer), None)
    if kind:
        href, local = resolve(layer[kind], refs, where)
        if local is not None and kind == "geojson":
            bbox = bbox_of(local)
        assets["data"] = {"href": href, "type": ASSET_TYPES[kind], "title": layer["title"], "roles": ["data"]}
    if "render" in layer:
        props["renders"] = {"default": {"title": layer["title"], "assets": ["data"], **layer["render"]}}
        exts.append(RENDER)
    if "wms" in layer:
        w = layer["wms"]
        links.append({"rel": "wms", "href": w["href"], "type": "image/png", "title": layer["title"],
                      "wms:layers": w["layers"], "wms:transparent": True,
                      **({"wms:dimensions": w["dimensions"]} if "dimensions" in w else {})})
        exts.append(WEB_MAP_LINKS)
    if "xyz" in layer:
        links.append({"rel": "xyz", "href": layer["xyz"], "type": "image/png", "title": layer["title"]})
        exts.append(WEB_MAP_LINKS)
    return {"type": "Feature", "stac_version": STAC_VERSION, "stac_extensions": exts, "id": layer["id"],
            "collection": p["id"], "bbox": bbox, "geometry": polygon(bbox), "properties": props,
            "links": [{"rel": r, "href": h, "type": "application/json"}
                      for r, h in (("collection", "../collection.json"), ("parent", "../collection.json"),
                                   ("root", "../../catalog.json"))] + links,
            "assets": assets}


def build_collection(p, items):
    for link in p.get("links", []):
        href = link.get("href") if isinstance(link, dict) else None
        if not isinstance(href, str) or not href.lower().startswith(("https://", "http://")):
            fail(f"catalog/{p['id']}.toml", f"link {link!r} has no http(s) href")
    c = {"type": "Collection", "stac_version": STAC_VERSION, "stac_extensions": [], "id": p["id"],
         "title": p["title"], "description": p["description"], "license": "other",   # STAC 1.1: non-SPDX
         "extent": {"spatial": {"bbox": [p["bbox"]]}, "temporal": {"interval": [[p.get("start"), p.get("end")]]}},
         "gaia:view": p["view"],
         "links": [{"rel": "root", "href": "../catalog.json", "type": "application/json"},
                   {"rel": "parent", "href": "../catalog.json", "type": "application/json"},
                   *[{**l, "type": "text/html"} for l in p.get("links", [])],
                   *[{"rel": "item", "href": f"./{i['id']}/{i['id']}.json", "type": "application/geo+json",
                      "title": i["properties"]["title"]} for i in items]]}
    for key in ("role", "derived_from"):
        if key in p:
            c[f"gaia:{key}"] = p[key]
    return c


def write(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, indent=1, ensure_ascii=False) + "\n")


def main():
    root_cfg = tomllib.loads((HERE / "catalog" / "catalog.toml").read_text())
    files = {f.stem for f in (HERE / "catalog").glob("*.toml")} - {"catalog"}
    if files != set(root_cfg["projects"]):
        fail("catalog/catalog.toml", f"`projects` {root_cfg['projects']} does not match the files {sorted(files)}")
    shutil.rmtree(OUT, ignore_errors=True)
    shutil.copytree(HERE / "site", OUT)
    shutil.copytree(HERE / "snapshots", OUT / "snapshots")
    root = {"type": "Catalog", "stac_version": STAC_VERSION, "id": "gaia-dashboard", "title": root_cfg["title"],
            "description": root_cfg["description"],
            "links": [{"rel": "root", "href": "./catalog.json", "type": "application/json"}]}
    seen = set()
    for pid in root_cfg["projects"]:
        p = tomllib.loads((HERE / "catalog" / f"{pid}.toml").read_text())
        if p["id"] != pid:
            fail(f"catalog/{pid}.toml", f"id {p['id']!r} differs from the file name")
        items = []
        for layer in p["layers"]:
            where = f"catalog/{pid}.toml, layer {layer.get('id')!r}"
            if (pid, layer["id"]) in seen:
                fail(where, "duplicate id")
            seen.add((pid, layer["id"]))
            items.append(build_item(p, layer, root_cfg["refs"], where))
        write(OUT / "stac" / pid / "collection.json", build_collection(p, items))
        for it in items:
            write(OUT / "stac" / pid / it["id"] / f"{it['id']}.json", it)
        root["links"].append({"rel": "child", "href": f"./{pid}/collection.json", "type": "application/json",
                              "title": p["title"]})
        print(f"{pid}: {len(items)} layers")
    write(OUT / "stac" / "catalog.json", root)


if __name__ == "__main__":
    main()
