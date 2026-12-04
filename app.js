// QuanCu-TinhCu simple viewer.
// Config points for later moves (custom domain / data on another server):
const APP_VERSION = "0.8.0"; // bump on every push; shown in debug overlay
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
  set("legend-current-2025-provinces", "legend.current2025Provinces");
  set("legend-current-2025-wards", "legend.current2025Wards");
  set("legend-current-2026-provinces", "legend.current2026Provinces");
  set("legend-current-2026-wards", "legend.current2026Wards");
  for (const y of [1979,1990,1991,1992,1997,2004,2008]) {
    set("legend-historical-" + y + "-provinces", "legend.historical" + y + "Provinces");
  }
  set("mode-provincial", "mode.provincial");
  set("mode-subprovincial", "mode.subprovincial");
  if (strings["app.title"]) document.title = strings["app.title"];
}

function pmtilesUrl(file) {
  return "pmtiles://" + new URL(DATA_BASE_URL + file, window.location.href).href;
}


// Dated vintage registry for current-boundary layers. A future date
// picker/slider selects the vintage whose [valid_from, valid_to] covers
// the chosen date (valid_to null = open-ended) and toggles its groups;
// intermediate vintages (2026-04-30 Dong Nai, 2026-09-01 Quang Ninh)
// slot in as extra entries without restructuring.
const VINTAGE_REGISTRY = [
  // Historical province snapshots (epix gadmVN, derived from GADM 3.6).
  { id: "1979", era: "historical", kinds: ["provinces"], valid_from: "1979", valid_to: "1989",
    colors: { provinces: "#795548" }, dash: [6, 3] },
  { id: "1990", era: "historical", kinds: ["provinces"], valid_from: "1990", valid_to: "1990",
    colors: { provinces: "#00838f" }, dash: [2, 2] },
  { id: "1991", era: "historical", kinds: ["provinces"], valid_from: "1991", valid_to: "1991",
    colors: { provinces: "#558b2f" }, dash: [8, 3, 2, 3] },
  { id: "1992", era: "historical", kinds: ["provinces"], valid_from: "1992", valid_to: "1996",
    colors: { provinces: "#ef6c00" }, dash: [4, 2] },
  { id: "1997", era: "historical", kinds: ["provinces"], valid_from: "1997", valid_to: "2003",
    colors: { provinces: "#283593" }, dash: [10, 4] },
  { id: "2004", era: "historical", kinds: ["provinces"], valid_from: "2004", valid_to: "2007",
    colors: { provinces: "#c62828" }, dash: [3, 3] },
  { id: "2008", era: "historical", kinds: ["provinces"], valid_from: "2008", valid_to: "2020",
    colors: { provinces: "#00695c" }, dash: [12, 4, 3, 4] },
  {
    id: "2025", era: "current", kinds: ["provinces", "wards"],
    valid_from: "2025-07-01", valid_to: "2026-04-29",
    colors: { provinces: "#6a1b9a", wards: "#8e24aa" }, dash: [4, 2],
  },
  {
    id: "2026", era: "current", kinds: ["provinces", "wards"],
    valid_from: "2026-09-20", valid_to: null,
    colors: { provinces: "#ad1457", wards: "#d81b60" },
  },
];
function vintageSourceId(vintage, kind) {
  return vintage.era + kind[0].toUpperCase() + kind.slice(1) + vintage.id;
}
function vintageLayerId(vintage, kind, part) {
  return vintage.era + "-" + vintage.id + "-" + kind + "-" + part;
}
function vintageGroupId(vintage, kind) {
  return vintage.era + "-" + vintage.id + "-" + kind;
}
function vintageFile(vintage, kind) {
  return vintage.era === "historical"
    ? kind + "-" + vintage.id + ".pmtiles"
    : "current-" + kind + "-" + vintage.id + ".pmtiles";
}
const currentSources = {};
const currentLayers = [];
const currentLabelLayers = [];
for (const vintage of VINTAGE_REGISTRY) {
  for (const kind of vintage.kinds) {
    const source = vintageSourceId(vintage, kind);
    currentSources[source] = {
      type: "vector",
      url: pmtilesUrl(vintageFile(vintage, kind)),
      maxzoom: kind === "provinces" ? 8 : 10,
    };
    const minzoom = kind === "provinces" ? 4 : 8;
    currentLayers.push(
      {
        id: vintageLayerId(vintage, kind, "fill"), type: "fill", source,
        "source-layer": kind, minzoom,
        layout: { visibility: "none" },
        paint: { "fill-color": vintage.colors[kind], "fill-opacity": 0.10 },
      },
      {
        id: vintageLayerId(vintage, kind, "line"), type: "line", source,
        "source-layer": kind + "_lines", minzoom,
        layout: { visibility: "none" },
        paint: {
          "line-color": vintage.colors[kind],
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 1.0, 12, 1.8],
          ...(vintage.dash ? { "line-dasharray": vintage.dash } : {}),
        },
      }
    );
    currentLabelLayers.push({
      id: vintageLayerId(vintage, kind, "label"), type: "symbol", source,
      "source-layer": kind + "_labels",
      minzoom: kind === "provinces" ? 5 : 11,
      ...(kind === "provinces" ? { maxzoom: 10 } : {}),
      layout: {
        visibility: "none",
        "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"],
        "text-size": kind === "provinces" ? 11 : 10,
      },
      paint: {
        "text-color": vintage.colors[kind],
        "text-halo-color": "#ffffff", "text-halo-width": 1.2,
      },
    });
  }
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
      ...currentSources,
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
        filter: ["!=", ["get", "disputed"], 1],
        paint: { "fill-color": "#2b7bbb", "fill-opacity": 0.14 },
      },
      {
        id: "provinces-line", type: "line", source: "provinces", "source-layer": "provinces_lines",
        filter: ["!=", ["get", "disputed"], 1],
        paint: { "line-color": "#1d5c8a", "line-width": ["interpolate", ["linear"], ["zoom"], 4, 1.2, 10, 2.2] },
      },
      // Disputed island districts omitted by GADM (Hoang Sa/Truong Sa):
      // same blue family as old provinces, dashed to mark disputed status.
      {
        id: "provinces-disputed-fill", type: "fill", source: "provinces", "source-layer": "provinces",
        filter: ["==", ["get", "disputed"], 1],
        paint: { "fill-color": "#2b7bbb", "fill-opacity": 0.20 },
      },
      {
        id: "provinces-disputed-line", type: "line", source: "provinces", "source-layer": "provinces_lines",
        filter: ["==", ["get", "disputed"], 1],
        paint: {
          "line-color": "#1d5c8a",
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 1.4, 10, 2.2],
          "line-dasharray": [3, 2],
        },
      },
      {
        id: "provinces-disputed-marker", type: "circle", source: "provinces",
        "source-layer": "provinces_labels",
        filter: ["==", ["get", "disputed"], 1],
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, 4, 8, 6, 12, 5],
          "circle-color": "rgba(43, 123, 187, 0.25)",
          "circle-stroke-color": "#1d5c8a", "circle-stroke-width": 1.6,
        },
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
      ...currentLayers,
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
        filter: ["!=", ["get", "disputed"], 1],
        minzoom: 5, maxzoom: 10,
        layout: { "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": 11 },
        paint: { "text-color": "#14405e", "text-halo-color": "#ffffff", "text-halo-width": 1.2 },
      },
      {
        id: "provinces-disputed-label", type: "symbol", source: "provinces",
        "source-layer": "provinces_labels",
        filter: ["==", ["get", "disputed"], 1],
        minzoom: 4, maxzoom: 12,
        layout: {
          "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"],
          "text-size": 11, "text-offset": [0, 0.9], "text-anchor": "top",
          "text-allow-overlap": true,
        },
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
      ...currentLabelLayers,
    ],
  },
});

map.addControl(new maplibregl.NavigationControl(), "top-right");
map.addControl(
  new maplibregl.AttributionControl({
    compact: true,
    customAttribution: "Old boundaries: GADM 4.1; disputed islands thanglequoc (MIT) / sapnhap.bando.com.vn · Historical 1979-2008: epix-project/gadmVN (MIT), derived from GADM 3.6 · Current: thanglequoc (MIT) / sapnhap.bando.com.vn",
  }),
  "bottom-right"
);

// Legend layer toggles. Label layers need both their group and Labels on.
const LAYER_GROUPS = {
  provinces: ["provinces-fill", "provinces-line", "provinces-label",
    "provinces-disputed-fill", "provinces-disputed-line",
    "provinces-disputed-marker", "provinces-disputed-label"],
  districts: ["capitals-line", "districts-fill", "districts-line", "districts-label"],
  wards: ["wards-fill", "wards-line", "wards-label"],
  basemap: ["basemap"],
};
for (const vintage of VINTAGE_REGISTRY) {
  for (const kind of vintage.kinds) {
    LAYER_GROUPS[vintageGroupId(vintage, kind)] = [
      vintageLayerId(vintage, kind, "fill"),
      vintageLayerId(vintage, kind, "line"),
      vintageLayerId(vintage, kind, "label"),
    ];
  }
}
// Two modes over the same ingested vintages/sources: provincial compares
// province-level layers over time; sub-provincial shows districts/wards.
// Labels and basemap are shared. Switching mode unchecks (turns off) the
// outgoing mode's toggles; each mode's toggle state is remembered and
// restored when you switch back.
const MODE_GROUPS = {
  provincial: ["provinces", ...VINTAGE_REGISTRY.map((v) => vintageGroupId(v, "provinces"))],
  subprovincial: ["districts", "wards",
    ...VINTAGE_REGISTRY.filter((v) => v.kinds.includes("wards"))
      .map((v) => vintageGroupId(v, "wards"))],
};
const SHARED_GROUPS = ["labels", "basemap"];
let activeMode = "provincial";
// Remembered toggle state per mode; initial values are the HTML defaults
// (old provinces/districts/wards on, current layers off).
const modeToggleState = { provincial: {}, subprovincial: {} };
for (const [mode, groups] of Object.entries(MODE_GROUPS)) {
  for (const group of groups) {
    modeToggleState[mode][group] = document.getElementById("toggle-" + group).checked;
  }
}
function groupInActiveMode(group) {
  return MODE_GROUPS[activeMode].includes(group) || SHARED_GROUPS.includes(group);
}
function applyLegend() {
  const labelsOn = document.getElementById("toggle-labels").checked;
  for (const [group, layerIds] of Object.entries(LAYER_GROUPS)) {
    const groupOn = groupInActiveMode(group) &&
      document.getElementById("toggle-" + group).checked;
    for (const id of layerIds) {
      const visible = groupOn && (!id.endsWith("-label") || labelsOn);
      if (map.getLayer(id)) {
        map.setLayoutProperty(id, "visibility", visible ? "visible" : "none");
      }
    }
  }
  // Legend shows only the active mode's groups plus shared toggles.
  for (const [mode, groups] of Object.entries(MODE_GROUPS)) {
    for (const group of groups) {
      document.getElementById("row-" + group).hidden = mode !== activeMode;
    }
  }
  // Keep debug readout above the (now taller) legend.
  const legendEl = document.getElementById("legend");
  document.getElementById("debug").style.bottom =
    (legendEl.offsetHeight + 20) + "px";
  for (const mode of Object.keys(MODE_GROUPS)) {
    const btn = document.getElementById("mode-" + mode);
    btn.classList.toggle("active", mode === activeMode);
    btn.setAttribute("aria-pressed", mode === activeMode ? "true" : "false");
  }
}
function setMode(mode) {
  if (mode === activeMode || !MODE_GROUPS[mode]) return;
  // Remember outgoing state, then turn its toggles off.
  for (const group of MODE_GROUPS[activeMode]) {
    const box = document.getElementById("toggle-" + group);
    modeToggleState[activeMode][group] = box.checked;
    box.checked = false;
  }
  activeMode = mode;
  // Restore incoming mode's remembered toggles.
  for (const group of MODE_GROUPS[activeMode]) {
    document.getElementById("toggle-" + group).checked =
      !!modeToggleState[activeMode][group];
  }
  // Selection/identify belonged to the other mode's layers; clear it.
  document.getElementById("result").hidden = true;
  if (map.getSource("selectedFill")) {
    map.getSource("selectedFill").setData({ type: "FeatureCollection", features: [] });
    map.getSource("selectedLine").setData({ type: "FeatureCollection", features: [] });
  }
  applyLegend();
}
for (const mode of Object.keys(MODE_GROUPS)) {
  document.getElementById("mode-" + mode)
    .addEventListener("click", () => setMode(mode));
}
for (const id of [...Object.keys(LAYER_GROUPS), "labels"]) {
  document.getElementById("toggle-" + id).addEventListener("change", applyLegend);
}
map.on("load", applyLegend);

// Priority order for the primary identification (topmost first).
const IDENTIFY_LAYERS = [
  ...VINTAGE_REGISTRY.filter((v) => v.era === "current").reverse().flatMap((v) => [
    vintageLayerId(v, "wards", "fill"),
    vintageLayerId(v, "provinces", "fill"),
  ]),
  "wards-fill", "districts-fill", "provinces-disputed-fill",
  "provinces-disputed-marker", "provinces-fill",
  ...VINTAGE_REGISTRY.filter((v) => v.era === "historical").reverse()
    .map((v) => vintageLayerId(v, "provinces", "fill")),
];
// Chronological order for the point-history list.
const HISTORY_LAYERS = [
  ...VINTAGE_REGISTRY.filter((v) => v.era === "historical")
    .map((v) => [vintageLayerId(v, "provinces", "fill"), "Province " + v.id]),
  ["provinces-fill", "Old province"],
  ["provinces-disputed-fill", "Old island district (disputed)"],
  ["districts-fill", "Old district"],
  ["wards-fill", "Old capital ward"],
  ...VINTAGE_REGISTRY.filter((v) => v.era === "current").flatMap((v) => [
    [vintageLayerId(v, "provinces", "fill"), "Province " + v.id],
    [vintageLayerId(v, "wards", "fill"), "Ward " + v.id],
  ]),
];
// Fill layer -> legend group, so identify/history only consider the
// active mode's layers.
const LAYER_GROUP_OF = {
  "provinces-fill": "provinces",
  "provinces-disputed-fill": "provinces",
  "provinces-disputed-marker": "provinces",
  "districts-fill": "districts",
  "wards-fill": "wards",
};
for (const vintage of VINTAGE_REGISTRY) {
  for (const kind of vintage.kinds) {
    LAYER_GROUP_OF[vintageLayerId(vintage, kind, "fill")] =
      vintageGroupId(vintage, kind);
  }
}
function activeIdentifyLayers() {
  return IDENTIFY_LAYERS.filter((id) => groupInActiveMode(LAYER_GROUP_OF[id]));
}
// Fill layer -> vector source + source layers, for rebuilding a whole
// selected feature from its tile fragments.
const IDENTIFY_SOURCES = {
  "wards-fill": ["capitalWards", "capital_wards", "capital_wards_lines"],
  "districts-fill": ["districts", "districts", "districts_lines"],
  "provinces-fill": ["provinces", "provinces", "provinces_lines"],
  "provinces-disputed-fill": ["provinces", "provinces", "provinces_lines"],
  "provinces-disputed-marker": ["provinces", "provinces", "provinces_lines"],
};
for (const vintage of VINTAGE_REGISTRY) {
  for (const kind of vintage.kinds) {
    IDENTIFY_SOURCES[vintageLayerId(vintage, kind, "fill")] = [
      vintageSourceId(vintage, kind), kind, kind + "_lines",
    ];
  }
}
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
  if (props.valid_from) {
    return (strings["label.validity"] || "Valid") + ": " + props.valid_from +
      " to " + (props.valid_to || "present");
  }
  const hcmcDistrict =
    props.level === 2 && (props.province === "Hồ Chí Minh" || props.name === "Hồ Chí Minh");
  const key = hcmcDistrict ? "validity.to2020" : "validity.to2025";
  const fallback = hcmcDistrict ? "— to 31 Dec 2020" : "— to 30 Jun 2025";
  return (strings["label.validity"] || "Valid") + ": " + (strings[key] || fallback);
}

map.on("click", (event) => {
  const identifyLayers = activeIdentifyLayers();
  const rendered = map.queryRenderedFeatures(event.point, { layers: identifyLayers });
  const byLayer = {};
  for (const f of rendered) if (!byLayer[f.layer.id]) byLayer[f.layer.id] = f;
  const features = identifyLayers.map((id) => byLayer[id]).filter(Boolean);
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
  document.getElementById("result-note").textContent =
    props.note_key ? (strings[props.note_key] || "") : "";
  // Point history across the layers currently rendered at this point
  // (hidden vintages are not queried; a date picker will drive that).
  const history = HISTORY_LAYERS
    .filter(([id]) => byLayer[id] && groupInActiveMode(LAYER_GROUP_OF[id]))
    .map(([id, label]) => {
      const p = byLayer[id].properties;
      return label + ": " + p.name + (p.province && p.level === 3 ? ", " + p.province : "");
    });
  document.getElementById("result-history").textContent =
    history.length > 1
      ? (strings["label.history"] || "Jurisdictions at this point") + "\n" + history.join("\n")
      : "";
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
