"""Checks for the catalog builder. Standard library only:  python3 -m unittest discover -s tests -v

What is checked: the build runs; every layer has exactly one source; every link is http(s) or a file that
ships with the site; ids are unique; sensor markers follow the GAIA convention; bad input is refused.
"""

import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import build_catalog as bc  # noqa: E402

SITE = ROOT / "_site"


class BuiltCatalog(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        bc.main()
        cls.root = json.loads((SITE / "stac" / "catalog.json").read_text())
        cls.items = [json.loads(p.read_text()) for p in sorted((SITE / "stac").glob("*/*/*.json"))]

    def test_every_project_in_root(self):
        children = [l["href"].split("/")[1] for l in self.root["links"] if l["rel"] == "child"]
        self.assertEqual(children, ["washington", "cascadia-offshore", "coszo", "mt-rainier", "peters-dome", "cook-inlet-das", "exposure", "staged"])

    def test_one_source_per_layer(self):
        for it in self.items:
            with self.subTest(item=it["id"]):
                n = len(it["assets"]) + sum(l["rel"] in ("wms", "xyz") for l in it["links"])
                self.assertEqual(n, 0 if "gaia:status" in it["properties"] else 1)

    def test_links_are_http_or_shipped_files(self):
        for p in sorted((SITE / "stac").glob("*/*/*.json")):
            it = json.loads(p.read_text())
            hrefs = [a["href"] for a in it["assets"].values()] + [l["href"] for l in it["links"] if l["rel"] in ("wms", "xyz")]
            for h in hrefs:
                with self.subTest(item=it["id"], href=h[:60]):
                    self.assertTrue(h.startswith("https://") or h.startswith("http://") or (p.parent / h).resolve().is_file())

    def test_stac_source_is_a_catalog_asset(self):
        """A `stac` layer becomes a data asset of type application/json, which app.js reads as a catalog."""
        it = next(i for i in self.items if i["id"] == "staged-stores")
        self.assertEqual(it["assets"]["data"]["type"], "application/json")
        self.assertTrue(it["assets"]["data"]["href"].startswith("https://"))

    def test_ids_unique_within_project(self):
        keys = [(it["collection"], it["id"]) for it in self.items]
        self.assertEqual(len(keys), len(set(keys)))

    def test_sensor_markers(self):
        """Seismometers are upright triangles, infrasound inverted triangles (README, "Markers")."""
        for it in self.items:
            title = it["properties"]["title"].lower()
            symbol = it["properties"].get("gaia:style", {}).get("symbol")
            if "infrasound" in title and "gaia:status" not in it["properties"]:
                self.assertEqual(symbol, "triangle-down", it["id"])
            elif any(w in title for w in ("seismometer", "seismic station", "receivers")):
                self.assertEqual(symbol, "triangle-up", it["id"])


class RefusesBadInput(unittest.TestCase):
    P = {"id": "p", "bbox": [0, 0, 1, 1]}
    BASE = {"id": "x", "title": "X", "group": "G", "subgroup": "S"}

    def build(self, **layer):
        return bc.build_item(self.P, {**self.BASE, **layer}, {}, "test")

    def test_two_sources(self):
        with self.assertRaises(SystemExit):
            self.build(geojson="https://a.org/x.geojson", xyz="https://a.org/{z}/{x}/{y}.png")

    def test_no_source(self):
        with self.assertRaises(SystemExit):
            self.build()

    def test_script_url(self):
        with self.assertRaises(SystemExit):
            self.build(geojson="javascript:alert(1)")

    def test_project_link_not_http(self):
        with self.assertRaises(SystemExit):
            bc.build_collection({**self.P, "links": [{"rel": "via", "href": "javascript:alert(1)", "title": "x"}]}, [])

    def test_project_link_malformed(self):
        for bad in ({"rel": "via", "title": "no href"}, {"rel": "via", "href": 42}, "https://a.org/not-a-table"):
            with self.subTest(link=bad), self.assertRaises(SystemExit):
                bc.build_collection({**self.P, "links": [bad]}, [])

    def test_project_link_scheme_is_case_insensitive(self):
        c = bc.build_collection({**self.P, "title": "P", "description": "", "view": {}, "links": [{"rel": "via", "href": "HTTPS://a.org/x", "title": "x"}]}, [])
        self.assertTrue(any(l["href"] == "HTTPS://a.org/x" for l in c["links"]))

    def test_unknown_symbol(self):
        with self.assertRaises(SystemExit):
            self.build(geojson="https://a.org/x.geojson", style={"kind": "points", "symbol": "star"})


if __name__ == "__main__":
    unittest.main()
