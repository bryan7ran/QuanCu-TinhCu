// QuanCu-TinhCu simple viewer.
// Config points for later moves (custom domain / data on another server):
const DATA_BASE_URL = "data/pmtiles/"; // relative; can become an absolute tile/API URL later
// Esri World Light Gray Canvas (no API key; CARTO basemaps now require one).
// Note Esri tile order is {z}/{y}/{x}.
const BASEMAP_TILES = [
  "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
];
const BASEMAP_LABEL_TILES = [
  "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
];

let strings = {};
async function loadStrings() {
  try {
    strings = await (await fetch("locales/en.json")).json();
  } catch (e) {
    strings = {};
  }
  const set = (id, key) => {
    if (strings[key]) document.getElementById(id).textContent = strings[key];
  };
  set("title", "app.title");
  set("hint", "panel.hint");
  set("vintage", "panel.vintage");
  if (strings["app.title"]) document.title = strings["app.title"];
}

function pmtilesUrl(file) {
  return "pmtiles://" + new URL(DATA_BASE_URL + file, window.location.href).href;
}

const protocol = new pmtiles.Protocol();
maplibregl.addProtocol("pmtiles", protocol.tile);

const map = new maplibregl.Map({
  container: "map",
  center: [106.0, 16.2],
  zoom: 5,
  minZoom: 4,
  maxZoom: 16,
  attributionControl: false,
  style: {
    version: 8,
    glyphs: "https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf",
    sources: {
      basemap: {
        type: "raster",
        tiles: BASEMAP_TILES,
        tileSize: 256,
        maxzoom: 16,
        attribution: "Esri, HERE, Garmin, © OpenStreetMap contributors",
      },
      basemapLabels: {
        type: "raster",
        tiles: BASEMAP_LABEL_TILES,
        tileSize: 256,
        maxzoom: 16,
      },
      provinces: { type: "vector", url: pmtilesUrl("provinces.pmtiles"), maxzoom: 10 },
      districts: { type: "vector", url: pmtilesUrl("districts.pmtiles"), maxzoom: 12 },
      capitalWards: { type: "vector", url: pmtilesUrl("capital-wards.pmtiles"), maxzoom: 14 },
    },
    layers: [
      { id: "basemap", type: "raster", source: "basemap" },
      // Esri reference (labels) tiles go under the boundaries: drawn on top,
      // they hid the province lines in the initial view.
      { id: "basemap-labels", type: "raster", source: "basemapLabels" },
      {
        id: "provinces-fill", type: "fill", source: "provinces", "source-layer": "provinces",
        paint: { "fill-color": "#2b7bbb", "fill-opacity": 0.08 },
      },
      {
        id: "provinces-line", type: "line", source: "provinces", "source-layer": "provinces",
        paint: { "line-color": "#1d5c8a", "line-width": ["interpolate", ["linear"], ["zoom"], 4, 0.6, 10, 1.6] },
      },
      {
        id: "capitals-line", type: "line", source: "districts", "source-layer": "capitals", minzoom: 7,
        paint: { "line-color": "#8a5a1d", "line-width": 1.4, "line-dasharray": [3, 2] },
      },
      {
        id: "districts-fill", type: "fill", source: "districts", "source-layer": "districts", minzoom: 7,
        paint: { "fill-color": "#e07b39", "fill-opacity": 0.10 },
      },
      {
        id: "districts-line", type: "line", source: "districts", "source-layer": "districts", minzoom: 7,
        paint: { "line-color": "#b35a1e", "line-width": ["interpolate", ["linear"], ["zoom"], 7, 0.7, 13, 1.8] },
      },
      {
        id: "wards-fill", type: "fill", source: "capitalWards", "source-layer": "capital_wards", minzoom: 10,
        paint: { "fill-color": "#3d9970", "fill-opacity": 0.12 },
      },
      {
        id: "wards-line", type: "line", source: "capitalWards", "source-layer": "capital_wards", minzoom: 10,
        paint: { "line-color": "#2c7355", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.6, 15, 1.6] },
      },
      {
        id: "provinces-label", type: "symbol", source: "provinces", "source-layer": "provinces",
        minzoom: 5, maxzoom: 10,
        layout: { "text-field": ["get", "name"], "text-font": ["Open Sans Regular"], "text-size": 11 },
        paint: { "text-color": "#14405e", "text-halo-color": "#ffffff", "text-halo-width": 1.2 },
      },
      {
        id: "districts-label", type: "symbol", source: "districts", "source-layer": "districts", minzoom: 9,
        layout: { "text-field": ["get", "name"], "text-font": ["Open Sans Regular"], "text-size": 11 },
        paint: { "text-color": "#7a3c10", "text-halo-color": "#ffffff", "text-halo-width": 1.2 },
      },
      {
        id: "wards-label", type: "symbol", source: "capitalWards", "source-layer": "capital_wards", minzoom: 12,
        layout: { "text-field": ["get", "name"], "text-font": ["Open Sans Regular"], "text-size": 10 },
        paint: { "text-color": "#1e4d38", "text-halo-color": "#ffffff", "text-halo-width": 1.2 },
      },
    ],
  },
});

map.addControl(new maplibregl.NavigationControl(), "top-right");
map.addControl(
  new maplibregl.AttributionControl({
    compact: true,
    customAttribution: "Boundary data: GADM 4.1",
  }),
  "bottom-right"
);

const IDENTIFY_LAYERS = ["wards-fill", "districts-fill", "provinces-fill"];

map.on("click", (event) => {
  const features = map.queryRenderedFeatures(event.point, { layers: IDENTIFY_LAYERS });
  const result = document.getElementById("result");
  if (!features.length) {
    result.hidden = true;
    return;
  }
  const props = features[0].properties;
  const levelKey =
    props.level === 3 ? "level.ward" : props.level === 2 ? "level.district" : "level.province";
  const parts = [props.type, strings[levelKey] || ""].filter(Boolean);
  if (props.district) parts.push((strings["label.district"] || "District") + ": " + props.district);
  if (props.province) parts.push((strings["label.province"] || "Province") + ": " + props.province);
  document.getElementById("result-name").textContent = props.name;
  document.getElementById("result-detail").textContent = parts.join(" · ");
  result.hidden = false;
});

loadStrings();
