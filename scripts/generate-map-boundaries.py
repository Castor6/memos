# /// script
# requires-python = ">=3.11"
# dependencies = ["shapely==2.1.2"]
# ///
"""Regenerate the offline map provider lookup with uv run scripts/generate-map-boundaries.py."""

import hashlib
import json
from pathlib import Path
import sqlite3
import subprocess
from urllib.request import urlopen

import shapely


SOURCE = "https://huggingface.co/buckets/geodataset/terrae/resolve/full/adm0/2026.10/places/high/reference/polygons/CHN.gpkg"
SHA256 = "3c61af3582ef634952ac8a53740876eede5ac7a380c1aa3307fe05f0f045c148"
WEB = Path(__file__).resolve().parents[1] / "web"
OUTPUT = WEB / "src/components/map/mainland.json"
SCALE = 10_000


def load_land():
    with urlopen(SOURCE, timeout=60) as response:
        data = response.read()
    if hashlib.sha256(data).hexdigest() != SHA256:
        raise ValueError("Terrae checksum mismatch")
    with sqlite3.connect(":memory:") as db:
        db.deserialize(data)
        (geom,) = db.execute("SELECT geom FROM reference").fetchone()
    # This GeoPackage uses an 8-byte header and a 32-byte XY envelope before the WKB.
    if geom[:8] != b"GP\x00\x03\xe6\x10\x00\x00":
        raise ValueError("Expected a WGS84 GeoPackage with an XY envelope")
    return shapely.from_wkb(geom[40:])


def encode(ring):
    # Delta encoding keeps the static bundle small without rounding the user's point.
    values = []
    x = y = 0
    for lng, lat in ring.coords:
        next_x, next_y = round(lng * SCALE), round(lat * SCALE)
        values.extend((next_x - x, next_y - y))
        x, y = next_x, next_y
    return values


def generate():
    # Skip tiny offshore islets. Preserve much more detail at the two densely
    # populated land crossings. The boxes control simplification, never membership.
    land = shapely.MultiPolygon([p for p in load_land().geoms if p.area >= 0.00005 and p.bounds[3] >= 18])
    crossings = shapely.union_all([shapely.box(113.48, 22.1, 113.61, 22.25), shapely.box(113.87, 22.45, 114.35, 22.62)])
    general = land.difference(crossings).simplify(0.006)
    detailed = land.intersection(crossings).simplify(0.0002)
    area = shapely.set_precision(general.union(detailed), 1 / SCALE)
    bands = []
    for lat in range(18, 54):
        strip = area.intersection(shapely.box(73, lat, 135, lat + 1))
        bands.append([encode(ring) for polygon in shapely.get_parts(strip) for ring in shapely.get_rings(polygon)])

    lookup = {
        "attribution": "© OpenStreetMap contributors; Terrae 2026.10 (adapted for map service selection)",
        "source": SOURCE,
        "license": "https://opendatacommons.org/licenses/odbl/1-0/",
        "scale": SCALE,
        "minLat": 18,
        "bands": bands,
    }
    OUTPUT.write_text(json.dumps(lookup, ensure_ascii=False), encoding="utf-8")
    subprocess.run(["corepack", "pnpm", "exec", "biome", "format", "--write", OUTPUT], cwd=WEB, check=True)


if __name__ == "__main__":
    generate()
