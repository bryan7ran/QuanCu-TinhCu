#!/usr/bin/env python3
"""Convert epix-project/gadmVN historical province snapshots to PMTiles.

Input (outside repo): ~/workspace/quancu-tinhcu-data/vintages/epix-gadmvn/
  R/sysdata.rda from https://github.com/epix-project/gadmVN (MIT package;
  geometry derived from GADM 3.6 by dissolving/merging modern polygons —
  GADM licence exposure accepted by Bryan, decision #66).
  High-resolution ("r") sf objects are used, not the thinned ones.

Outputs: data/pmtiles/provinces-{1979,1990,1991,1992,1997,2004,2008}.pmtiles
  z4-8, same recipe as convert_current_to_pmtiles.py (overzoom,
  simplify at zoom+2, extent 16384, *_lines strokes, *_labels points).
Also writes provinces-YYYY.geojson next to the input for validation.

Snapshot validity ranges follow epix object names (79_89, 90_90, ...).
Names are ASCII (no diacritics) as in the source.

Dependencies: rdata, shapely, mercantile, mapbox-vector-tile, pmtiles
"""
import gzip, json, warnings
from pathlib import Path
import mapbox_vector_tile, mercantile, rdata
from pmtiles.tile import Compression, TileType, zxy_to_tileid
from pmtiles.writer import Writer
from shapely.geometry import MultiPolygon, Polygon, mapping
from shapely.strtree import STRtree
from convert_to_pmtiles import label_features, tile_features

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = Path.home()/"workspace"/"quancu-tinhcu-data"/"vintages"/"epix-gadmvn"
OUT_DIR = ROOT/"data"/"pmtiles"
ATTRIBUTION = "Historical provinces: epix-project/gadmVN (MIT), derived from GADM 3.6"
# year, rda object, valid_from, valid_to, expected count
SNAPSHOTS = [
    (1979,"gadm1_79_89r","1979","1989",40),
    (1990,"gadm1_90_90r","1990","1990",44),
    (1991,"gadm1_91_91r","1991","1991",45),
    (1992,"gadm1_92_96r","1992","1996",53),
    (1997,"gadm1_97_03r","1997","2003",61),
    (2004,"gadm1_04_07r","2004","2007",64),
    (2008,"gadm1_08_20r","2008","2020",63),
]

def to_geom(raw):
    polys=[]
    for poly in raw:
        rings=[]
        for ring in poly:
            pts=[(float(x),float(y)) for x,y in ring]
            if len(pts)>=4: rings.append(pts)
        if rings: polys.append(Polygon(rings[0], rings[1:]))
    return MultiPolygon(polys) if len(polys)!=1 else polys[0]

def load(year,obj,vf,vt,expected):
    warnings.filterwarnings("ignore")
    df = DATA[0][obj]
    assert len(df)==expected, f"{year}: {len(df)} != {expected}"
    feats=[]; invalid=0
    for _,row in df.iterrows():
        geom=to_geom(row["geometry"])
        if not geom.is_valid:
            invalid+=1; geom=geom.buffer(0)
        name=str(row["province"])
        feats.append({"geometry":geom,"properties":{
            "id":f"{year}-{name}","code":name,"name":name,
            "type":"Province (historical)","level":1,"vintage":str(year),
            "valid_from":vf,"valid_to":vt}})
    print(year,"features",len(feats),"invalid-fixed",invalid,
          "names",sorted(f["properties"]["name"] for f in feats))
    gj={"type":"FeatureCollection","features":[
        {"type":"Feature","properties":f["properties"],
         "geometry":mapping(f["geometry"])} for f in feats]}
    (DATA_DIR/f"provinces-{year}.geojson").write_text(
        json.dumps(gj,ensure_ascii=False))
    return feats

def write(year,features):
    kind="provinces"; minz,maxz=4,8
    labels=label_features(features); ltree=STRtree([f["geometry"] for f in labels])
    bounds=None
    for f in features:
        b=f["geometry"].bounds
        bounds=b if bounds is None else (min(bounds[0],b[0]),min(bounds[1],b[1]),
                                         max(bounds[2],b[2]),max(bounds[3],b[3]))
    tiles={}
    for zoom in range(minz,maxz+1):
        tol=(360/2**(zoom+2))/512
        polys=[{"geometry":f["geometry"].simplify(tol,preserve_topology=True),
                "properties":f["properties"]} for f in features]
        polys=[p for p in polys if not p["geometry"].is_empty]
        lines=[{"geometry":p["geometry"].boundary,"properties":p["properties"]} for p in polys]
        layers=[(kind,polys,STRtree([p["geometry"] for p in polys])),
                (kind+"_lines",lines,STRtree([p["geometry"] for p in lines])),
                (kind+"_labels",labels,ltree)]
        for tile in mercantile.tiles(*bounds,[zoom]):
            enc=[]; qb=None
            for name,feats,tree in layers:
                tf,qb=tile_features(feats,tree,tile)
                if tf: enc.append({"name":name,"features":tf})
            if enc:
                data=mapbox_vector_tile.encode(enc,default_options={
                    "quantize_bounds":qb,"extents":16384,"check_winding_order":True})
                tiles[zxy_to_tileid(zoom,tile.x,tile.y)]=gzip.compress(data,mtime=0)
    out=OUT_DIR/f"provinces-{year}.pmtiles"; OUT_DIR.mkdir(parents=True,exist_ok=True)
    header={"tile_type":TileType.MVT,"tile_compression":Compression.GZIP,
        "min_lon_e7":int(bounds[0]*1e7),"min_lat_e7":int(bounds[1]*1e7),
        "max_lon_e7":int(bounds[2]*1e7),"max_lat_e7":int(bounds[3]*1e7),
        "center_zoom":minz,"center_lon_e7":int((bounds[0]+bounds[2])/2*1e7),
        "center_lat_e7":int((bounds[1]+bounds[3])/2*1e7)}
    fields={k:"String" for k in
            ("id","code","name","type","vintage","valid_from","valid_to")}
    fields["level"]="Number"
    desc=f"Historical province boundaries, {year} snapshot (epix gadmVN)"
    meta={"name":out.name,"description":desc,"attribution":ATTRIBUTION,
        "vector_layers":[{"id":n,"description":desc,"minzoom":minz,
                          "maxzoom":maxz,"fields":fields}
                         for n in (kind,kind+"_lines",kind+"_labels")]}
    with open(out,"wb") as fh:
        w=Writer(fh)
        for tid in sorted(tiles): w.write_tile(tid,tiles[tid])
        w.finalize(header,meta)
    print(json.dumps({"file":out.name,"bytes":out.stat().st_size,
                      "tiles":len(tiles),"features":len(features)}))

DATA=[None]
def main():
    DATA[0]=rdata.read_rda(str(DATA_DIR/"R"/"sysdata.rda"))
    for year,obj,vf,vt,exp in SNAPSHOTS:
        write(year,load(year,obj,vf,vt,exp))

if __name__=="__main__":
    main()
