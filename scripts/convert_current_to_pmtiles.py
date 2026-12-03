#!/usr/bin/env python3
"""Convert current (post-2025) Vietnam boundaries to PMTiles vector tiles.

Inputs (outside the repo, see that folder's README for provenance):
  ~/workspace/quancu-tinhcu-data/current/{provinces,wards}-{2025,2026}.geojson
  Source: thanglequoc/vietnamese-provinces-database (MIT), geometry derived
  from the sapnhap.bando.com.vn Vietnam Administrative Units Reference Map.

Outputs (data/pmtiles/):
  current-provinces-2025.pmtiles  34 provinces, z4-8
  current-wards-2025.pmtiles      3321 commune-level units, z8-10
  current-provinces-2026.pmtiles  34 provinces, z4-8
  current-wards-2026.pmtiles      3321 commune-level units, z8-10

Same tiling recipe as convert_to_pmtiles.py: tiles stop 2 zooms early and
MapLibre overzooms them, geometry simplified at zoom+2 detail, extent
16384, clip pad 64/16384, boundary *_lines layers for strokes (no
tile-edge segments), one *_labels point per feature (no duplicate labels).

Ward tiles stop at z10 (geometry simplified at z12 detail, overzoomed
for display z11-12): z11/z12 tiles took the archive to ~11/~18 MB for
little visual gain under overzoom.

Geometry is identical between the 2025 and 2026 vintages (2026 changes
are status/type promotions on unchanged area), so simplified geometry is
cached across vintages by feature code.

Dependencies: shapely, mercantile, mapbox-vector-tile, pmtiles
"""

import gzip
import json
from pathlib import Path

import mapbox_vector_tile
import mercantile
from pmtiles.tile import Compression, TileType, zxy_to_tileid
from pmtiles.writer import Writer
from shapely.geometry import shape
from shapely.strtree import STRtree

from convert_to_pmtiles import label_features, tile_features

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = Path.home() / "workspace" / "quancu-tinhcu-data" / "current"
OUT_DIR = ROOT / "data" / "pmtiles"

ATTRIBUTION = (
    "Current boundaries: thanglequoc/vietnamese-provinces-database (MIT); "
    "geometry derived from sapnhap.bando.com.vn reference map"
)

# (kind, vintage, min_zoom, max_zoom, level)
JOBS = [
    ("provinces", "2025", 4, 8, 1),
    ("wards", "2025", 8, 10, 3),
    ("provinces", "2026", 4, 8, 1),
    ("wards", "2026", 8, 10, 3),
]

# (kind, zoom, code) -> simplified geometry, shared across vintages.
SIMPLIFY_CACHE = {}


def load_features(kind, vintage, level):
    path = DATA_DIR / f"{kind}-{vintage}.geojson"
    with open(path, encoding="utf-8") as fh:
        collection = json.load(fh)
    features = []
    for feat in collection["features"]:
        props = feat["properties"]
        geom = shape(feat["geometry"])
        if not geom.is_valid:
            geom = geom.buffer(0)
        out_props = {
            "id": props["code"],
            "code": props["code"],
            "name": props["name"],
            "type": props["type"],
            "level": level,
            "vintage": vintage,
            "valid_from": props.get("valid_from") or "",
            "valid_to": props.get("valid_to") or "",
        }
        if kind == "wards":
            out_props["province"] = props.get("province_name") or ""
            out_props["province_code"] = props.get("province_code") or ""
        features.append({"geometry": geom, "properties": out_props})
    return features


def simplified(kind, zoom, features):
    tolerance = (360 / 2 ** (zoom + 2)) / 512
    out = []
    for feat in features:
        key = (kind, zoom, feat["properties"]["code"])
        geom = SIMPLIFY_CACHE.get(key)
        if geom is None:
            geom = feat["geometry"].simplify(tolerance, preserve_topology=True)
            SIMPLIFY_CACHE[key] = geom
        if not geom.is_empty:
            out.append({"geometry": geom, "properties": feat["properties"]})
    return out


def write_pmtiles(filename, kind, vintage, features, min_zoom, max_zoom, description):
    labels = label_features(features)
    label_tree = STRtree([f["geometry"] for f in labels])
    bounds = None
    for feat in features:
        b = feat["geometry"].bounds
        bounds = b if bounds is None else (
            min(bounds[0], b[0]), min(bounds[1], b[1]),
            max(bounds[2], b[2]), max(bounds[3], b[3]),
        )

    tiles = {}
    for zoom in range(min_zoom, max_zoom + 1):
        polys = simplified(kind, zoom, features)
        # Stroke geometry is the boundary of the simplified polygon, so
        # fill and line share one simplification pass.
        lines = [
            {"geometry": f["geometry"].boundary, "properties": f["properties"]}
            for f in polys
        ]
        layers = [
            (kind, polys, STRtree([f["geometry"] for f in polys])),
            (kind + "_lines", lines, STRtree([f["geometry"] for f in lines])),
            (kind + "_labels", labels, label_tree),
        ]
        for tile in mercantile.tiles(bounds[0], bounds[1], bounds[2], bounds[3], [zoom]):
            encoded_layers = []
            quantize_bounds = None
            for name, feats, tree in layers:
                tile_feats, quantize_bounds = tile_features(feats, tree, tile)
                if tile_feats:
                    encoded_layers.append({"name": name, "features": tile_feats})
            if not encoded_layers:
                continue
            data = mapbox_vector_tile.encode(
                encoded_layers,
                default_options={
                    "quantize_bounds": quantize_bounds,
                    "extents": 16384,
                    "check_winding_order": True,
                },
            )
            tiles[zxy_to_tileid(zoom, tile.x, tile.y)] = gzip.compress(data, mtime=0)
        print(f"{filename} z{zoom}: {len(tiles)} tiles so far", flush=True)

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out_path = OUT_DIR / filename
    header = {
        "tile_type": TileType.MVT,
        "tile_compression": Compression.GZIP,
        "min_lon_e7": int(bounds[0] * 1e7),
        "min_lat_e7": int(bounds[1] * 1e7),
        "max_lon_e7": int(bounds[2] * 1e7),
        "max_lat_e7": int(bounds[3] * 1e7),
        "center_zoom": min_zoom,
        "center_lon_e7": int((bounds[0] + bounds[2]) / 2 * 1e7),
        "center_lat_e7": int((bounds[1] + bounds[3]) / 2 * 1e7),
    }
    fields = {
        "id": "String", "code": "String", "name": "String", "type": "String",
        "level": "Number", "vintage": "String",
        "valid_from": "String", "valid_to": "String",
    }
    if kind == "wards":
        fields.update({"province": "String", "province_code": "String"})
    metadata = {
        "name": filename,
        "description": description,
        "attribution": ATTRIBUTION,
        "vector_layers": [
            {
                "id": name,
                "description": description,
                "minzoom": min_zoom,
                "maxzoom": max_zoom,
                "fields": fields,
            }
            for name in (kind, kind + "_lines", kind + "_labels")
        ],
    }
    with open(out_path, "wb") as fh:
        writer = Writer(fh)
        for tile_id in sorted(tiles):
            writer.write_tile(tile_id, tiles[tile_id])
        writer.finalize(header, metadata)

    print(json.dumps({
        "file": filename,
        "bytes": out_path.stat().st_size,
        "tiles": len(tiles),
        "zoom": [min_zoom, max_zoom],
        "features": len(features),
    }, ensure_ascii=False), flush=True)
    return out_path


def main():
    for kind, vintage, min_zoom, max_zoom, level in JOBS:
        features = load_features(kind, vintage, level)
        expected = 34 if kind == "provinces" else 3321
        assert len(features) == expected, f"{kind}-{vintage}: {len(features)} != {expected}"
        write_pmtiles(
            f"current-{kind}-{vintage}.pmtiles",
            kind, vintage, features, min_zoom, max_zoom,
            f"Current {kind} boundaries, {vintage} vintage",
        )


if __name__ == "__main__":
    main()
