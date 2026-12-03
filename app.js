// QuanCu-TinhCu simple viewer.
// Config points for later moves (custom domain / data on another server):
const APP_VERSION = "0.5.0"; // bump on every push; shown in debug overlay
const DATA_BASE_URL = "data/pmtiles/"; // relative; can become an absolute tile/API URL later
// Esri World Light Gray Canvas (no API key; CARTO basemaps now require one).
// Note Esri tile order is {z}/{y}/{x}.
const BASEMAP_TILES = [
  "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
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
  set("legend-title", "legend.title");
  set("legend-provinces", "legend.provinces");
  set("legend-districts", "legend.districts");
  set("legend-wards", "legend.wards");
  set("legend-labels", "legend.labels");
  set("legend-basemap", "legend.basemap");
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
  canvasContextAttributes: { preserveDrawingBuffer: true },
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
      provinces: { type: "vector", url: pmtilesUrl("provinces.pmtiles"), maxzoom: 8 },
      districts: { type: "vector", url: pmtilesUrl("districts.pmtiles"), maxzoom: 10 },
      capitalWards: { type: "vector", url: pmtilesUrl("capital-wards.pmtiles"), maxzoom: 12 },
      selectedFill: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
      selectedLine: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
    },
    layers: [
      { id: "basemap", type: "raster", source: "basemap" },
      // No Esri reference/label layer: it hid province lines in the initial
      // view and shows current (post-2025) province names. Controllable
      // basemap tiling is a future to-do (decision record line 35).
      {
        id: "provinces-fill", type: "fill", source: "provinces", "source-layer": "provinces",
        paint: { "fill-color": "#2b7bbb", "fill-opacity": 0.14 },
      },
      {
        id: "provinces-line", type: "line", source: "provinces", "source-layer": "provinces_lines",
        paint: { "line-color": "#1d5c8a", "line-width": ["interpolate", ["linear"], ["zoom"], 4, 1.2, 10, 2.2] },
      },
      {
        id: "capitals-line", type: "line", source: "districts", "source-layer": "capitals_lines", minzoom: 7,
        paint: { "line-color": "#8a5a1d", "line-width": 1.4, "line-dasharray": [3, 2] },
      },
      {
        id: "districts-fill", type: "fill", source: "districts", "source-layer": "districts", minzoom: 7,
        paint: { "fill-color": "#e07b39", "fill-opacity": 0.10 },
      },
      {
        id: "districts-line", type: "line", source: "districts", "source-layer": "districts_lines", minzoom: 7,
        paint: { "line-color": "#b35a1e", "line-width": ["interpolate", ["linear"], ["zoom"], 7, 0.7, 13, 1.8] },
      },
      {
        id: "wards-fill", type: "fill", source: "capitalWards", "source-layer": "capital_wards", minzoom: 10,
        paint: { "fill-color": "#3d9970", "fill-opacity": 0.12 },
      },
      {
        id: "wards-line", type: "line", source: "capitalWards", "source-layer": "capital_wards_lines", minzoom: 10,
        paint: { "line-color": "#2c7355", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.6, 15, 1.6] },
      },
      {
        id: "selected-fill", type: "fill", source: "selectedFill",
        paint: { "fill-color": "#ffe9a8", "fill-opacity": 0.92 },
      },
      {
        id: "selected-glow", type: "line", source: "selectedLine",
        paint: { "line-color": "#ffb300", "line-width": 9, "line-blur": 6, "line-opacity": 0.85 },
      },
      {
        id: "selected-line", type: "line", source: "selectedLine",
        paint: { "line-color": "#e65100", "line-width": 2.5 },
      },
      {
        id: "provinces-label", type: "symbol", source: "provinces", "source-layer": "provinces_labels",
        minzoom: 5, maxzoom: 10,
        layout: { "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": 11 },
        paint: { "text-color": "#14405e", "text-halo-color": "#ffffff", "text-halo-width": 1.2 },
      },
      {
        id: "districts-label", type: "symbol", source: "districts", "source-layer": "districts_labels", minzoom: 9,
        layout: { "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": 11 },
        paint: { "text-color": "#7a3c10", "text-halo-color": "#ffffff", "text-halo-width": 1.2 },
      },
      {
        id: "wards-label", type: "symbol", source: "capitalWards", "source-layer": "capital_wards_labels", minzoom: 12,
        layout: { "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": 10 },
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

// Legend layer toggles. Label layers need both their group and Labels on.
const LAYER_GROUPS = {
  provinces: ["provinces-fill", "provinces-line", "provinces-label"],
  districts: ["capitals-line", "districts-fill", "districts-line", "districts-label"],
  wards: ["wards-fill", "wards-line", "wards-label"],
  basemap: ["basemap"],
};
function applyLegend() {
  const labelsOn = document.getElementById("toggle-labels").checked;
  for (const [group, layerIds] of Object.entries(LAYER_GROUPS)) {
    const groupOn = document.getElementById("toggle-" + group).checked;
    for (const id of layerIds) {
      const visible = groupOn && (!id.endsWith("-label") || labelsOn);
      if (map.getLayer(id)) {
        map.setLayoutProperty(id, "visibility", visible ? "visible" : "none");
      }
    }
  }
}
for (const id of ["provinces", "districts", "wards", "labels", "basemap"]) {
  document.getElementById("toggle-" + id).addEventListener("change", applyLegend);
}
map.on("load", applyLegend);

const IDENTIFY_LAYERS = ["wards-fill", "districts-fill", "provinces-fill"];
// Fill layer -> vector source + source layers, for rebuilding a whole
// selected feature from its tile fragments.
const IDENTIFY_SOURCES = {
  "wards-fill": ["capitalWards", "capital_wards", "capital_wards_lines"],
  "districts-fill": ["districts", "districts", "districts_lines"],
  "provinces-fill": ["provinces", "provinces", "provinces_lines"],
};
function collectFragments(source, sourceLayer, id) {
  const seen = new Set();
  const features = [];
  for (const f of map.querySourceFeatures(source, {
    sourceLayer,
    filter: ["==", ["get", "id"], id],
  })) {
    const key = JSON.stringify(f.geometry);
    if (!seen.has(key)) {
      seen.add(key);
      features.push({ type: "Feature", geometry: f.geometry, properties: {} });
    }
  }
  return { type: "FeatureCollection", features };
}

// Validity end dates by level/vintage. Start dates are not in the GADM
// vintage yet, so the card shows "— to <end>" until per-feature
// valid-from data exists (future amalgamation slider work).
function validityText(props) {
  const hcmcDistrict =
    props.level === 2 && (props.province === "Hồ Chí Minh" || props.name === "Hồ Chí Minh");
  const key = hcmcDistrict ? "validity.to2020" : "validity.to2025";
  const fallback = hcmcDistrict ? "— to 31 Dec 2020" : "— to 30 Jun 2025";
  return (strings["label.validity"] || "Valid") + ": " + (strings[key] || fallback);
}

map.on("click", (event) => {
  const features = map.queryRenderedFeatures(event.point, { layers: IDENTIFY_LAYERS });
  const result = document.getElementById("result");
  if (!features.length) {
    result.hidden = true;
    map.getSource("selectedFill").setData({ type: "FeatureCollection", features: [] });
    map.getSource("selectedLine").setData({ type: "FeatureCollection", features: [] });
    return;
  }
  // Highlight every loaded tile fragment of the feature, not just the
  // tapped one; outline from the boundary-line layer so no straight
  // tile-edge segment is drawn through the polygon.
  const [source, fillLayer, lineLayer] = IDENTIFY_SOURCES[features[0].layer.id];
  map.getSource("selectedFill").setData(
    collectFragments(source, fillLayer, features[0].properties.id)
  );
  map.getSource("selectedLine").setData(
    collectFragments(source, lineLayer, features[0].properties.id)
  );
  const props = features[0].properties;
  const levelKey =
    props.level === 3 ? "level.ward" : props.level === 2 ? "level.district" : "level.province";
  const parts = [props.type, strings[levelKey] || ""].filter(Boolean);
  if (props.district) parts.push((strings["label.district"] || "District") + ": " + props.district);
  if (props.province) parts.push((strings["label.province"] || "Province") + ": " + props.province);
  document.getElementById("result-name").textContent = props.name;
  document.getElementById("result-detail").textContent = parts.join(" · ");
  document.getElementById("result-validity").textContent = validityText(props);
  result.hidden = false;
});

// Debug overlay: press "d" (or load with ?debug=1) for zoom/center readout.
const debugEl = document.getElementById("debug");
debugEl.innerHTML = '<span id="debug-text"></span> <button id="debug-copy" type="button">Copy</button>';
function debugText() {
  const c = map.getCenter();
  return (
    "v" + APP_VERSION +
    " · z " + map.getZoom().toFixed(2) +
    " · " + c.lng.toFixed(4) + ", " + c.lat.toFixed(4)
  );
}
function updateDebug() {
  document.getElementById("debug-text").textContent = debugText();
}
document.getElementById("debug-copy").addEventListener("click", async (event) => {
  const payload = debugText() + " · " + window.location.href + " · " + navigator.userAgent;
  try {
    await navigator.clipboard.writeText(payload);
  } catch (e) {
    const ta = document.createElement("textarea");
    ta.value = payload;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  event.target.textContent = "Copied";
  setTimeout(() => { event.target.textContent = "Copy"; }, 1500);
});
if (new URLSearchParams(window.location.search).has("debug")) debugEl.hidden = false;
document.addEventListener("keydown", (event) => {
  if (event.key === "d" || event.key === "D") {
    debugEl.hidden = !debugEl.hidden;
    updateDebug();
  }
});
map.on("move", updateDebug);
map.on("load", () => {
  updateDebug();
  map.triggerRepaint();
});
// PMTiles sources resolve asynchronously; without a nudge the initial
// view can stay blank until the first pan/zoom (verified locally).
let nudged = false;
function nudge() {
  if (!nudged) {
    nudged = true;
    map.jumpTo({ center: map.getCenter(), zoom: map.getZoom() });
  }
}
setTimeout(nudge, 5000);
updateDebug();
window.map = map; // console debugging

loadStrings();
