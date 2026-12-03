#!/usr/bin/env python3
"""Convert the GADM Vietnam shapefiles in this repo to PMTiles vector tiles.

Outputs (data/pmtiles/):
  provinces.pmtiles      level 1, all 63 old provinces/cities plus the
                         disputed Hoang Sa/Truong Sa island districts, z4-8
  districts.pmtiles      level 2 districts in the 5 centrally governed cities,
                         plus provincial-capital outlines, z7-10
  capital-wards.pmtiles  level 3 wards/communes inside provincial capitals, z10-12

Tiles stop 2 zooms early and MapLibre overzooms them, so the tile grid
stays coarse (fewer visible cuts when zoomed in) while geometry is
simplified at zoom+2 detail and encoded at 16384 extent to keep
coordinate precision. Per-tile payload is heavier; total size is smaller.

Boundary vintage is GADM 4.1 as supplied, including pre-2021 HCMC districts
(Quan 2, Quan 9, Thu Duc separate). Feature IDs and attributes are preserved
so the layers can be imported into PostGIS later.

Dependencies: fiona, shapely, mercantile, mapbox-vector-tile, pmtiles
"""

import gzip
import json
from pathlib import Path

import fiona
import mapbox_vector_tile
import mercantile
from pmtiles.tile import Compression, TileType, zxy_to_tileid
from pmtiles.writer import Writer
from shapely.geometry import Point, box, shape
from shapely.strtree import STRtree

ROOT = Path(__file__).resolve().parent.parent
SHP_DIR = ROOT / "gadm41_VNM_shp"
OUT_DIR = ROOT / "data" / "pmtiles"
DISPUTED_PATH = ROOT / "data" / "disputed-old-provinces.geojson"

CENTRAL_CITIES = ["Hà Nội", "Hồ Chí Minh", "Đà Nẵng", "Hải Phòng", "Cần Thơ"]

# Province -> provincial capital, spelled as in the GADM NAME_2 attribute.
CAPITALS = {
    "An Giang": "Long Xuyên",
    "Bà Rịa - Vũng Tàu": "Bà Rịa",
    "Bắc Giang": "Bắc Giang",
    "Bắc Kạn": "Thành Phố Bắc Kạn",
    "Bạc Liêu": "Bạc Liêu",
    "Bắc Ninh": "Bắc Ninh",
    "Bến Tre": "Bến Tre",
    "Bình Định": "Qui Nhơn",
    "Bình Dương": "Thủ Dầu Một",
    "Bình Phước": "Đồng Xoài",
    "Bình Thuận": "Phan Thiết",
    "Cà Mau": "Cà Mau",
    "Cao Bằng": "Cao Bằng",
    "Đắk Lắk": "Buôn Ma Thuột",
    "Đắk Nông": "Gia Nghĩa",
    "Điện Biên": "Điện Biên Phủ",
    "Đồng Nai": "Biên Hòa",
    "Đồng Tháp": "Cao Lãnh (Thành phố)",
    "Gia Lai": "Pleiku",
    "Hà Giang": "Hà Giang",
    "Hà Nam": "Phủ Lý",
    "Hà Tĩnh": "Hà Tĩnh",
    "Hải Dương": "Hải Dương",
    "Hậu Giang": "Vị Thanh",
    "Hoà Bình": "Hòa Bình",
    "Hưng Yên": "Hưng Yên",
    "Khánh Hòa": "Nha Trang",
    "Kiên Giang": "Rạch Giá",
    "Kon Tum": "Kon Tum",
    "Lai Châu": "Lai Châu",
    "Lâm Đồng": "Đà Lạt",
    "Lạng Sơn": "Lạng Sơn",
    "Lào Cai": "Lào Cai",
    "Long An": "Tân An",
    "Nam Định": "Nam Định",
    "Nghệ An": "Vinh",
    "Ninh Bình": "Ninh Bình",
    "Ninh Thuận": "Phan Rang-Tháp Chàm",
    "Phú Thọ": "Việt Trì",
    "Phú Yên": "Tuy Hoà",
    "Quảng Bình": "Thành Phố Đồng Hới",
    "Quảng Nam": "Tam Kỳ",
    "Quảng Ngãi": "Quảng Ngãi",
    "Quảng Ninh": "Hạ Long",
    "Quảng Trị": "Đông Hà",
    "Sóc Trăng": "Sóc Trăng",
    "Sơn La": "Sơn La",
    "Tây Ninh": "Tây Ninh",
    "Thái Bình": "Thái Bình",
    "Thái Nguyên": "Thái Nguyên",
    "Thanh Hóa": "Thanh Hóa",
    "Thừa Thiên Huế": "Huế",
    "Tiền Giang": "Mỹ Tho",
    "Trà Vinh": "Trà Vinh",
    "Tuyên Quang": "Tuyên Quang",
    "Vĩnh Long": "Vĩnh Long",
    "Vĩnh Phúc": "Vĩnh Yên",
    "Yên Bái": "Yên Bái",
}


def load(level):
    path = SHP_DIR / f"gadm41_VNM_{level}.shp"
    features = []
    with fiona.open(path) as src:
        for feat in src:
            geom = shape(feat["geometry"])
            if not geom.is_valid:
                geom = geom.buffer(0)
            features.append({"geometry": geom, "properties": dict(feat["properties"])})
    return features


def province_features(rows):
    features = [
        {
            "geometry": r["geometry"],
            "properties": {
                "id": r["properties"]["GID_1"],
                "name": r["properties"]["NAME_1"],
                "type": r["properties"]["TYPE_1"],
                "level": 1,
            },
        }
        for r in rows
    ]
    # GADM omits Hoang Sa/Truong Sa. Add their old island-district geometry
    # (see attribution in the GeoJSON) flagged disputed so the viewer can
    # style it dashed within the old blue province layer.
    disputed = json.loads(DISPUTED_PATH.read_text(encoding="utf-8"))
    for feat in disputed["features"]:
        geom = shape(feat["geometry"])
        if not geom.is_valid:
            geom = geom.buffer(0)
        features.append({"geometry": geom, "properties": dict(feat["properties"])})
    return features


def district_features(rows):
    return [
        {
            "geometry": r["geometry"],
            "properties": {
                "id": r["properties"]["GID_2"],
                "name": r["properties"]["NAME_2"],
                "type": r["properties"]["TYPE_2"],
                "province": r["properties"]["NAME_1"],
                "level": 2,
            },
        }
        for r in rows
        if r["properties"]["NAME_1"] in CENTRAL_CITIES
    ]


def capital_features(rows):
    return [
        {
            "geometry": r["geometry"],
            "properties": {
                "id": r["properties"]["GID_2"],
                "name": r["properties"]["NAME_2"],
                "type": r["properties"]["TYPE_2"],
                "province": r["properties"]["NAME_1"],
                "level": 2,
                "capital": True,
            },
        }
        for r in rows
        if CAPITALS.get(r["properties"]["NAME_1"]) == r["properties"]["NAME_2"]
    ]


def ward_features(rows):
    return [
        {
            "geometry": r["geometry"],
            "properties": {
                "id": r["properties"]["GID_3"],
                "name": r["properties"]["NAME_3"],
                "type": r["properties"]["TYPE_3"],
                "district": r["properties"]["NAME_2"],
                "province": r["properties"]["NAME_1"],
                "level": 3,
            },
        }
        for r in rows
        if CAPITALS.get(r["properties"]["NAME_1"]) == r["properties"]["NAME_2"]
    ]


def label_features(features):
    """One label point per feature, inside its largest polygon part.

    Labelling the clipped polygon fragments instead duplicates names at
    every tile boundary a polygon crosses.
    """
    out = []
    for feat in features:
        geom = feat["geometry"]
        if "label_lon" in feat["properties"]:
            point = Point(feat["properties"]["label_lon"], feat["properties"]["label_lat"])
        else:
            if geom.geom_type == "MultiPolygon":
                geom = max(geom.geoms, key=lambda g: g.area)
            point = geom.representative_point()
        out.append({
            "geometry": point,
            "properties": feat["properties"],
        })
    return out


def boundary_features(features):
    """Polygon boundaries as lines, for the stroke layers.

    Stroking the clipped polygon fragments instead draws a straight line
    along every tile edge a polygon crosses. A clipped line simply ends
    at the tile edge and continues in the neighbouring tile.
    """
    return [
        {"geometry": f["geometry"].boundary, "properties": f["properties"]}
        for f in features
    ]


def tile_features(features, tree, tile):
    bounds = mercantile.bounds(tile)
    pad_x = (bounds.east - bounds.west) * (64 / 16384)
    pad_y = (bounds.north - bounds.south) * (64 / 16384)
    clip_box = box(
        bounds.west - pad_x, bounds.south - pad_y,
        bounds.east + pad_x, bounds.north + pad_y,
    )
    out = []
    for idx in tree.query(clip_box, predicate="intersects"):
        feat = features[idx]
        if feat["geometry"].geom_type == "Point":
            # Label points go in exactly one tile: the unpadded one.
            pt = feat["geometry"]
            if bounds.west <= pt.x < bounds.east and bounds.south <= pt.y < bounds.north:
                out.append({"geometry": pt, "properties": feat["properties"]})
            continue
        geom = feat["geometry"].intersection(clip_box)
        if geom.is_empty:
            continue
        if geom.geom_type == "GeometryCollection":
            parts = [g for g in geom.geoms if g.geom_type in
                     ("Polygon", "MultiPolygon", "LineString", "MultiLineString")]
            if not parts:
                continue
            from shapely.ops import unary_union

            geom = unary_union(parts)
        out.append({"geometry": geom, "properties": feat["properties"]})
    return out, (bounds.west, bounds.south, bounds.east, bounds.north)


def write_pmtiles(filename, layers, min_zoom, max_zoom, description):
    """layers: list of (layer_name, features)."""
    prepared = []
    all_bounds = None
    for name, features in layers:
        tree = STRtree([f["geometry"] for f in features])
        prepared.append((name, features, tree))
        for f in features:
            b = f["geometry"].bounds
            all_bounds = b if all_bounds is None else (
                min(all_bounds[0], b[0]), min(all_bounds[1], b[1]),
                max(all_bounds[2], b[2]), max(all_bounds[3], b[3]),
            )

    tiles = {}
    for zoom in range(min_zoom, max_zoom + 1):
        # Simplify whole features once per zoom (half a screen pixel), before
        # clipping, so neighbouring tile fragments share identical geometry
        # instead of seaming where each fragment simplified differently.
        tolerance = (360 / 2**(zoom + 2)) / 512
        zoom_prepared = []
        for name, features, _tree in prepared:
            simplified = [
                {
                    "geometry": f["geometry"]
                    if f["geometry"].geom_type == "Point"
                    else f["geometry"].simplify(tolerance, preserve_topology=True),
                    "properties": f["properties"],
                }
                for f in features
            ]
            simplified = [f for f in simplified if not f["geometry"].is_empty]
            zoom_prepared.append(
                (name, simplified, STRtree([f["geometry"] for f in simplified]))
            )
        for tile in mercantile.tiles(
            all_bounds[0], all_bounds[1], all_bounds[2], all_bounds[3], [zoom]
        ):
            encoded_layers = []
            quantize_bounds = None
            for name, features, tree in zoom_prepared:
                feats, quantize_bounds = tile_features(features, tree, tile)
                if feats:
                    encoded_layers.append({"name": name, "features": feats})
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

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out_path = OUT_DIR / filename
    header = {
        "tile_type": TileType.MVT,
        "tile_compression": Compression.GZIP,
        "min_lon_e7": int(all_bounds[0] * 1e7),
        "min_lat_e7": int(all_bounds[1] * 1e7),
        "max_lon_e7": int(all_bounds[2] * 1e7),
        "max_lat_e7": int(all_bounds[3] * 1e7),
        "center_zoom": min_zoom,
        "center_lon_e7": int((all_bounds[0] + all_bounds[2]) / 2 * 1e7),
        "center_lat_e7": int((all_bounds[1] + all_bounds[3]) / 2 * 1e7),
    }
    metadata = {
        "name": filename,
        "description": description,
        "attribution": (
            "Boundary data: GADM 4.1 (gadm.org), vintage as supplied; "
            "disputed Hoang Sa/Truong Sa geometry: thanglequoc (MIT) / "
            "sapnhap.bando.com.vn"
        ),
        "vector_layers": [
            {
                "id": name,
                "description": description,
                "minzoom": min_zoom,
                "maxzoom": max_zoom,
                "fields": {
                    "id": "String",
                    "name": "String",
                    "type": "String",
                    "province": "String",
                    "district": "String",
                    "level": "Number",
                    "disputed": "Number",
                    "note_key": "String",
                    "valid_from": "String",
                    "valid_to": "String",
                },
            }
            for name, _ in layers
        ],
    }
    with open(out_path, "wb") as fh:
        writer = Writer(fh)
        for tile_id in sorted(tiles):
            writer.write_tile(tile_id, tiles[tile_id])
        writer.finalize(header, metadata)

    counts = {name: len(features) for name, features in layers}
    print(json.dumps({
        "file": filename,
        "bytes": out_path.stat().st_size,
        "tiles": len(tiles),
        "zoom": [min_zoom, max_zoom],
        "features": counts,
    }, ensure_ascii=False))
    return out_path


def main():
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("--only", choices=["provinces", "districts", "wards"])
    args = parser.parse_args()

    level1 = load(1)
    provinces = province_features(level1)
    if args.only in (None, "provinces"):
        write_pmtiles(
            "provinces.pmtiles",
            [("provinces", provinces),
             ("provinces_lines", boundary_features(provinces)),
             ("provinces_labels", label_features(provinces))],
            4, 8,
            "Old province-level boundaries (63 units, pre-2025) plus "
            "disputed Hoang Sa/Truong Sa island districts",
        )
    if args.only == "provinces":
        return

    level2 = load(2)
    level3 = load(3)

    capitals = capital_features(level2)
    assert len(capitals) == len(CAPITALS), (
        f"capital mapping matched {len(capitals)} of {len(CAPITALS)}"
    )

    if args.only in (None, "districts"):
        write_pmtiles(
        "districts.pmtiles",
        [("districts", district_features(level2)),
         ("districts_lines", boundary_features(district_features(level2))),
         ("capitals", capitals),
         ("capitals_lines", boundary_features(capitals)),
         ("districts_labels", label_features(district_features(level2)))],
        7, 10,
        "Districts in the 5 centrally governed cities; provincial capital outlines",
        )
    if args.only in (None, "wards"):
        write_pmtiles(
        "capital-wards.pmtiles",
        [("capital_wards", ward_features(level3)),
         ("capital_wards_lines", boundary_features(ward_features(level3))),
         ("capital_wards_labels", label_features(ward_features(level3)))],
        10, 12,
        "Wards/communes inside provincial capitals",
        )


if __name__ == "__main__":
    main()
