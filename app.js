// QuanCu-TinhCu simple viewer.
// Config points for later moves (custom domain / data on another server):
const APP_VERSION = "0.11.1"; // bump on every push; shown in debug overlay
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
  set("credits-summary", "panel.credits");
  set("legend-title", "legend.title");
  set("legend-labels", "legend.labels");
  set("legend-basemap", "legend.basemap");
  set("legend-future", "legend.futureCity");
  set("mode-provincial", "mode.provincial");
  set("mode-subprovincial", "mode.subprovincial");
  set("slider-primary-label", "slider.primary");
  set("slider-comparison-label", "slider.comparison");
  document.getElementById("slider-prev").setAttribute("aria-label", strings["slider.previous"] || "Previous vintage");
  document.getElementById("slider-next").setAttribute("aria-label", strings["slider.next"] || "Next vintage");
  if (typeof renderControls === "function") renderControls();
  if (strings["app.title"]) document.title = strings["app.title"];
}

function pmtilesUrl(file) {
  return "pmtiles://" + new URL(DATA_BASE_URL + file, window.location.href).href;
}


// Dated vintage registry: every selectable stop on the timeline slider,
// in chronological order. Historical snapshots and current vintages tile
// from their own PMTiles; the GADM old layers are promoted to a registry
// descriptor too (era "gadm") even though their sources/layers are the
// original hard-coded ones in the style below, so the slider, comparison
// dropdown, colours and tap-identify treat every vintage uniformly.
// Ingestion is unchanged: a new vintage is a new registry entry (plus its
// tiles); intermediate vintages (2026-04-30 Dong Nai, 2026-09-01 Quang
// Ninh) slot in as extra entries without restructuring.
const VINTAGE_REGISTRY = [
  // Historical province snapshots (epix gadmVN, derived from GADM 3.6).
  { id: "1979", era: "historical", kinds: ["provinces"], count: 40, valid_from: "1979", valid_to: "1989" },
  { id: "1990", era: "historical", kinds: ["provinces"], count: 44, valid_from: "1990", valid_to: "1990" },
  { id: "1991", era: "historical", kinds: ["provinces"], count: 45, valid_from: "1991", valid_to: "1991" },
  { id: "1992", era: "historical", kinds: ["provinces"], count: 53, valid_from: "1992", valid_to: "1996" },
  { id: "1997", era: "historical", kinds: ["provinces"], count: 61, valid_from: "1997", valid_to: "2003" },
  { id: "2004", era: "historical", kinds: ["provinces"], count: 64, valid_from: "2004", valid_to: "2007" },
  { id: "2008", era: "historical", kinds: ["provinces"], count: 63, valid_from: "2008", valid_to: "2020" },
  // GADM 4.1 vintage as supplied: pre-2025 provinces (plus disputed
  // Hoang Sa/Truong Sa) provincially; districts/capitals + capital wards
  // bundled as one sub-provincial stop (HCMC districts pre-2021).
  { id: "gadm", era: "gadm", kinds: ["provinces", "subprovincial"], count: 63,
    valid_from: null, valid_to: "2025-06-30" },
  { id: "2025", era: "current", kinds: ["provinces", "wards"],
    counts: { provinces: 34, wards: 3321 },
    valid_from: "2025-07-01", valid_to: "2026-04-29" },
  { id: "2026", era: "current", kinds: ["provinces", "wards"],
    counts: { provinces: 34, wards: 3321 },
    valid_from: "2026-09-20", valid_to: null },
];
function vintageSourceId(vintage, kind) {
  return vintage.era + kind[0].toUpperCase() + kind.slice(1) + vintage.id;
}
function vintageLayerId(vintage, kind, part) {
  return vintage.era + "-" + vintage.id + "-" + kind + "-" + part;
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
  if (vintage.era === "gadm") continue; // sources/layers hard-coded in style
  for (const kind of vintage.kinds) {
    const source = vintageSourceId(vintage, kind);
    currentSources[source] = {
      type: "vector",
      url: pmtilesUrl(vintageFile(vintage, kind)),
      minzoom: kind === "provinces" ? 4 : 8,
      maxzoom: kind === "provinces" ? 8 : 10,
    };
    // Tile minzooms are the floor (no underzoom rendering): provinces
    // z4, current wards z8. Labels below appear earlier within range.
    const minzoom = kind === "provinces" ? 4 : 8;
    currentLayers.push(
      {
        id: vintageLayerId(vintage, kind, "fill"), type: "fill", source,
        "source-layer": kind, minzoom,
        layout: { visibility: "none" },
        paint: { "fill-color": "#2b7bbb", "fill-opacity": 0.14 },
      },
      {
        id: vintageLayerId(vintage, kind, "line"), type: "line", source,
        "source-layer": kind + "_lines", minzoom,
        layout: { visibility: "none" },
        paint: {
          "line-color": "#1d5c8a",
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 1.0, 12, 1.8],
        },
      }
    );
    currentLabelLayers.push({
      id: vintageLayerId(vintage, kind, "label"), type: "symbol", source,
      "source-layer": kind + "_labels",
      minzoom: kind === "provinces" ? 5 : 10,
      ...(kind === "provinces" ? { maxzoom: 10 } : {}),
      layout: {
        visibility: "none",
        "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"],
        "text-size": kind === "provinces" ? 11 : 10,
      },
      paint: {
        "text-color": "#14405e",
        "text-halo-color": "#ffffff", "text-halo-width": 1.2,
      },
    });
  }
}

// Opt-in dotted "future part of city" overlay (off by default).
// Annexation/promotion events whose constituent units exist, under an
// exact name, in an earlier primary vintage. A constituent is only
// dotted when it appears as its own unit in that vintage: merged
// predecessors (e.g. Song Be for Binh Duong, Quang Nam-Da Nang,
// Ha Son Binh for Ha Tay, Binh Tri Thien for Hue) are not marked,
// because only part of them later joins the city. The dotted outline
// reuses the primary vintage's boundary-line tiles, filtered by name,
// in purple round-cap dots — distinct from the orange dashed
// comparison and the blue/brown dashed disputed/capital lines.
const FUTURE_CITY_COLOR = "#7b1fa2";
const FUTURE_CITY_EVENTS = [
  { id: "haNoi2008", mode: "provincial", noteKey: "future.haNoi2008",
    names: ["Ha Tay", "Hà Tây"] },
  { id: "hcmc2025", mode: "provincial", noteKey: "future.hcmc2025",
    names: ["Binh Duong", "Bình Dương", "Ba Ria - Vung Tau", "Bà Rịa - Vũng Tàu"] },
  { id: "daNang2025", mode: "provincial", noteKey: "future.daNang2025",
    names: ["Quang Nam", "Quảng Nam"] },
  { id: "hue2025", mode: "provincial", noteKey: "future.hue2025",
    names: ["Thua Thien Hue", "Thừa Thiên Huế"] },
  { id: "thuDuc2021", mode: "subprovincial", noteKey: "future.thuDuc2021",
    names: ["Quận 2", "Quận 9", "Thủ Đức"] },
];
function futureEventFor(name, mode) {
  return FUTURE_CITY_EVENTS.find(
    (e) => e.mode === mode && e.names.includes(name)) || null;
}
function futureNamesForMode(mode) {
  return FUTURE_CITY_EVENTS
    .filter((e) => e.mode === mode)
    .flatMap((e) => e.names);
}
// One dotted layer per source that can be a primary stop before an
// event: the historical province snapshots, GADM provinces, and GADM
// districts (Thu Duc). Current 2025/2026 stops postdate every event.
const futureLayers = [];
for (const vintage of VINTAGE_REGISTRY) {
  if (vintage.era === "historical") {
    futureLayers.push({
      id: "future-" + vintage.id, type: "line",
      source: vintageSourceId(vintage, "provinces"),
      "source-layer": "provinces_lines", minzoom: 4,
      layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": FUTURE_CITY_COLOR,
        "line-width": ["interpolate", ["linear"], ["zoom"], 4, 2.2, 12, 3.2],
        "line-dasharray": [0.1, 1.8],
      },
    });
  }
}
futureLayers.push(
  {
    id: "future-gadm-provinces", type: "line", source: "provinces",
    "source-layer": "provinces_lines",
    layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": FUTURE_CITY_COLOR,
      "line-width": ["interpolate", ["linear"], ["zoom"], 4, 2.2, 12, 3.2],
      "line-dasharray": [0.1, 1.8],
    },
  },
  {
    id: "future-gadm-districts", type: "line", source: "districts",
    "source-layer": "districts_lines", minzoom: 7,
    layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": FUTURE_CITY_COLOR,
      "line-width": ["interpolate", ["linear"], ["zoom"], 7, 2.4, 13, 3.4],
      "line-dasharray": [0.1, 1.8],
    },
  }
);
const FUTURE_LAYER_IDS = futureLayers.map((l) => l.id);
function futureLayerIdFor(vintage, mode) {
  if (mode === "subprovincial") {
    return vintage.era === "gadm" ? "future-gadm-districts" : null;
  }
  if (vintage.era === "historical") return "future-" + vintage.id;
  if (vintage.era === "gadm") return "future-gadm-provinces";
  return null; // current stops postdate every event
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
      districts: { type: "vector", url: pmtilesUrl("districts.pmtiles"), minzoom: 7, maxzoom: 10 },
      capitalWards: { type: "vector", url: pmtilesUrl("capital-wards.pmtiles"), minzoom: 10, maxzoom: 12 },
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
      ...futureLayers,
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
        id: "districts-label", type: "symbol", source: "districts", "source-layer": "districts_labels", minzoom: 8,
        layout: { visibility: "none", "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": 11 },
        paint: { "text-color": "#14405e", "text-halo-color": "#ffffff", "text-halo-width": 1.2 },
      },
      {
        id: "wards-label", type: "symbol", source: "capitalWards", "source-layer": "capital_wards_labels", minzoom: 11,
        layout: { visibility: "none", "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": 10 },
        paint: { "text-color": "#14405e", "text-halo-color": "#ffffff", "text-halo-width": 1.2 },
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
// Credits collapsed by default: MapLibre's compact control starts
// expanded, so drop the show class; tapping the (i) button reveals it.
document.querySelector(".maplibregl-ctrl-attrib")
  ?.classList.remove("maplibregl-compact-show");

// Timeline slider + comparison dropdown (decision #69). At most two
// vintages render at once: the primary (slider, discrete stops in the
// active mode) in a blue shade that darkens with year, and an optional
// same-mode comparison in burnt-orange dashed outline with a faint
// (~10% opacity) orange fill so overlaid primary subsets fade slightly.
// Labels show for the primary only. Mode switch stays the level selector
// (Provincial / Sub-provincial); primary/comparison state is remembered
// per mode and restored on return. Labels/Basemap are shared toggles.
const PRIMARY_SHADES = [
  "#6baed6", "#5595c8", "#4782ba", "#3970ab", "#2e5f99",
  "#255186", "#1d4474", "#173863", "#112e52", "#0b2340",
];
const COMPARISON_COLOR = "#cc5500";
// Sub-provincial stops reuse the provincial shade for their vintage.
const SHADE_INDEX = { gadm: 7, "2025": 8, "2026": 9 };
// Lines that stay dashed even as primary (disputed islands, capitals).
const PRIMARY_DASHED = new Set(["provinces-disputed-line", "capitals-line"]);

function stopsForMode(mode) {
  return VINTAGE_REGISTRY.filter((v) =>
    mode === "provincial"
      ? v.kinds.includes("provinces")
      : v.era === "gadm" || v.kinds.includes("wards"));
}
function stopById(mode, id) {
  return stopsForMode(mode).find((v) => v.id === id) || null;
}
function primaryShade(vintage, mode) {
  const idx = mode === "provincial"
    ? stopsForMode(mode).indexOf(vintage)
    : SHADE_INDEX[vintage.id];
  return PRIMARY_SHADES[Math.min(Math.max(idx, 0), PRIMARY_SHADES.length - 1)];
}
// Layer ids for one stop in one mode, by part. The GADM sub-provincial
// stop bundles districts/capitals + capital wards (nested levels of the
// same vintage); identify lists are in tap-priority order.
function stopLayers(vintage, mode) {
  if (vintage.era === "gadm" && mode === "provincial") {
    return {
      fill: ["provinces-fill", "provinces-disputed-fill"],
      line: ["provinces-line", "provinces-disputed-line"],
      aux: ["provinces-disputed-marker"],
      label: ["provinces-label", "provinces-disputed-label"],
      identify: ["provinces-disputed-fill", "provinces-disputed-marker", "provinces-fill"],
    };
  }
  if (vintage.era === "gadm") {
    return {
      fill: ["districts-fill", "wards-fill"],
      line: ["capitals-line", "districts-line", "wards-line"],
      aux: [],
      label: ["districts-label", "wards-label"],
      identify: ["wards-fill", "districts-fill"],
    };
  }
  const kind = mode === "provincial" ? "provinces" : "wards";
  return {
    fill: [vintageLayerId(vintage, kind, "fill")],
    line: [vintageLayerId(vintage, kind, "line")],
    aux: [],
    label: [vintageLayerId(vintage, kind, "label")],
    identify: [vintageLayerId(vintage, kind, "fill")],
  };
}
const ALL_STOP_LAYER_IDS = [...new Set(
  ["provincial", "subprovincial"].flatMap((mode) =>
    stopsForMode(mode).flatMap((v) => {
      const l = stopLayers(v, mode);
      return [...l.fill, ...l.line, ...l.aux, ...l.label];
    }))
)];

let activeMode = "provincial";
const modeState = {
  provincial: { primary: "gadm", comparison: null },
  subprovincial: { primary: "gadm", comparison: null },
};
function stopLabel(vintage) {
  return vintage.era === "gadm"
    ? (strings["stop.oldGadm"] || "Old (GADM)")
    : vintage.id;
}
function stopDetail(vintage, mode) {
  if (vintage.era === "gadm") {
    return mode === "provincial"
      ? (strings["stop.gadmProvincesDetail"] || "63 provinces + disputed islands · pre-2025")
      : (strings["stop.gadmSubprovincialDetail"] ||
          "Districts/capitals + capital wards · pre-2025 (HCMC pre-2021)");
  }
  const kind = mode === "provincial" ? "provinces" : "wards";
  const count = vintage.counts ? vintage.counts[kind] : vintage.count;
  const template = kind === "provinces"
    ? (strings["stop.provincesDetail"] || "{count} provinces · valid {from}–{to}")
    : (strings["stop.wardsDetail"] || "{count} wards/communes · valid {from}–{to}");
  return template
    .replace("{count}", count.toLocaleString("en-US"))
    .replace("{from}", vintage.valid_from)
    .replace("{to}", vintage.valid_to || (strings["stop.present"] || "present"));
}
function positionChrome() {
  // Legend sits above the (wrapping) attribution bar; debug above legend.
  const attrib = document.querySelector(".maplibregl-ctrl-attrib");
  const legendEl = document.getElementById("legend");
  const bottom = (attrib ? attrib.offsetHeight : 24) + 12;
  legendEl.style.bottom = bottom + "px";
  document.getElementById("debug").style.bottom =
    (bottom + legendEl.offsetHeight + 8) + "px";
}
function renderControls() {
  const stops = stopsForMode(activeMode);
  const state = modeState[activeMode];
  const idx = Math.max(0, stops.findIndex((v) => v.id === state.primary));
  const primary = stops[idx];
  const slider = document.getElementById("slider-primary");
  slider.min = "0";
  slider.max = String(stops.length - 1);
  slider.step = "1";
  slider.value = String(idx);
  document.getElementById("slider-readout").textContent =
    stopLabel(primary) + " · " + stopDetail(primary, activeMode);
  document.getElementById("slider-prev").disabled = idx === 0;
  document.getElementById("slider-next").disabled = idx === stops.length - 1;
  document.getElementById("primary-swatch").style.background =
    primaryShade(primary, activeMode);
  const select = document.getElementById("slider-comparison");
  select.innerHTML = "";
  const none = document.createElement("option");
  none.value = "";
  none.textContent = strings["slider.none"] || "None";
  select.appendChild(none);
  for (const v of stops) {
    if (v.id === state.primary) continue;
    const opt = document.createElement("option");
    opt.value = v.id;
    opt.textContent = stopLabel(v) + " · " + stopDetail(v, activeMode).split(" · valid")[0];
    select.appendChild(opt);
  }
  select.value = state.comparison || "";
  for (const mode of Object.keys(modeState)) {
    const btn = document.getElementById("mode-" + mode);
    btn.classList.toggle("active", mode === activeMode);
    btn.setAttribute("aria-pressed", mode === activeMode ? "true" : "false");
  }
  positionChrome();
}
function paintStop(vintage, mode, role, labelsOn) {
  const layers = stopLayers(vintage, mode);
  const color = role === "primary" ? primaryShade(vintage, mode) : COMPARISON_COLOR;
  const setVis = (id, visible) => {
    if (map.getLayer(id)) {
      map.setLayoutProperty(id, "visibility", visible ? "visible" : "none");
    }
  };
  for (const id of layers.fill) {
    if (!map.getLayer(id)) continue;
    map.setPaintProperty(id, "fill-color", color);
    // Comparison fill is ~90% transparent: enough tint to tell the
    // overlay apart and fade primary subsets under it, not so much
    // that the primary boundaries get lost.
    map.setPaintProperty(id, "fill-opacity", role === "primary" ? 0.14 : 0.10);
    setVis(id, true);
  }
  for (const id of layers.line) {
    if (!map.getLayer(id)) continue;
    map.setPaintProperty(id, "line-color", color);
    const dash = role === "comparison" ? [6, 3]
      : PRIMARY_DASHED.has(id) ? [3, 2] : null;
    map.setPaintProperty(id, "line-dasharray", dash);
    setVis(id, true);
  }
  for (const id of layers.aux) {
    if (!map.getLayer(id)) continue;
    map.setPaintProperty(id, "circle-stroke-color", color);
    map.setPaintProperty(id, "circle-color",
      role === "primary" ? "rgba(43, 123, 187, 0.25)" : "rgba(204, 85, 0, 0.20)");
    setVis(id, true);
  }
  for (const id of layers.label) {
    if (!map.getLayer(id)) continue;
    map.setPaintProperty(id, "text-color", color);
    setVis(id, role === "primary" && labelsOn);
  }
  return layers;
}
function applyLegend() {
  const labelsOn = document.getElementById("toggle-labels").checked;
  const basemapOn = document.getElementById("toggle-basemap").checked;
  if (map.getLayer("basemap")) {
    map.setLayoutProperty("basemap", "visibility", basemapOn ? "visible" : "none");
  }
  for (const id of ALL_STOP_LAYER_IDS) {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "none");
  }
  const state = modeState[activeMode];
  const primary = stopById(activeMode, state.primary);
  const comparison = state.comparison
    ? stopById(activeMode, state.comparison) : null;
  let comparisonLayers = null;
  if (comparison) comparisonLayers = paintStop(comparison, activeMode, "comparison", labelsOn);
  const primaryLayers = paintStop(primary, activeMode, "primary", labelsOn);
  // Dotted future-city overlay: primary vintage only, opt-in.
  for (const id of FUTURE_LAYER_IDS) {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "none");
  }
  const futureOn = document.getElementById("toggle-future").checked;
  const futureLayerId = futureOn ? futureLayerIdFor(primary, activeMode) : null;
  if (futureLayerId && map.getLayer(futureLayerId)) {
    map.setFilter(futureLayerId,
      ["in", ["get", "name"], ["literal", futureNamesForMode(activeMode)]]);
    map.setLayoutProperty(futureLayerId, "visibility", "visible");
  }
  // Draw order: primary fill + lines, comparison fill (its faint tint
  // sits over the primary so subset boundaries fade slightly),
  // comparison lines (above primary), selection, primary labels.
  const order = [
    ...primaryLayers.fill,
    ...primaryLayers.line, ...primaryLayers.aux,
    ...(comparisonLayers ? comparisonLayers.fill : []),
    ...(comparisonLayers ? [...comparisonLayers.line, ...comparisonLayers.aux] : []),
    ...(futureLayerId ? [futureLayerId] : []),
    "selected-fill", "selected-glow", "selected-line",
    ...primaryLayers.label,
  ];
  for (const id of order) {
    if (map.getLayer(id)) map.moveLayer(id);
  }
  positionChrome();
}
function clearSelection() {
  document.getElementById("result").hidden = true;
  if (map.getSource("selectedFill")) {
    map.getSource("selectedFill").setData({ type: "FeatureCollection", features: [] });
    map.getSource("selectedLine").setData({ type: "FeatureCollection", features: [] });
  }
}
function setPrimary(id) {
  const state = modeState[activeMode];
  if (!stopById(activeMode, id) || state.primary === id) { renderControls(); return; }
  state.primary = id;
  if (state.comparison === id) state.comparison = null;
  clearSelection();
  renderControls();
  applyLegend();
}
function setComparison(id) {
  const state = modeState[activeMode];
  state.comparison = id && id !== state.primary && stopById(activeMode, id) ? id : null;
  clearSelection();
  renderControls();
  applyLegend();
}
function setMode(mode) {
  if (mode === activeMode || !modeState[mode]) return;
  activeMode = mode; // per-mode primary/comparison restored from modeState
  clearSelection();
  renderControls();
  applyLegend();
  // Sub-provincial layers only exist zoomed in; from a country view,
  // ease toward HCMC at a moderate zoom (still easy to pan to Ha Noi).
  // Never yank the view if already zoomed in somewhere else.
  if (mode === "subprovincial" && map.getZoom() < 7) {
    map.easeTo({ center: [106.7, 10.8], zoom: 8, duration: 1200 });
  }
}
for (const mode of Object.keys(modeState)) {
  document.getElementById("mode-" + mode)
    .addEventListener("click", () => setMode(mode));
}
document.getElementById("slider-primary").addEventListener("input", (event) => {
  const stops = stopsForMode(activeMode);
  setPrimary(stops[Number(event.target.value)].id);
});
document.getElementById("slider-prev").addEventListener("click", () => {
  const stops = stopsForMode(activeMode);
  const idx = stops.findIndex((v) => v.id === modeState[activeMode].primary);
  if (idx > 0) setPrimary(stops[idx - 1].id);
});
document.getElementById("slider-next").addEventListener("click", () => {
  const stops = stopsForMode(activeMode);
  const idx = stops.findIndex((v) => v.id === modeState[activeMode].primary);
  if (idx < stops.length - 1) setPrimary(stops[idx + 1].id);
});
document.getElementById("slider-comparison").addEventListener("change", (event) => {
  setComparison(event.target.value || null);
});
for (const id of ["labels", "basemap"]) {
  document.getElementById("toggle-" + id).addEventListener("change", applyLegend);
}
document.getElementById("toggle-future").addEventListener("change", () => {
  clearSelection(); // tap explanation depends on the toggle
  applyLegend();
});
renderControls();
window.addEventListener("resize", positionChrome);
map.on("load", applyLegend);
window.viewerState = () => ({
  mode: activeMode,
  primary: modeState[activeMode].primary,
  comparison: modeState[activeMode].comparison,
  futureCity: document.getElementById("toggle-future").checked,
});

// Tap-identify considers only the two rendered stops: the primary
// feature (highlighted) and the comparison feature at the same point.
function roleFeature(vintage, mode, point) {
  if (!vintage) return null;
  const layers = stopLayers(vintage, mode).identify
    .filter((id) => map.getLayer(id));
  const rendered = map.queryRenderedFeatures(point, { layers });
  for (const id of layers) {
    const f = rendered.find((r) => r.layer.id === id);
    if (f) return f;
  }
  return null;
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
  if (vintage.era === "gadm") continue;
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
  const state = modeState[activeMode];
  const primaryFeature = roleFeature(
    stopById(activeMode, state.primary), activeMode, event.point);
  const comparisonFeature = state.comparison
    ? roleFeature(stopById(activeMode, state.comparison), activeMode, event.point)
    : null;
  const feature = primaryFeature || comparisonFeature;
  const result = document.getElementById("result");
  if (!feature) {
    clearSelection();
    return;
  }
  // Highlight every loaded tile fragment of the primary feature (or the
  // comparison feature if the point is outside the primary vintage),
  // not just the tapped one; outline from the boundary-line layer so no
  // straight tile-edge segment is drawn through the polygon.
  const [source, fillLayer, lineLayer] = IDENTIFY_SOURCES[feature.layer.id];
  map.getSource("selectedFill").setData(
    collectFragments(source, fillLayer, feature.properties.id)
  );
  map.getSource("selectedLine").setData(
    collectFragments(source, lineLayer, feature.properties.id)
  );
  const props = feature.properties;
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
  // Role lines colour-coded to match the layers: primary in its
  // vintage's blue shade, comparison in burnt orange.
  const roleLine = (role, f, vintage) => {
    const p = f.properties;
    const color = role === "primary"
      ? primaryShade(vintage, activeMode) : COMPARISON_COLOR;
    const line = document.createElement("div");
    line.className = "role-line role-line-" + role;
    const swatch = document.createElement("span");
    swatch.className = "role-line-swatch";
    swatch.style.borderColor = color;
    swatch.style.background = role === "primary"
      ? color : "rgba(204, 85, 0, 0.10)";
    const label = document.createElement("span");
    label.className = "role-line-label";
    label.style.color = color;
    label.textContent = (strings["role." + role] || role) +
      " (" + stopLabel(vintage) + "): ";
    line.append(swatch, label, document.createTextNode(
      p.name + (p.province && p.level === 3 ? ", " + p.province : "")));
    return line;
  };
  const history = document.getElementById("result-history");
  history.replaceChildren();
  if (primaryFeature) {
    history.appendChild(roleLine("primary", primaryFeature,
      stopById(activeMode, state.primary)));
  }
  if (comparisonFeature) {
    history.appendChild(roleLine("comparison", comparisonFeature,
      stopById(activeMode, state.comparison)));
  }
  // Dotted-overlay explanation, only while the opt-in toggle is on and
  // the tapped primary unit is a future-city constituent.
  if (primaryFeature && document.getElementById("toggle-future").checked) {
    const event = futureEventFor(primaryFeature.properties.name, activeMode);
    if (event) {
      const line = document.createElement("div");
      line.className = "role-line role-line-future";
      const swatch = document.createElement("span");
      swatch.className = "role-line-swatch";
      swatch.style.borderColor = FUTURE_CITY_COLOR;
      const text = document.createElement("span");
      text.style.color = FUTURE_CITY_COLOR;
      text.textContent = (strings[event.noteKey] || "")
        .replace("{name}", primaryFeature.properties.name);
      line.append(swatch, text);
      history.appendChild(line);
    }
  }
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
