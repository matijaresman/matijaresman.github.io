const CANVAS_SIZES = [
  [1080, 1440],
  [1080, 1350],
  [1440, 1080],
  [1080, 1920],
  [1920, 1080],
];
// Custom resolution limits; sizes are rounded to even numbers, which the MP4 (H.264) export needs:
const CUSTOM_SIZE_MIN = 200;
const CUSTOM_SIZE_MAX = 4096;
let canvasW = 1080;
let canvasH = 1440;
const WRAP_RIGHT_PADDING = 40;
const FALLBACK_DURATION = 10;

// Scatter:
const GRID_UNITS = 60;
const BAND_RANGE = 120;
const ADAPT_SPEED = 0.002;

// Color palette:
const PALETTE = [
  { hex: "#FAFF00", name: "Yellow" },
  { hex: "#00CE00", name: "Lime Green" },
  { hex: "#0000AE", name: "True Azure" },
  { hex: "#81E9F2", name: "Electric Aqua" },
  { hex: "#FF00FA", name: "Magenta" },
  { hex: "#870000", name: "Blood Red" },
];

// Font files (NOT baked):
const FONT_FILES = [
  "assets/HARBER.ttf"
];

let HB = null;
const hbReady = import("./libraries/harfbuzz/index.mjs").then((mod) => {
  HB = mod;
  return mod;
});

// Globals:

let p5Canvas;
let panelEl, canvasHolderEl, tabBarEl, boxSettingsEl;
let currentFontPath = FONT_FILES[0];

let hbFace = null;
let fvarAxes = [];

// Axes left out of the UI and pinned to a fixed value:
const FIXED_AXES = {};

let bgColor = "#870000";
let transparentBg = false;
let zoom = 1;

let playing = false;
let playStartMillis = 0;
let currentT = 0;
let fps = 30;

// MP4 export:
const MP4_MAX_SECONDS = 20;
let exportingVideo = false;
let cancelVideoExport = false;

// PNG sequence export:
const SIM_RATE = 60; // sound smoothing runs at the live draw rate so exports animate like the preview
let exportingFrames = false;
let exportStart = 0; // seconds
let exportEnd = Math.min(MP4_MAX_SECONDS, FALLBACK_DURATION);
let exportRangeEl;
let cancelFrameExport = false;

let statusEl, timeSlider, playButton, scrubLabel;
let presetStatusEl; // messages of the preset actions, shown inside the Presets section

let overlapMaskCanvas, overlapMaskCtx;

// Background image (one at a time), drawn over the background color and under the text.
// It always covers the whole canvas: scale 1 = just big enough, position -100..100 % pans across
// the part that sticks out (0 = centred).
let bgImage = { img: null, dataUrl: null, name: "", opacity: 100, scale: 1, x: 0, y: 0 };
let bgImageUIEl;
let bgImageShow = false; // section switch: the image is only drawn/exported while ticked
let guidesControlsEl;

let boxes = [];
let activeBoxIndex = 0;
let nextBoxId = 1;

// Margins and guide lines -- defaults:
const MARGIN_COLOR = "#FF00FA";
const GUIDE_COLOR = "#0000AE";
const GRID_COLOR = "#00CE00";
let margins = { show: false, top: 80, bottom: 80, left: 80, right: 80, color: MARGIN_COLOR };
// Grid:
let grid = { show: false, rows: 2, columns: 6, color: GRID_COLOR };
let guides = [];
let guidesShow = false; // section switch for all custom guide lines (each line also has its own Show)
let activeGuideIndex = 0;
let nextGuideId = 1;
let guideTabBarEl, guideSettingsEl;
let guidesCanvas, guidesCtx;

// Audio reactivity:
let audioEl;
let audioCtx = null;
let audioSourceNode = null;
let audioBuffer = null;
let envelope = null;
let envelopeRate = 20;
let audioDuration = 0;
let audioLoaded = false;
let audioStatusEl;

// Live frequency analysis:
let analyser = null;
let spectrum = new Uint8Array(1024);
let loudness = 0;
let quietLevel = 1;
let loudLevel = 0;
let soundMeterEl;

// Frequency bands (each one normalized against its own recent quietest/loudest, like the overall level):
const FREQ_BANDS = [
  { key: "low", name: "Lows", from: 20, to: 250 },
  { key: "lowMid", name: "Lower mids", from: 250, to: 500 },
  { key: "highMid", name: "Upper mids", from: 500, to: 4000 },
  { key: "high", name: "Highs", from: 4000, to: 20000 },
];
const FFT_SIZE = 2048;
let bandQuiet = [1, 1, 1, 1];
let bandLoud = [0, 0, 0, 0];
let bandLevels = [0, 0, 0, 0]; // 0..1 per band

function resetSoundLevels() {
  loudness = 0;
  quietLevel = 1;
  loudLevel = 0;
  bandQuiet = [1, 1, 1, 1];
  bandLoud = [0, 0, 0, 0];
  bandLevels = [0, 0, 0, 0];
}

// TEXT boxes:

function createBox(overrides) {
  return Object.assign(
    {
      id: 0,
      label: "Text",
      uiText: "MBZ\n34",
      fontSize: 260,
      lineHeight: 300,
      offsetX: 80,
      align: "left", // "left" | "center" | "right": X is the left edge, the middle or the right edge of the text
      offsetY: 80, // = top margin, so a new box is really top aligned
      valign: "top", // "top" | "middle" | "bottom": Y is the top edge, the middle or the bottom edge of the text
      kerning: 0,

      strokeColor: "#81E9F2",
      fillColor: "#FF00FA",
      strokeThickness: 2,
      renderMode: "fill-nonzero",
      ringCount: 4,
      ringInterval: 8,
      overlapColor: "#870000",

      axisValues: {},
      axisLoudValues: {},
      axisReactive: {},
      minReactThreshold: 0,
      maxReactThreshold: 100,

      soundCirclesEnabled: true,
      scatterMinReact: 0,
      scatterMaxReact: 100,
      scatterSource: "level", // "level" (overall loudness) or "bands" (frequency bands)
      bandReactivity: { low: 100, lowMid: 100, highMid: 100, high: 100 },
      circleMax: 4,
      pointsMax: 4,
      sizeVariationMax: 0.7,
      scatterMin: 0,
      scatterMax: 30,
      contrast: 1.0,
      flicker: 0.3,
      speed: 0.25,
      flickerPhase: 0,
      bands: null,
      bandLoudness: 0,
      chaos: 0,

      hbFont: null,
      hbBuffer: null,
      hbFaceRef: null,

      tabButtonEl: null,
      ui: {},
    },
    overrides
  );
}

function applyDefaultAxesToBox(box) {
  box.axisValues = {};
  box.axisLoudValues = {};
  box.axisReactive = {};
  fvarAxes.forEach((axis) => {
    box.axisValues[axis.tag] = axis.default;
    box.axisLoudValues[axis.tag] = axis.max;
  });
  const wght = fvarAxes.find((a) => a.tag === "wght");
  if (wght) box.circleMax = Math.min(wght.max, Math.max(wght.min, box.circleMax));
}

function addBox() {
  const b = createBox({
    id: nextBoxId,
    label: `Text ${nextBoxId}`,
  });
  nextBoxId++;
  applyDefaultAxesToBox(b);
  boxes.push(b);
  activeBoxIndex = boxes.length - 1;
  buildTabBar();
  renderBoxSettingsUI();
}

function duplicateBox(index) {
  const src = boxes[index];
  const plain = JSON.parse(
    JSON.stringify({
      ...src,
      hbFont: undefined,
      hbBuffer: undefined,
      hbFaceRef: undefined,
      tabButtonEl: undefined,
      ui: undefined,
    })
  );
  const clone = createBox({
    ...plain,
    id: nextBoxId,
    label: src.label + " copy",
  });
  nextBoxId++;
  boxes.splice(index + 1, 0, clone);
  activeBoxIndex = index + 1;
  buildTabBar();
  renderBoxSettingsUI();
}

function removeBox(index) {
  if (boxes.length <= 1) return;
  boxes.splice(index, 1);
  activeBoxIndex = Math.max(0, Math.min(activeBoxIndex, boxes.length - 1));
  buildTabBar();
  renderBoxSettingsUI();
}

// SETUP FUNCTION:

function setup() {
  canvasHolderEl = select("#canvas-holder");
  panelEl = select("#panel");

  p5Canvas = createCanvas(canvasW, canvasH);
  p5Canvas.parent(canvasHolderEl);
  p5Canvas.elt.style.width = "";
  p5Canvas.elt.style.height = "";

  // Separate canvas on top of the p5 canvas for guides:
  guidesCanvas = document.createElement("canvas");
  guidesCanvas.className = "guides-overlay";
  canvasHolderEl.elt.appendChild(guidesCanvas);
  guidesCtx = guidesCanvas.getContext("2d");

  audioEl = createElement("audio");
  audioEl.hide();
  audioEl.parent(canvasHolderEl);
  audioEl.elt.addEventListener("ended", () => {
    playing = false;
    if (playButton) playButton.html("Play");
  });

  boxes = [createBox({ id: nextBoxId++, label: "Text 1" })];
  activeBoxIndex = 0;

  buildGlobalControls();
  loadFontFile(FONT_FILES[0]);
  updateTimelineRange();

  playStartMillis = millis();
}

// Controls:

function section(title, parent) {
  createElement("h3", title).parent(parent || panelEl);
}

// Wraps each heading and the controls after it (up to the next heading) in a
// <div class="panel-section">, so every section can be shown as its own card.
// Children already grouped into sections of their own (the margins / guides block) are left as
// they are; sub-headings inside a section (e.g. in the text box settings) stay part of it.
function groupSections(container, className = "panel-section") {
  let current = null;
  for (const child of [...container.children]) {
    if (child.tagName === "H3") {
      current = document.createElement("div");
      current.className = className;
      container.insertBefore(current, child);
      current.appendChild(child);
    } else if (child.querySelector(":scope > .panel-section")) {
      current = null;
    } else if (current) {
      current.appendChild(child);
    }
  }
}

function fieldRow(parent) {
  const row = createDiv("").parent(parent || panelEl);
  row.addClass("field-row");
  return row;
}

function fieldLabel(container, name, valueText) {
  const row = createDiv("").parent(container);
  row.addClass("field-label");
  createSpan(name).parent(row);
  if (valueText === undefined) return null;
  const v = createSpan(valueText).parent(row);
  v.addClass("val");
  return v;
}

// Field label with a typeable number box instead of a plain value.
// The box commits on Enter or when it loses focus; typed values are clamped to [min, max].
function valueInputLabel(container, name, val, min, max, step, onCommit) {
  const row = createDiv("").parent(container);
  row.addClass("field-label");
  createSpan(name).parent(row);

  const input = createElement("input").parent(row);
  input.addClass("val-input");
  input.attribute("type", "number");
  input.attribute("min", min);
  input.attribute("max", max);
  input.attribute("step", step);

  // Show at least the slider's precision, more if a finer value was typed:
  const decimals = Math.min(4, String(step).includes(".") ? String(step).split(".")[1].length : 0);
  const format = (v) => {
    const fixed = Number(v).toFixed(decimals);
    return Number(fixed) === Number(v) ? fixed : String(Math.round(v * 10000) / 10000);
  };
  let current = val;
  const show = (v) => {
    current = v;
    input.elt.value = format(v);
  };
  show(val);

  input.elt.addEventListener("change", () => {
    let v = parseFloat(input.elt.value);
    if (!isFinite(v)) {
      show(current);
      return;
    }
    v = Math.min(max, Math.max(min, v));
    show(v);
    onCommit(v);
  });
  input.elt.addEventListener("keydown", (e) => {
    if (e.key === "Enter") input.elt.blur();
    if (e.key === "Escape") {
      show(current);
      input.elt.blur();
    }
  });

  return {
    // Update from elsewhere (slider, playback); leaves the box alone while someone is typing in it.
    sync(v) {
      if (document.activeElement !== input.elt) show(v);
    },
  };
}

function sliderField(parent, name, min, max, val, step, onChange) {
  const wrap = createDiv("").parent(parent);
  wrap.addClass("field");
  let s;
  const label = valueInputLabel(wrap, name, val, min, max, step, (v) => {
    s.value(v);
    onChange(v);
  });
  s = createSlider(min, max, val, step).parent(wrap);
  s.input(() => {
    onChange(s.value());
    label.sync(s.value()); // onChange may have corrected the slider (e.g. a clamped value)
  });
  return s;
}

function colorField(parent, name, initial, onChange) {
  const wrap = createDiv("").parent(parent);
  wrap.addClass("field");
  const labelRow = createDiv("").parent(wrap);
  labelRow.addClass("field-label");
  createSpan(name).parent(labelRow);
  const hexInput = createElement("input").parent(labelRow);
  hexInput.addClass("val-input");
  hexInput.attribute("type", "text");
  hexInput.attribute("maxlength", 7);
  hexInput.attribute("spellcheck", "false");
  hexInput.elt.value = String(initial).toUpperCase();

  // Free color picker; the palette colors show up as quick picks in its dropdown.
  const input = createElement("input").parent(wrap);
  input.attribute("type", "color");
  input.attribute("list", ensurePaletteDatalist());
  input.elt.value = String(initial).toLowerCase();
  input.elt.addEventListener("input", () => {
    const v = input.elt.value.toUpperCase();
    onChange(v);
    hexInput.elt.value = v;
  });

  // Typed hex: accepts #RRGGBB, RRGGBB, #RGB or RGB.
  hexInput.elt.addEventListener("change", () => {
    let h = hexInput.elt.value.trim().replace(/^#/, "");
    if (/^[0-9a-f]{3}$/i.test(h)) h = h.split("").map((c) => c + c).join("");
    if (!/^[0-9a-f]{6}$/i.test(h)) {
      hexInput.elt.value = input.elt.value.toUpperCase();
      return;
    }
    const v = "#" + h.toUpperCase();
    hexInput.elt.value = v;
    input.elt.value = v.toLowerCase();
    onChange(v);
  });
  hexInput.elt.addEventListener("keydown", (e) => {
    if (e.key === "Enter") hexInput.elt.blur();
  });

  return input;
}

function ensurePaletteDatalist() {
  const id = "palette-colors";
  if (!document.getElementById(id)) {
    const list = document.createElement("datalist");
    list.id = id;
    PALETTE.forEach((c) => {
      const opt = document.createElement("option");
      opt.value = c.hex.toLowerCase();
      opt.label = c.name;
      list.appendChild(opt);
    });
    document.body.appendChild(list);
  }
  return id;
}

// Shows or hides the whole field (label + control) of a slider / color input.
function setFieldShown(fieldEl, shown) {
  if (fieldEl && fieldEl.elt && fieldEl.elt.parentElement) {
    fieldEl.elt.parentElement.style.display = shown ? "" : "none";
  }
}

// Only the settings the selected render mode actually uses are shown.
function updateRenderModeUI(box) {
  const m = box.renderMode;
  const usesStroke = m === "stroke" || m === "fill-outline" || m === "rings";
  const usesFill = m === "fill-nonzero" || m === "fill-evenodd" || m === "fill-outline";
  const usesRings = m === "rings";
  setFieldShown(box.ui.strokeWidthField, usesStroke);
  setFieldShown(box.ui.ringCountField, usesRings);
  setFieldShown(box.ui.ringIntervalField, usesRings);
  setFieldShown(box.ui.strokeColorField, usesStroke);
  setFieldShown(box.ui.fillColorField, usesFill);
  setFieldShown(box.ui.overlapColorField, m === "fill-evenodd");
}

// Global Controls

function buildGlobalControls() {
  statusEl = createDiv("Loading font...");
  statusEl.addClass("status");
  statusEl.parent(panelEl);

  // Saved layouts:
  buildLayoutControls();

  // Canvas-level settings:
  section("Canvas");
  const sizeWrap = createDiv("").parent(panelEl);
  sizeWrap.addClass("field");
  fieldLabel(sizeWrap, "Resolution");
  const sizeSelect = createSelect().parent(sizeWrap);
  for (const [w, h] of CANVAS_SIZES) sizeSelect.option(`${w} × ${h}`, `${w}x${h}`);
  sizeSelect.option("Custom ...", "custom");
  sizeSelectEl = sizeSelect;

  // Width / height boxes, shown for "Custom":
  customSizeEl = fieldRow(panelEl);
  const customInputs = ["Width (px)", "Height (px)"].map((name) => {
    const wrap = createDiv("").parent(customSizeEl);
    wrap.addClass("field");
    fieldLabel(wrap, name);
    const input = createElement("input").parent(wrap);
    input.attribute("type", "number");
    input.attribute("min", CUSTOM_SIZE_MIN);
    input.attribute("max", CUSTOM_SIZE_MAX);
    input.attribute("step", 2);
    input.elt.addEventListener("keydown", (e) => {
      if (e.key === "Enter") input.elt.blur();
    });
    return input.elt;
  });
  [customWidthEl, customHeightEl] = customInputs;
  const applyCustomSize = () => {
    const size = (el, fallback) => {
      const v = parseFloat(el.value);
      if (!isFinite(v)) return fallback;
      return Math.min(CUSTOM_SIZE_MAX, Math.max(CUSTOM_SIZE_MIN, Math.round(v / 2) * 2));
    };
    setCanvasSize(size(customWidthEl, canvasW), size(customHeightEl, canvasH));
    syncSizeUI(true);
  };
  for (const el of customInputs) el.addEventListener("change", applyCustomSize);

  sizeSelect.changed(() => {
    if (sizeSelect.value() === "custom") {
      syncSizeUI(true); // keep the current size, just show the boxes
      return;
    }
    const [w, h] = sizeSelect.value().split("x").map(Number);
    setCanvasSize(w, h);
    syncSizeUI();
  });
  syncSizeUI();
  bgColorInputEl = colorField(panelEl, "Background", bgColor, (v) => (bgColor = v));
  const transparentCb = createCheckbox("Transparent background", transparentBg).parent(panelEl);
  transparentCbEl = transparentCb;
  transparentCb.style("color", "#ccc");
  transparentCb.style("font-size", "12px");
  transparentCb.style("margin-bottom", "10px");
  transparentCb.changed(() => {
    transparentBg = transparentCb.checked();
    p5Canvas.elt.classList.toggle("transparent-bg", transparentBg);
  });
  zoomSliderEl = sliderField(panelEl, "Zoom (centered, x)", 1, 5, zoom, 0.01, (v) => (zoom = v));

  // Audio:
  section("Audio");
  audioStatusEl = createDiv("No audio loaded -- reactive axes will stay flat.");
  audioStatusEl.addClass("status");
  audioStatusEl.parent(panelEl);

  const audioFileWrap = createDiv("").parent(panelEl);
  audioFileWrap.addClass("field");
  const audioInput = createFileInput((file) => {
    if (file && file.data) loadAudioFile(file);
  }).parent(audioFileWrap);
  audioInput.attribute("accept", "audio/*");

  // Sampling detail: a value box only
  const rateWrap = createDiv("").parent(panelEl);
  rateWrap.addClass("field");
  valueInputLabel(rateWrap, "Sampling detail (samples/sec)", envelopeRate, 2, 60, 1, (v) => {
    envelopeRate = Math.round(v);
    if (audioBuffer) computeEnvelope();
  });

  // Live sound levels: folded away by default, shown when "Sound levels" is clicked.
  const meterDetails = createElement("details").parent(panelEl);
  meterDetails.addClass("sound-meter");
  createElement("summary", "Info").parent(meterDetails);
  soundMeterEl = createDiv("").parent(meterDetails);
  soundMeterEl.addClass("status");

  // Background image:
  toggleSection("Background image", panelEl, bgImageShow, (v) => (bgImageShow = v));
  const imgFileWrap = createDiv("").parent(panelEl);
  imgFileWrap.addClass("field");
  const imgInput = createFileInput((file) => {
    if (file && file.type === "image" && file.data) loadBgImage(file.data, file.name);
  }).parent(imgFileWrap);
  imgInput.attribute("accept", "image/*");
  bgImageUIEl = createDiv("").parent(panelEl);
  buildBgImageControls();

  // Text boxes (Tabs):
  section("Text boxes");
  tabBarEl = createDiv("").parent(panelEl);
  tabBarEl.id("tab-bar");
  boxSettingsEl = createDiv("").parent(panelEl);
  boxSettingsEl.id("box-settings");
  buildTabBar();
  renderBoxSettingsUI();

  // Layout guides: Margins, Grid and Custom guide lines as sub-sections of one section
  section("Layout guides");
  buildGuidesControls();

  // Playback:
  section("Playback");
  let row = fieldRow(panelEl);
  const playWrap = createDiv("").parent(row);
  playWrap.addClass("field");
  playButton = createButton("Play").parent(playWrap).addClass("full-btn");
  playButton.mousePressed(togglePlay);
  const restartWrap = createDiv("").parent(row);
  restartWrap.addClass("field");
  createButton("Restart")
    .addClass("full-btn")
    .parent(restartWrap)
    .mousePressed(() => {
      currentT = 0;
      if (audioLoaded) audioEl.elt.currentTime = 0;
      playStartMillis = millis();
      timeSlider.value(0);
      if (scrubLabel) scrubLabel.sync(0);
    });

  const scrubWrap = createDiv("").parent(panelEl);
  scrubWrap.addClass("field");
  const seek = (t) => {
    playing = false;
    playButton.html("Play");
    if (audioLoaded) audioEl.elt.pause();
    currentT = t;
    if (audioLoaded) audioEl.elt.currentTime = currentT;
  };
  scrubLabel = valueInputLabel(scrubWrap, "Timeline (s)", 0, 0, 1e6, 0.01, (v) => {
    const t = Math.min(v, audioLoaded ? audioDuration : FALLBACK_DURATION);
    seek(t);
    timeSlider.value(t);
    scrubLabel.sync(t);
  });
  scrubWrap.elt.querySelector("input.val-input").classList.add("val-wide"); // room for "999.99"
  timeSlider = createSlider(0, FALLBACK_DURATION, 0, 0.01).parent(scrubWrap);
  timeSlider.input(() => {
    seek(timeSlider.value());
    scrubLabel.sync(currentT);
  });

  // Export:
  section("Export");
  // Part of the timeline the video exports cover (one slider with a "from" and a "to" handle):
  exportRangeEl = createDiv("").parent(panelEl);
  buildExportRangeControls();
  // Frame rate of the video exports: a value box only
  const fpsWrap = createDiv("").parent(panelEl);
  fpsWrap.addClass("field");
  valueInputLabel(fpsWrap, "Frame rate (fps)", fps, 12, 60, 1, (v) => (fps = Math.round(v)));
  // Still image: PNG / SVG side by side
  const imageField = createDiv("").parent(panelEl);
  imageField.addClass("field");
  fieldLabel(imageField, "Image");
  row = fieldRow(imageField);
  row.addClass("row-tight");
  const pngWrap = createDiv("").parent(row);
  pngWrap.addClass("field");
  createButton("PNG").parent(pngWrap).addClass("full-btn").mousePressed(exportPNG);
  const svgWrap = createDiv("").parent(row);
  svgWrap.addClass("field");
  createButton("SVG").parent(svgWrap).addClass("full-btn").mousePressed(exportSVG);
  // Animation over the export span
  const videoField = createDiv("").parent(panelEl);
  videoField.addClass("field");
  fieldLabel(videoField, "Video");
  createButton("PNG sequence").parent(videoField).addClass("full-btn").mousePressed(exportPNGSequence);
  createButton("MP4 (with audio)").parent(videoField).addClass("full-btn").mousePressed(exportMP4);

  groupSections(panelEl.elt);

  // Signature + tool credits, below the last section card:
  const credits = createDiv("").parent(panelEl);
  credits.addClass("credits");
  credits.html(
    `<div>DISKO x Matija Resman, 2026</div>`
  );
}

// Background image:

function loadBgImage(dataUrl, name) {
  const img = new Image();
  img.onload = () => {
    bgImage = { img, dataUrl, name, opacity: 100, scale: 1, x: 0, y: 0 };
    buildBgImageControls();
  };
  img.onerror = () => statusEl.html(`Could not load the image ${name}.`);
  img.src = dataUrl;
}

function buildBgImageControls() {
  bgImageUIEl.html("");
  if (!bgImage.img) {
    createDiv("No image loaded.").addClass("status").parent(bgImageUIEl);
    return;
  }
  const row = fieldRow(bgImageUIEl);
  const nameWrap = createDiv("").parent(row);
  nameWrap.addClass("field");
  createDiv(`${bgImage.name} (${bgImage.img.naturalWidth} × ${bgImage.img.naturalHeight})`).addClass("status").parent(nameWrap);
  const removeWrap = createDiv("").parent(row);
  removeWrap.addClass("field");
  createButton("Remove image")
    .addClass("full-btn")
    .parent(removeWrap)
    .mousePressed(() => {
      bgImage = { img: null, dataUrl: null, name: "", opacity: 100, scale: 1, x: 0, y: 0 };
      buildBgImageControls();
    });

  const lookRow = fieldRow(bgImageUIEl);
  sliderField(lookRow, "Opacity (%)", 0, 100, bgImage.opacity, 1, (v) => (bgImage.opacity = v));
  sliderField(lookRow, "Scale (x)", 1, 5, bgImage.scale, 0.01, (v) => (bgImage.scale = v));
  const posRow = fieldRow(bgImageUIEl);
  sliderField(posRow, "Position X (%)", -100, 100, bgImage.x, 1, (v) => (bgImage.x = v));
  sliderField(posRow, "Position Y (%)", -100, 100, bgImage.y, 1, (v) => (bgImage.y = v));
}

// Where the image goes on the canvas (in canvas pixels), keeping its aspect ratio:
function bgImageRect() {
  const iw = bgImage.img.naturalWidth;
  const ih = bgImage.img.naturalHeight;
  const s = Math.max(canvasW / iw, canvasH / ih) * bgImage.scale;
  const w = iw * s;
  const h = ih * s;
  return {
    x: (canvasW - w) / 2 + (bgImage.x / 100) * ((w - canvasW) / 2),
    y: (canvasH - h) / 2 + (bgImage.y / 100) * ((h - canvasH) / 2),
    w,
    h,
  };
}

function drawBgImage(ctx) {
  if (!bgImageShow || !bgImage.img || bgImage.opacity <= 0) return;
  const r = bgImageRect();
  ctx.save();
  ctx.globalAlpha = bgImage.opacity / 100;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bgImage.img, r.x, r.y, r.w, r.h);
  ctx.restore();
}

// Canvas size:

// Shows the current size in the dropdown (a preset, or "Custom" with the width / height boxes):
function syncSizeUI(forceCustom = false) {
  const key = `${canvasW}x${canvasH}`;
  const isPreset = CANVAS_SIZES.some(([w, h]) => `${w}x${h}` === key);
  const custom = forceCustom || !isPreset;
  sizeSelectEl.selected(custom ? "custom" : key);
  customSizeEl.elt.style.display = custom ? "" : "none";
  customWidthEl.value = canvasW;
  customHeightEl.value = canvasH;
}

// Text boxes keep their X/Y (measured from the top-left corner). Returns false if the size can't change right now.
function setCanvasSize(w, h) {
  if (w === canvasW && h === canvasH) return true;
  if (exportingFrames) {
    statusEl.html("Can't change the resolution during a PNG export.");
    return false;
  }
  if (playing) togglePlay();

  canvasW = w;
  canvasH = h;
  resizeCanvas(w, h);
  p5Canvas.elt.style.width = "";
  p5Canvas.elt.style.height = "";
  overlapMaskCanvas = null; // recreated at the new size

  // Keep margins and guide lines inside the new canvas:
  margins.top = Math.min(margins.top, h / 2);
  margins.bottom = Math.min(margins.bottom, h / 2);
  margins.left = Math.min(margins.left, w / 2);
  margins.right = Math.min(margins.right, w / 2);
  for (const g of guides) g.position = Math.min(g.position, g.orientation === "horizontal" ? h : w);

  buildGuidesControls();
  renderBoxSettingsUI();
  return true;
}

// Margins & guides (UI):

// Section heading with a Show tick on the right. Unticked, the section's controls are hidden
// (CSS: a .panel-section whose heading has .section-off shows only the heading).
// Heading with an on/off tick on the right. collapse: true folds the section away when
// unticked; with collapse: false the controls stay visible (the caller greys them out).
function toggleSection(title, parent, checked, onChange, { collapse = true, tooltip } = {}) {
  const h = createElement("h3").parent(parent);
  h.addClass("section-toggle");
  createSpan(title).parent(h);
  const cb = createElement("input").parent(h);
  cb.attribute("type", "checkbox");
  cb.attribute("title", tooltip || `Show ${title.toLowerCase()}`);
  cb.elt.checked = checked;
  if (collapse) h.elt.classList.toggle("section-off", !checked);
  cb.elt.addEventListener("change", () => {
    if (collapse) h.elt.classList.toggle("section-off", !cb.elt.checked);
    onChange(cb.elt.checked);
  });
  return h;
}

function showCheckbox(parent, checked, onChange) {
  const cb = createCheckbox("Show", checked).parent(parent);
  cb.style("color", "#ccc");
  cb.style("font-size", "12px");
  cb.style("margin-bottom", "10px");
  cb.changed(() => onChange(cb.checked()));
  return cb;
}

function buildGuidesControls() {
  if (!guidesControlsEl) {
    guidesControlsEl = createDiv("").parent(panelEl);
    guidesControlsEl.id("guides-controls");
  }
  guidesControlsEl.html("");
  const panel = guidesControlsEl;

  toggleSection("Margins", panel, margins.show, (v) => (margins.show = v));
  let row = fieldRow(panel);
  sliderField(row, "Top", 0, canvasH / 2, margins.top, 1, (v) => (margins.top = v));
  sliderField(row, "Bottom", 0, canvasH / 2, margins.bottom, 1, (v) => (margins.bottom = v));
  row = fieldRow(panel);
  sliderField(row, "Left", 0, canvasW / 2, margins.left, 1, (v) => (margins.left = v));
  sliderField(row, "Right", 0, canvasW / 2, margins.right, 1, (v) => (margins.right = v));
  colorField(panel, "Color", margins.color, (v) => (margins.color = v));

  toggleSection("Grid", panel, grid.show, (v) => (grid.show = v));
  const gridRow = fieldRow(panel);
  sliderField(gridRow, "Rows", 1, 24, grid.rows, 1, (v) => (grid.rows = Math.round(v)));
  sliderField(gridRow, "Columns", 1, 24, grid.columns, 1, (v) => (grid.columns = Math.round(v)));
  colorField(panel, "Grid color", grid.color, (v) => (grid.color = v));

  toggleSection("Custom guide lines", panel, guidesShow, (v) => (guidesShow = v));
  guideTabBarEl = createDiv("").parent(panel);
  guideTabBarEl.id("guide-tab-bar");
  guideSettingsEl = createDiv("").parent(panel);
  guideSettingsEl.id("guide-settings");
  buildGuideTabBar();
  renderGuideSettingsUI();
  groupSections(panel.elt, "sub-section");
}

function addGuide() {
  guides.push({
    id: nextGuideId,
    label: `Guide ${nextGuideId}`,
    show: false,
    orientation: "horizontal",
    position: Math.round(canvasH / 2),
    color: GUIDE_COLOR,
  });
  nextGuideId++;
  activeGuideIndex = guides.length - 1;
  buildGuideTabBar();
  renderGuideSettingsUI();
}

function removeGuide(index) {
  guides.splice(index, 1);
  activeGuideIndex = Math.max(0, Math.min(activeGuideIndex, guides.length - 1));
  buildGuideTabBar();
  renderGuideSettingsUI();
}

function buildGuideTabBar() {
  guideTabBarEl.html("");
  guides.forEach((g, i) => {
    const btn = createButton(g.label).parent(guideTabBarEl);
    if (i === activeGuideIndex) btn.addClass("tab-active");
    btn.mousePressed(() => {
      activeGuideIndex = i;
      buildGuideTabBar();
      renderGuideSettingsUI();
    });
  });
  const addBtn = createButton("+ Add").parent(guideTabBarEl);
  addBtn.addClass("tab-add");
  addBtn.mousePressed(addGuide);
}

function renderGuideSettingsUI() {
  guideSettingsEl.html("");
  const g = guides[activeGuideIndex];
  guideSettingsEl.style("display", g ? "block" : "none");
  if (!g) return;

  const row = fieldRow(guideSettingsEl);
  const showWrap = createDiv("").parent(row);
  showWrap.addClass("field");
  showCheckbox(showWrap, g.show, (v) => (g.show = v));
  const removeWrap = createDiv("").parent(row);
  removeWrap.addClass("field");
  createButton("Remove")
    .addClass("full-btn")
    .parent(removeWrap)
    .mousePressed(() => removeGuide(activeGuideIndex));

  const orientWrap = createDiv("").parent(guideSettingsEl);
  orientWrap.addClass("field");
  fieldLabel(orientWrap, "Orientation");
  const orientSelect = createSelect().parent(orientWrap);
  orientSelect.option("Horizontal", "horizontal");
  orientSelect.option("Vertical", "vertical");
  orientSelect.selected(g.orientation);
  orientSelect.changed(() => {
    g.orientation = orientSelect.value();
    const max = g.orientation === "horizontal" ? canvasH : canvasW;
    g.position = Math.min(g.position, max);
    renderGuideSettingsUI();
  });

  const horizontal = g.orientation === "horizontal";
  sliderField(guideSettingsEl, horizontal ? "Position (y)" : "Position (x)", 0, horizontal ? canvasH : canvasW, g.position, 1, (v) => (g.position = v));
  colorField(guideSettingsEl, "Color", g.color, (v) => (g.color = v));
}

// Tabs:

function buildTabBar() {
  tabBarEl.html("");
  boxes.forEach((box, i) => {
    const btn = createButton(box.label).parent(tabBarEl);
    btn.addClass("tab-btn");
    if (i === activeBoxIndex) btn.addClass("tab-active");
    btn.mousePressed(() => {
      activeBoxIndex = i;
      buildTabBar();
      renderBoxSettingsUI();
    });
    box.tabButtonEl = btn;
  });

  const addBtn = createButton("+ Add").parent(tabBarEl);
  addBtn.addClass("tab-add");
  addBtn.mousePressed(addBox);
}

// Box forms:

function renderBoxSettingsUI() {
  boxSettingsEl.html("");
  const box = boxes[activeBoxIndex];
  if (!box) return;
  box.ui = {};

  let row = fieldRow(boxSettingsEl);
  const nameWrap = createDiv("").parent(row);
  nameWrap.addClass("field");
  fieldLabel(nameWrap, "Tab name");
  const nameInput = createInput(box.label, "text").parent(nameWrap);
  nameInput.input(() => {
    box.label = nameInput.value() || box.label;
    if (box.tabButtonEl) box.tabButtonEl.html(box.label);
  });

  const actionsWrap = createDiv("").parent(row);
  actionsWrap.addClass("field");
  fieldLabel(actionsWrap, " ");
  createButton("Duplicate")
    .parent(actionsWrap)
    .mousePressed(() => duplicateBox(activeBoxIndex));
  createButton("Remove")
    .parent(actionsWrap)
    .mousePressed(() => removeBox(activeBoxIndex));

  buildTextSectionForBox(box, boxSettingsEl);
  buildLayoutSectionForBox(box, boxSettingsEl);
  buildAnimationSectionForBox(box, boxSettingsEl);
  buildSoundCirclesSectionForBox(box, boxSettingsEl);
  buildRenderSectionForBox(box, boxSettingsEl);

  // Text, Layout, Variable font settings, ... each as a card of its own inside the Text boxes card:
  groupSections(boxSettingsEl.elt, "sub-section");
}

function buildTextSectionForBox(box, parent) {
  section("Text", parent);
  const textWrap = createDiv("").parent(parent);
  textWrap.addClass("field");
  const ta = createElement("textarea", box.uiText).parent(textWrap);
  ta.attribute("rows", 4);
  ta.input(() => (box.uiText = ta.value()));
}

function buildLayoutSectionForBox(box, parent) {
  section("Layout", parent);
  let row = fieldRow(parent);
  sliderField(row, "Font size", 20, 1000, box.fontSize, 1, (v) => (box.fontSize = v));
  sliderField(row, "Leading", 40, 1000, box.lineHeight, 1, (v) => (box.lineHeight = v));
  row = fieldRow(parent);
  sliderField(row, "X", -1440, canvasW, box.offsetX, 1, (v) => (box.offsetX = v));
  sliderField(row, "Y", -1080, canvasH, box.offsetY, 1, (v) => (box.offsetY = v));
  sliderField(parent, "Kerning", -500, 1000, box.kerning, 1, (v) => (box.kerning = v));

  // Horizontal align: moves X to the left margin, the canvas centre or the right margin, and makes X
  // the text's left edge, middle or right edge. Dragging X afterwards keeps that alignment.
  alignButtonsField(parent, "Horizontal align", box.align || "left", [
    ["Left", "left", () => margins.left],
    ["Center", "center", () => canvasW / 2],
    ["Right", "right", () => canvasW - margins.right],
  ], (align, x) => {
    box.align = align;
    box.offsetX = Math.round(x);
  });

  // Vertical align: moves Y to the top margin, the canvas centre or the bottom margin, and makes Y
  // the top edge (ascender of the first line), middle or bottom edge (descender of the last line).
  alignButtonsField(parent, "Vertical align", box.valign || "top", [
    ["Top", "top", () => margins.top],
    ["Center", "middle", () => canvasH / 2],
    ["Bottom", "bottom", () => canvasH - margins.bottom],
  ], (valign, y) => {
    box.valign = valign;
    box.offsetY = Math.round(y);
  });
}

// A labelled row of equal buttons; the current choice is highlighted.
function alignButtonsField(parent, title, current, options, onPick) {
  const wrap = createDiv("").parent(parent);
  wrap.addClass("field");
  fieldLabel(wrap, title);
  const btnRow = createDiv("").parent(wrap);
  btnRow.addClass("align-buttons");
  for (const [label, value, pos] of options) {
    const btn = createButton(label).parent(btnRow);
    if (current === value) btn.addClass("align-active");
    btn.mousePressed(() => {
      onPick(value, pos());
      renderBoxSettingsUI();
    });
  }
}

function buildAnimationSectionForBox(box, parent) {
  section("Variable Font Settings", parent);

  const note = createDiv("").addClass("axis-note").parent(parent);

  if (!fvarAxes.length) {
    note.html("This font has no variable axes (already a static instance) -- nothing to animate.");
    return;
  }

  fvarAxes.forEach((axis) => {
    if (axis.tag in FIXED_AXES) return;
    if (!(axis.tag in box.axisValues)) box.axisValues[axis.tag] = axis.default;
    if (!box.axisLoudValues) box.axisLoudValues = {};
    if (!(axis.tag in box.axisLoudValues)) box.axisLoudValues[axis.tag] = axis.max;
    const step = (axis.max - axis.min) / 200 || 0.1;

    const rowEl = createDiv("").addClass("axis-row").parent(parent);

    // Value when not reacting / quiet end of the range when reacting:
    const baseField = sliderField(rowEl, axis.tag, axis.min, axis.max, box.axisValues[axis.tag], step, (v) => (box.axisValues[axis.tag] = v));
    const baseNameEl = baseField.elt.parentElement.querySelector(".field-label span");

    // Loud end of the range (only shown when reacting):
    const loudField = sliderField(rowEl, `${axis.tag} loud`, axis.min, axis.max, box.axisLoudValues[axis.tag], step, (v) => (box.axisLoudValues[axis.tag] = v));

    const showReactUI = () => {
      const reactive = !!box.axisReactive[axis.tag];
      baseNameEl.textContent = reactive ? `${axis.tag} quiet` : axis.tag;
      loudField.elt.parentElement.style.display = reactive ? "" : "none";
    };

    const reactWrap = createDiv("").parent(rowEl);
    const reactLabel = createElement("label", "").addClass("axis-checkbox-label").parent(reactWrap);
    const reactCheckbox = createElement("input").parent(reactLabel);
    reactCheckbox.attribute("type", "checkbox");
    if (box.axisReactive[axis.tag]) reactCheckbox.attribute("checked", "checked");
    reactCheckbox.elt.addEventListener("change", () => {
      box.axisReactive[axis.tag] = reactCheckbox.elt.checked;
      showReactUI();
    });
    createSpan("React").parent(reactLabel);
    showReactUI();
  });

  const row = fieldRow(parent);
  sliderField(row, "Min react (%)", 0, 100, box.minReactThreshold, 1, (v) => (box.minReactThreshold = v));
  sliderField(row, "Max react (%)", 0, 100, box.maxReactThreshold, 1, (v) => (box.maxReactThreshold = v));
}

// Scatter -- animation:
function buildSoundCirclesSectionForBox(box, parent) {
  // Tick next to the name switches the animation on/off; unticked, the settings stay visible but greyed out.
  let fieldsWrap;
  toggleSection("Animation", parent, box.soundCirclesEnabled, (on) => {
    box.soundCirclesEnabled = on;
    fieldsWrap.style("opacity", on ? "1" : "0.4");
  }, { collapse: false, tooltip: "Enable animation" });

  fieldsWrap = createDiv("").parent(parent);
  fieldsWrap.style("opacity", box.soundCirclesEnabled ? "1" : "0.4");

  // What drives the scatter: overall loudness or a mix of frequency bands.
  const sourceWrap = createDiv("").parent(fieldsWrap);
  sourceWrap.addClass("field");
  fieldLabel(sourceWrap, "Reacts to");
  const sourceSelect = createSelect().parent(sourceWrap);
  sourceSelect.option("Overall loudness", "level");
  sourceSelect.option("Frequency bands", "bands");
  sourceSelect.selected(box.scatterSource);

  if (!box.bandReactivity) box.bandReactivity = { low: 100, lowMid: 100, highMid: 100, high: 100 };
  const bandsWrap = createDiv("").parent(fieldsWrap);
  for (let i = 0; i < FREQ_BANDS.length; i += 2) {
    const bandRow = fieldRow(bandsWrap);
    for (const b of FREQ_BANDS.slice(i, i + 2)) {
      sliderField(bandRow, `${b.name} (%)`, 0, 100, box.bandReactivity[b.key], 1, (v) => (box.bandReactivity[b.key] = v));
    }
  }
  const showSourceUI = () => (bandsWrap.elt.style.display = box.scatterSource === "bands" ? "" : "none");
  sourceSelect.changed(() => {
    box.scatterSource = sourceSelect.value();
    showSourceUI();
  });
  showSourceUI();

  let row = fieldRow(fieldsWrap);
  const wght = fvarAxes.find((a) => a.tag === "wght");
  if (wght) {
    const step = (wght.max - wght.min) / 200 || 0.1;
    sliderField(row, "wght loud", wght.min, wght.max, box.circleMax, step, (v) => (box.circleMax = v));
  }
  sliderField(row, "Points loud", 1, 10, box.pointsMax, 1, (v) => (box.pointsMax = Math.round(v)));

  row = fieldRow(fieldsWrap);
  sliderField(row, "Size variation loud", 0, 1, box.sizeVariationMax, 0.05, (v) => (box.sizeVariationMax = v));
  sliderField(row, "Contrast", 0, 5, box.contrast, 0.1, (v) => (box.contrast = v));

  row = fieldRow(fieldsWrap);
  sliderField(row, "Scatter quiet", 0, 10, box.scatterMin, 0.1, (v) => (box.scatterMin = v));
  sliderField(row, "Scatter loud", 0, 100, box.scatterMax, 1, (v) => (box.scatterMax = v));

  row = fieldRow(fieldsWrap);
  sliderField(row, "Static flicker", 0, 3, box.flicker, 0.05, (v) => (box.flicker = v));
  sliderField(row, "Reactivity speed", 0.01, 1, box.speed, 0.01, (v) => (box.speed = v));

  row = fieldRow(fieldsWrap);
  sliderField(row, "Min reactivity (%)", 0, 100, box.scatterMinReact, 1, (v) => (box.scatterMinReact = v));
  sliderField(row, "Max reactivity (%)", 0, 100, box.scatterMaxReact, 1, (v) => (box.scatterMaxReact = v));
}

function buildRenderSectionForBox(box, parent) {
  section("Base shape appearance", parent);
  const modeWrap = createDiv("").parent(parent);
  modeWrap.addClass("field");
  const modeSelect = createSelect().parent(modeWrap);
  modeSelect.option("Fill-only", "fill-nonzero");
  modeSelect.option("Outline-only", "stroke");
  modeSelect.option("Fill-only (Overlap)", "fill-evenodd");
  modeSelect.option("Fill + outline", "fill-outline");
  modeSelect.option("Rings", "rings");
  modeSelect.selected(box.renderMode);
  modeSelect.changed(() => {
    box.renderMode = modeSelect.value();
    updateRenderModeUI(box);
  });

  box.ui.strokeWidthField = sliderField(parent, "Stroke width", 0.5, 12, box.strokeThickness, 0.5, (v) => (box.strokeThickness = v));

  let row = fieldRow(parent);
  box.ui.ringCountField = sliderField(row, "Ring count", 1, 12, box.ringCount, 1, (v) => (box.ringCount = Math.round(v)));
  box.ui.ringIntervalField = sliderField(row, "Ring interval (px)", 1, 40, box.ringInterval, 1, (v) => (box.ringInterval = v));

  row = fieldRow(parent);
  box.ui.strokeColorField = colorField(row, "Stroke", box.strokeColor, (v) => (box.strokeColor = v));
  box.ui.fillColorField = colorField(row, "Fill", box.fillColor, (v) => (box.fillColor = v));

  box.ui.overlapColorField = colorField(parent, "Overlap color", box.overlapColor, (v) => (box.overlapColor = v));

  updateRenderModeUI(box);
}

// Font Load:

function loadFontFile(path) {
  currentFontPath = path;
  statusEl.html(`Loading ${path} ...`);
  return fetch(path)
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.arrayBuffer();
    })
    .then((buf) => onFontLoaded(buf, path))
    .catch((err) => {
      statusEl.html(
        `Could not load ${path} (${err.message}). If you opened this file ` +
          `directly (file://), serve the folder instead, e.g. ` +
          `"python3 -m http.server" then open this page over http.`
      );
    });
}

function onFontLoaded(buf, name) {
  return hbReady
    .then(() => {
      const fontBytes = buf.slice(0); // own copy of the file, so a layout can store it
      const blob = new HB.Blob(buf);
      const face = new HB.Face(blob, 0);
      hbFace = face;
      fvarAxes = Object.values(face.getAxisInfos());
      loadedFontName = name;
      loadedFontBuffer = fontBytes;
      statusEl.html(""); // loaded fine: clear "Loading ..." (errors still show here)
      for (const box of boxes) {
        box.hbFont = null;
        box.hbBuffer = null;
        box.hbFaceRef = null;
        applyDefaultAxesToBox(box);
      }
      renderBoxSettingsUI();
    })
    .catch((err) => {
      statusEl.html(`Failed to parse ${name}: ${err.message}`);
    });
}

// HarfBuzz helpers:

function ensureHbFontForBox(box) {
  if (!hbFace) return null;
  if (!box.hbFont || box.hbFaceRef !== hbFace) {
    box.hbFont = new HB.Font(hbFace);
    box.hbBuffer = new HB.Buffer();
    box.hbFaceRef = hbFace;
  }
  return box.hbFont;
}

function shapeText(box, font, text) {
  box.hbBuffer.clearContents();
  box.hbBuffer.addText(text);
  box.hbBuffer.guessSegmentProperties();
  HB.shape(font, box.hbBuffer);
  return box.hbBuffer.getGlyphInfosAndPositions();
}

// Sound reactivity:

function currentAxisValue(box, axis, env01) {
  if (axis.tag in FIXED_AXES) return Math.min(axis.max, Math.max(axis.min, FIXED_AXES[axis.tag]));
  const base = box.axisValues[axis.tag] !== undefined ? box.axisValues[axis.tag] : axis.default;
  if (!box.axisReactive[axis.tag]) return base;
  const loud = box.axisLoudValues && box.axisLoudValues[axis.tag] !== undefined ? box.axisLoudValues[axis.tag] : axis.max;
  const minT = box.minReactThreshold / 100;
  const maxT = box.maxReactThreshold / 100;
  const span = Math.max(1e-6, maxT - minT);
  const factor = Math.min(1, Math.max(0, (env01 - minT) / span));
  return base + (loud - base) * factor;
}

function setBoxVariations(box, font, env01, wghtOverride) {
  if (!fvarAxes.length) return;
  font.setVariations(
    fvarAxes.map((axis) => {
      const v = axis.tag === "wght" && wghtOverride !== undefined ? wghtOverride : currentAxisValue(box, axis, env01);
      return new HB.Variation(axis.tag, v);
    })
  );
}

// Positions of every glyph:
function layoutBoxGlyphs(box, font) {
  const lines = getWrappedLines(box, font);
  const trackingPx = (box.kerning / 1000) * box.fontSize;

  const placed = [];
  // The text block runs from the ascender of the first line to the descender of the last line.
  // Y is its top edge, middle or bottom edge (box.valign); the first baseline sits one ascender below the top.
  const ext = font.hExtents();
  const blockH = ext.ascender - ext.descender + Math.max(0, lines.length - 1) * box.lineHeight;
  let y = box.offsetY - blockH * VALIGN_SHIFT[box.valign || "top"] + ext.ascender;
  for (const line of lines) {
    if (line.length > 0) {
      const infos = shapeText(box, font, line);
      let x = box.offsetX - lineWidth(infos, trackingPx) * ALIGN_SHIFT[box.align || "left"];
      for (const g of infos) {
        placed.push({ codepoint: g.codepoint, originX: x + g.xOffset, originY: y - g.yOffset });
        x += g.xAdvance + trackingPx;
      }
    }
    y += box.lineHeight;
  }
  return placed;
}

function placedGlyphOps(font, placed) {
  const ops = [];
  for (const p of placed) {
    const cmds = font.glyphToJson(p.codepoint);
    for (const c of cmds) {
      const pts = [];
      for (let i = 0; i < c.values.length; i += 2) {
        pts.push([p.originX + c.values[i], p.originY - c.values[i + 1]]);
      }
      const op = { type: c.type, pts };
      if (c.type === "M") op.baseY = p.originY;
      ops.push(op);
    }
  }
  return ops;
}

function buildBoxContours(box, t) {
  const font = ensureHbFontForBox(box);
  if (!font) return [];
  const env01 = getEnvelopeAt(t);
  font.setScale(box.fontSize, box.fontSize);
  setBoxVariations(box, font, env01);

  const placed = layoutBoxGlyphs(box, font);
  const quiet = splitContours(placedGlyphOps(font, placed));
  if (!box.soundCirclesEnabled) return quiet;

  const extents = font.hExtents();
  let loud = null;
  if (fvarAxes.some((a) => a.tag === "wght")) {
    setBoxVariations(box, font, env01, box.circleMax);
    loud = splitContours(placedGlyphOps(font, placed));
  }
  return applySoundCircles(box, quiet, loud, extents);
}

const ALIGN_SHIFT = { left: 0, center: 0.5, right: 1 };
const VALIGN_SHIFT = { top: 0, middle: 0.5, bottom: 1 };

// Width of a shaped line, without the tracking after its last letter:
function lineWidth(infos, trackingPx) {
  let w = 0;
  for (const g of infos) w += g.xAdvance + trackingPx;
  return infos.length ? w - trackingPx : 0;
}

function measureTextWidth(box, font, text) {
  if (!text) return 0;
  const infos = shapeText(box, font, text);
  const trackingPx = (box.kerning / 1000) * box.fontSize;
  let w = 0;
  for (const g of infos) w += g.xAdvance + trackingPx;
  return w;
}

function wrapParagraph(box, font, paragraph, maxWidth) {
  if (paragraph.length === 0) return [""];
  const words = paragraph.split(" ");
  const lines = [];
  // cur === null means "no word on this line yet", so spaces at the start of a row
  // (empty words from split) are kept instead of being swallowed.
  let cur = null;
  for (const word of words) {
    const test = cur === null ? word : cur + " " + word;
    const w = measureTextWidth(box, font, test);
    if (w > maxWidth && cur !== null && cur.trim()) {
      lines.push(cur);
      cur = word;
    } else {
      cur = test;
    }
  }
  lines.push(cur);
  return lines;
}

// Lines wrap where they'd run off the canvas: right of X for left-aligned text, left of X for
// right-aligned text, and on whichever side is closer for centred text.
function getWrappedLines(box, font) {
  const room =
    box.align === "right" ? box.offsetX :
    box.align === "center" ? 2 * Math.min(box.offsetX, canvasW - box.offsetX) :
    canvasW - box.offsetX;
  const maxWidth = Math.max(20, room - WRAP_RIGHT_PADDING);
  const paragraphs = box.uiText.split("\n");
  let result = [];
  for (const p of paragraphs) {
    result = result.concat(wrapParagraph(box, font, p, maxWidth));
  }
  return result;
}

// Audio loading + envelope extraction:

function ensureAudioCtx() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  return audioCtx;
}

function loadAudioFile(file) {
  audioStatusEl.html(`Loading ${file.name} ...`);
  audioLoaded = false;

  fetch(file.data)
    .then((r) => r.arrayBuffer())
    .then((buf) => {
      const blob = new Blob([buf], { type: file.type || "audio/mpeg" });
      const url = URL.createObjectURL(blob);
      audioEl.elt.src = url;
      audioEl.elt.load();

      const metadataReady = new Promise((resolve) => {
        audioEl.elt.onloadedmetadata = () => resolve();
      });

      const ctx = ensureAudioCtx();
      const decodePromise = ctx.decodeAudioData(buf.slice(0));

      return Promise.all([metadataReady, decodePromise]);
    })
    .then(([, decoded]) => {
      audioBuffer = decoded;
      resetSoundLevels();
      audioDuration = audioEl.elt.duration;
      computeEnvelope();
      audioLoaded = true;
      updateTimelineRange();
      audioStatusEl.html(`Loaded ${file.name} -- ${audioDuration.toFixed(2)}s`);
    })
    .catch((err) => {
      audioStatusEl.html(`Failed to load audio: ${err.message}`);
    });
}

function computeEnvelope() {
  if (!audioBuffer) {
    envelope = null;
    return;
  }
  const rate = envelopeRate;
  const sr = audioBuffer.sampleRate;
  const numChannels = audioBuffer.numberOfChannels;
  const chData = [];
  for (let c = 0; c < numChannels; c++) chData.push(audioBuffer.getChannelData(c));

  const totalSamples = chData[0].length;
  const windowSec = 1 / rate;
  const numWindows = Math.max(2, Math.ceil(audioBuffer.duration * rate) + 1);
  const env = new Float32Array(numWindows);
  let peak = 1e-6;

  for (let i = 0; i < numWindows; i++) {
    const startSample = Math.floor(i * windowSec * sr);
    const endSample = Math.min(totalSamples, Math.floor((i + 1) * windowSec * sr));
    let sumSq = 0;
    let count = 0;
    for (let s = startSample; s < endSample; s++) {
      let v = 0;
      for (let c = 0; c < numChannels; c++) v += chData[c][s];
      v /= numChannels;
      sumSq += v * v;
      count++;
    }
    const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
    env[i] = rms;
    if (rms > peak) peak = rms;
  }
  for (let i = 0; i < env.length; i++) env[i] = Math.min(1, env[i] / peak);
  envelope = env;
}

function getEnvelopeAt(t) {
  if (!envelope || envelope.length === 0) return 0;
  const pos = Math.max(0, Math.min(envelope.length - 1, t * envelopeRate));
  const i0 = Math.floor(pos);
  const i1 = Math.min(envelope.length - 1, i0 + 1);
  const frac = pos - i0;
  return envelope[i0] * (1 - frac) + envelope[i1] * frac;
}

// Frequency analysis:
function ensureAudioGraph() {
  const ctx = ensureAudioCtx();
  if (!audioSourceNode) {
    audioSourceNode = ctx.createMediaElementSource(audioEl.elt);
    audioSourceNode.connect(ctx.destination);
  }
  if (!analyser) {
    analyser = ctx.createAnalyser();
    analyser.fftSize = FFT_SIZE; // 1024 bands
    analyser.smoothingTimeConstant = 0.8;
    audioSourceNode.connect(analyser);
  }
}

function updateSound() {
  if (playing && audioLoaded && analyser) {
    analyser.getByteFrequencyData(spectrum);
    stepSound();
  } else if (!audioLoaded) {
    for (const box of boxes) box.chaos = 0;
  }

  if (soundMeterEl && soundMeterEl.elt.parentElement.open) {
    const box = boxes[activeBoxIndex];
    soundMeterEl.html(
      `Sound level: ${loudness.toFixed(2)} (quietest ${Math.min(quietLevel, loudLevel).toFixed(2)}, ` +
        `loudest ${loudLevel.toFixed(2)}) -- chaos (${box ? box.label : ""}): ${box ? box.chaos.toFixed(2) : "0.00"}<br>` +
        FREQ_BANDS.map((b, i) => `${b.name}: ${bandLevels[i].toFixed(2)}`).join(" · ")
    );
  }
}

// One step of the sound smoothing, from whatever is currently in `spectrum`:
function stepSound() {
  let sum = 0;
  for (let i = 0; i < BAND_RANGE; i++) sum += spectrum[i];
  loudness = sum / BAND_RANGE / 255;

  if (loudness < quietLevel) quietLevel = loudness;
  else quietLevel += (loudness - quietLevel) * ADAPT_SPEED;
  if (loudness > loudLevel) loudLevel = loudness;
  else loudLevel += (loudness - loudLevel) * ADAPT_SPEED;

  const range = Math.max(loudLevel - quietLevel, 0.05);
  const overallLevel = Math.min(1, Math.max(0, (loudness - quietLevel) / range));

  updateBandLevels();

  for (const box of boxes) {
    const level = box.scatterSource === "bands" ? bandDrive(box) : overallLevel;
    // Same Min/Max reactivity window as the variable axes, applied before contrast:
    const minT = box.scatterMinReact / 100;
    const maxT = box.scatterMaxReact / 100;
    const windowed = Math.min(1, Math.max(0, (level - minT) / Math.max(1e-6, maxT - minT)));
    const target = Math.pow(windowed, box.contrast);

    box.chaos += (target - box.chaos) * (target > box.chaos ? 0.4 : 0.1) * box.speed;

    const bands = getBoxBands(box);
    for (let i = 0; i < BAND_RANGE; i++) bands[i] += (spectrum[i] / 255 - bands[i]) * box.speed;
    box.bandLoudness += (loudness - box.bandLoudness) * box.speed;

    box.flickerPhase += box.speed;
  }
}

// Average of the spectrum bins inside each band, then adapted to that band's recent quietest/loudest:
function updateBandLevels() {
  const sampleRate = audioBuffer ? audioBuffer.sampleRate : 44100;
  const hzPerBin = sampleRate / FFT_SIZE;
  FREQ_BANDS.forEach((b, k) => {
    const first = Math.max(0, Math.floor(b.from / hzPerBin));
    const last = Math.min(spectrum.length - 1, Math.ceil(b.to / hzPerBin) - 1);
    let sum = 0;
    for (let i = first; i <= last; i++) sum += spectrum[i];
    const raw = last >= first ? sum / (last - first + 1) / 255 : 0;

    if (raw < bandQuiet[k]) bandQuiet[k] = raw;
    else bandQuiet[k] += (raw - bandQuiet[k]) * ADAPT_SPEED;
    if (raw > bandLoud[k]) bandLoud[k] = raw;
    else bandLoud[k] += (raw - bandLoud[k]) * ADAPT_SPEED;

    const range = Math.max(bandLoud[k] - bandQuiet[k], 0.05);
    bandLevels[k] = Math.min(1, Math.max(0, (raw - bandQuiet[k]) / range));
  });
}

// Strongest band, each scaled by its reactivity: a band at 100% can drive the scatter fully,
// at 50% it can drive it halfway, at 0% it's ignored.
function bandDrive(box) {
  let drive = 0;
  FREQ_BANDS.forEach((b, k) => {
    const weight = (box.bandReactivity[b.key] ?? 100) / 100;
    drive = Math.max(drive, bandLevels[k] * weight);
  });
  return drive;
}

function getBoxBands(box) {
  if (!(box.bands instanceof Float32Array)) box.bands = new Float32Array(BAND_RANGE);
  return box.bands;
}

function flickerTarget(boxId, pointIndex, step) {
  const r = seededRandom((boxId * 73856093) ^ (pointIndex * 19349663) ^ (step * 83492791));
  const angle = r() * Math.PI * 2;
  const dist = r();
  return [Math.cos(angle) * dist, Math.sin(angle) * dist];
}

function seededRandom(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function applySoundCircles(box, quiet, loud, extents) {
  const rand = seededRandom(box.id);
  const bands = getBoxBands(box);
  
  const fStep = Math.floor(box.flickerPhase);
  let fT = box.flickerPhase - fStep;
  fT = fT * fT * (3 - 2 * fT);
  const upem = hbFace ? hbFace.upem : 1000;
  const gridStep = (GRID_UNITS * box.fontSize) / upem;
  const asc = extents.ascender;
  const desc = extents.descender;
  const matching = loud && loud.length === quiet.length;
  const out = [];

  for (let i = 0; i < quiet.length; i++) {
    const q = quiet[i];
    const [qx, qy] = contourCentroid(q);

    const bandOffset = rand() * 0.3 - 0.15;

    const baseY = q.baseY !== undefined ? q.baseY : qy;
    const h = asc - desc !== 0 ? (baseY - qy - desc) / (asc - desc) : 0.5;

    const band = Math.floor(Math.min(1, Math.max(0, h + bandOffset)) * (BAND_RANGE - 1));

    const difference = bands[band] - box.bandLoudness;
    const c = Math.min(1, Math.max(0, box.chaos * (1 + difference * 3)));

    const flicker = box.flicker * gridStep * bands[band];

    const base = matching ? lerpContour(q, loud[i], c) : q;
    const [cx, cy] = contourCentroid(base);

    const points = 1 + (box.pointsMax - 1) * c;
    const sizeVariation = c * box.sizeVariationMax;
    const scatter = (box.scatterMin + (box.scatterMax - box.scatterMin) * c) * gridStep;

    for (let k = 0; k < box.pointsMax; k++) {
      const angle = rand() * Math.PI * 2;

      const distance = Math.pow(rand(), 3);
      const sizeChange = (rand() * 2 - 1) * sizeVariation;

      if (k >= points) continue;

      const dx = Math.cos(angle) * distance * scatter;
      const dy = Math.sin(angle) * distance * scatter;

      // Flicker:
      let fx = 0;
      let fy = 0;
      if (flicker > 0) {
        const pointIndex = i * 16 + k;
        const a = flickerTarget(box.id, pointIndex, fStep);
        const b = flickerTarget(box.id, pointIndex, fStep + 1);
        fx = (a[0] + (b[0] - a[0]) * fT) * flicker;
        fy = (a[1] + (b[1] - a[1]) * fT) * flicker;
      }
      out.push(transformContourCopy(base, cx, cy, 1 + sizeChange, dx + fx, dy + fy));
    }
  }
  return out;
}

function lerpContour(a, b, f) {
  if (f <= 0) return a;
  const lp = (p, q) => [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
  return {
    baseY: a.baseY,
    anchors: a.anchors.map((p, i) => (b.anchors[i] ? lp(p, b.anchors[i]) : p)),
    ops: a.ops.map((op, i) => {
      const o = b.ops[i];
      if (!o || o.type !== op.type) return op;
      return { type: op.type, pts: op.pts.map((p, j) => lp(p, o.pts[j])) };
    }),
  };
}

// Playback:

function updateTimelineRange() {
  const dur = audioLoaded ? audioDuration : FALLBACK_DURATION;
  timeSlider.elt.max = dur;
  exportStart = 0;
  exportEnd = Math.min(MP4_MAX_SECONDS, dur);
  buildExportRangeControls();
}

// Part of the timeline the video exports cover (rebuilt when the track length changes):
// one track with two handles, and typeable "from" / "to" boxes in the label row.
function buildExportRangeControls() {
  const dur = audioLoaded ? audioDuration : FALLBACK_DURATION;
  exportRangeEl.html("");
  const round = (v) => Math.round(v * 100) / 100;

  const wrap = createDiv("").parent(exportRangeEl);
  wrap.addClass("field");
  const labelRow = createDiv("").parent(wrap);
  labelRow.addClass("field-label");
  createSpan("Export range (s)").parent(labelRow);
  const boxes = createDiv("").parent(labelRow);
  boxes.addClass("range-boxes");
  const numBox = () => {
    const el = createElement("input").parent(boxes);
    el.addClass("val-input");
    el.addClass("val-wide");
    el.attribute("type", "number");
    el.attribute("min", 0);
    el.attribute("max", dur);
    el.attribute("step", 0.01);
    el.elt.addEventListener("keydown", (e) => {
      if (e.key === "Enter") el.elt.blur();
    });
    return el.elt;
  };
  const fromBox = numBox();
  createSpan("–").parent(boxes);
  const toBox = numBox();

  const track = createDiv("").parent(wrap);
  track.addClass("dual-range");
  const fill = createDiv("").parent(track);
  fill.addClass("dual-range-fill");
  const handle = (v) => {
    const r = createSlider(0, dur, v, 0.01).parent(track);
    return r.elt;
  };
  const fromIn = handle(exportStart);
  const toIn = handle(exportEnd);

  const sync = () => {
    fromIn.value = exportStart;
    toIn.value = exportEnd;
    if (document.activeElement !== fromBox) fromBox.value = exportStart.toFixed(2);
    if (document.activeElement !== toBox) toBox.value = exportEnd.toFixed(2);
    // Handle centres run from 6px to (width - 6px) (12px handles), so the fill uses the same span:
    const frac = (v) => (dur > 0 ? v / dur : 0);
    fill.elt.style.left = `calc(6px + (100% - 12px) * ${frac(exportStart)})`;
    fill.elt.style.width = `calc((100% - 12px) * ${frac(exportEnd - exportStart)})`;
    // When both handles sit at the end of the track, "from" must be on top so it can be dragged back.
    fromIn.style.zIndex = exportStart >= dur - 0.01 ? 3 : 1;
  };
  // Moving "from" drags "to" along, keeping the span (as far as the track allows):
  const setFrom = (v) => {
    v = round(Math.min(dur, Math.max(0, v)));
    const span = exportEnd - exportStart;
    exportStart = v;
    exportEnd = round(Math.min(dur, v + span));
    sync();
  };
  // "to" stays between "from" and "from" + MP4_MAX_SECONDS:
  const setTo = (v) => {
    exportEnd = round(Math.min(Math.max(v, exportStart), exportStart + MP4_MAX_SECONDS, dur));
    sync();
  };
  fromIn.addEventListener("input", () => setFrom(parseFloat(fromIn.value)));
  toIn.addEventListener("input", () => setTo(parseFloat(toIn.value)));
  fromBox.addEventListener("change", () => {
    const v = parseFloat(fromBox.value);
    if (isFinite(v)) setFrom(v);
    fromBox.value = exportStart.toFixed(2);
  });
  toBox.addEventListener("change", () => {
    const v = parseFloat(toBox.value);
    if (isFinite(v)) setTo(v);
    toBox.value = exportEnd.toFixed(2);
  });
  sync();
}

function togglePlay() {
  playing = !playing;
  if (playing) {
    if (audioLoaded) {
      const ctx = ensureAudioCtx();
      if (ctx.state === "suspended") ctx.resume();
      ensureAudioGraph();
      audioEl.elt.currentTime = currentT;
      audioEl.elt.play();
    } else {
      playStartMillis = millis() - currentT * 1000;
    }
    playButton.html("Pause");
  } else {
    if (audioLoaded) audioEl.elt.pause();
    playButton.html("Play");
  }
}

function updatePlaybackClock() {
  if (!playing) return;

  if (audioLoaded) {
    currentT = audioEl.elt.currentTime;
    if (audioEl.elt.ended || currentT >= audioDuration - 0.01) {
      currentT = audioDuration;
      playing = false;
      playButton.html("Play");
    }
  } else {
    currentT = (millis() - playStartMillis) / 1000;
    if (currentT >= FALLBACK_DURATION) {
      currentT = FALLBACK_DURATION;
      playing = false;
      playButton.html("Play");
    }
  }

  timeSlider.value(currentT);
  if (scrubLabel) scrubLabel.sync(currentT);
}

// DRAW FUNCTION:

function draw() {
  updatePlaybackClock();
  updateSound();
  drawGuides();
  renderFrame();
}

function renderFrame() {
  if (transparentBg) clear();
  else background(bgColor);

  const ctx = drawingContext;
  drawBgImage(ctx);

  if (!hbFace) return;

  ctx.save();
  ctx.translate(canvasW / 2, canvasH / 2);
  ctx.scale(zoom, zoom);
  ctx.translate(-canvasW / 2, -canvasH / 2);

  for (const box of boxes) {
    renderBox(ctx, box, currentT);
  }

  ctx.restore();
}

// Margins & guides:

// Overlay
function syncGuidesCanvas() {
  const c = p5Canvas.elt;
  const w = c.clientWidth;
  const h = c.clientHeight;
  const dpr = window.devicePixelRatio || 1;
  guidesCanvas.style.left = c.offsetLeft + "px";
  guidesCanvas.style.top = c.offsetTop + "px";
  guidesCanvas.style.width = w + "px";
  guidesCanvas.style.height = h + "px";
  const pw = Math.round(w * dpr);
  const ph = Math.round(h * dpr);
  if (guidesCanvas.width !== pw || guidesCanvas.height !== ph) {
    guidesCanvas.width = pw;
    guidesCanvas.height = ph;
  }
  return { sx: pw / canvasW, sy: ph / canvasH, dpr };
}

function drawGuides() {
  if (!guidesCanvas) return;
  const { sx, sy, dpr } = syncGuidesCanvas();
  const ctx = guidesCtx;
  ctx.clearRect(0, 0, guidesCanvas.width, guidesCanvas.height);
  ctx.lineWidth = dpr; // 1 px on screen

  // Snapping to the pixel grid
  const snap = (v) => Math.round(v) + (Math.round(dpr) % 2 ? 0.5 : 0);
  const hLine = (y, color) => {
    const py = snap(y * sy);
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, py);
    ctx.lineTo(guidesCanvas.width, py);
    ctx.stroke();
  };
  const vLine = (x, color) => {
    const px = snap(x * sx);
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, guidesCanvas.height);
    ctx.stroke();
  };

  if (margins.show) {
    hLine(margins.top, margins.color);
    hLine(canvasH - margins.bottom, margins.color);
    vLine(margins.left, margins.color);
    vLine(canvasW - margins.right, margins.color);
  }
  if (grid.show) {
    const x0 = margins.left;
    const x1 = canvasW - margins.right;
    const y0 = margins.top;
    const y1 = canvasH - margins.bottom;
    for (let i = 1; i < grid.rows; i++) hLine(y0 + ((y1 - y0) * i) / grid.rows, grid.color);
    for (let i = 1; i < grid.columns; i++) vLine(x0 + ((x1 - x0) * i) / grid.columns, grid.color);
  }

  for (const g of guides) {
    if (!guidesShow || !g.show) continue;
    if (g.orientation === "horizontal") hLine(g.position, g.color);
    else vLine(g.position, g.color);
  }
}

function opsToCanvasPath(ctx, ops) {
  ctx.beginPath();
  for (const op of ops) {
    const p = op.pts;
    if (op.type === "M") ctx.moveTo(p[0][0], p[0][1]);
    else if (op.type === "L") ctx.lineTo(p[0][0], p[0][1]);
    else if (op.type === "Q") ctx.quadraticCurveTo(p[0][0], p[0][1], p[1][0], p[1][1]);
    else if (op.type === "C") ctx.bezierCurveTo(p[0][0], p[0][1], p[1][0], p[1][1], p[2][0], p[2][1]);
    else if (op.type === "Z") ctx.closePath();
  }
}

function ensureOverlapMaskCanvas() {
  if (!overlapMaskCanvas) {
    overlapMaskCanvas = document.createElement("canvas");
    overlapMaskCanvas.width = canvasW;
    overlapMaskCanvas.height = canvasH;
    overlapMaskCtx = overlapMaskCanvas.getContext("2d");
  }
}

function fillWithOverlapHighlight(ctx, box, ops) {

  ctx.fillStyle = box.fillColor;
  opsToCanvasPath(ctx, ops);
  ctx.fill("nonzero");

  ensureOverlapMaskCanvas();
  const mctx = overlapMaskCtx;
  mctx.clearRect(0, 0, canvasW, canvasH);

  mctx.globalCompositeOperation = "source-over";
  mctx.fillStyle = "#fff";
  opsToCanvasPath(mctx, ops);
  mctx.fill("nonzero");

  mctx.globalCompositeOperation = "destination-out";
  opsToCanvasPath(mctx, ops);
  mctx.fill("evenodd");

  mctx.globalCompositeOperation = "source-in";
  mctx.fillStyle = box.overlapColor;
  mctx.fillRect(0, 0, canvasW, canvasH);
  mctx.globalCompositeOperation = "source-over";

  ctx.drawImage(overlapMaskCanvas, 0, 0);
}

// Render modes:

function renderBox(ctx, box, t) {
  const contours = buildBoxContours(box, t);
  if (contours.length === 0) return;

  if (box.renderMode === "rings") {
    drawRingsMode(ctx, box, contours);
    return;
  }

  const finalOps = contours.flatMap((c) => c.ops);

  if (box.renderMode === "fill-evenodd") {
    fillWithOverlapHighlight(ctx, box, finalOps);
    return;
  }

  const doFill = box.renderMode === "fill-nonzero" || box.renderMode === "fill-outline";
  const doStroke = box.renderMode === "stroke" || box.renderMode === "fill-outline";

  if (doFill) {
    ctx.fillStyle = box.fillColor;
    opsToCanvasPath(ctx, finalOps);
    ctx.fill("nonzero");
  }

  if (doStroke) {
    ctx.lineWidth = box.strokeThickness;
    ctx.strokeStyle = box.strokeColor;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    opsToCanvasPath(ctx, finalOps);
    ctx.stroke();
  }
}

function splitContours(ops) {
  const contours = [];
  let cur = null;
  for (const op of ops) {
    if (op.type === "M") {
      if (cur) contours.push(cur);
      cur = { anchors: [], ops: [], baseY: op.baseY };
    }
    if (!cur) continue;
    cur.ops.push(op);
    if (op.pts.length) cur.anchors.push(op.pts[op.pts.length - 1]);
  }
  if (cur) contours.push(cur);
  return contours;
}

function contourCentroid(contour) {
  const n = contour.anchors.length || 1;
  let cx = 0,
    cy = 0;
  for (const [x, y] of contour.anchors) {
    cx += x;
    cy += y;
  }
  return [cx / n, cy / n];
}

function transformContourCopy(contour, cx, cy, scale, dx, dy) {
  const xf = ([x, y]) => [(x - cx) * scale + cx + dx, (y - cy) * scale + cy + dy];
  return {
    anchors: contour.anchors.map(xf),
    ops: contour.ops.map((op) => ({ type: op.type, pts: op.pts.map(xf) })),
  };
}

function pushRadial(x, y, cx, cy, offset) {
  if (offset === 0) return [x, y];
  const dx = x - cx;
  const dy = y - cy;
  const len = Math.sqrt(dx * dx + dy * dy) || 1;
  const scale = (len + offset) / len;
  return [cx + dx * scale, cy + dy * scale];
}

function drawRingsMode(ctx, box, contours) {

  ctx.lineWidth = box.strokeThickness;
  ctx.strokeStyle = box.strokeColor;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  for (const contour of contours) {
    const [cx, cy] = contourCentroid(contour);
    for (let k = 0; k < box.ringCount; k++) {
      const offset = k * box.ringInterval;
      ctx.beginPath();
      for (const op of contour.ops) {
        const p = op.pts.map(([x, y]) => pushRadial(x, y, cx, cy, offset));
        if (op.type === "M") ctx.moveTo(p[0][0], p[0][1]);
        else if (op.type === "L") ctx.lineTo(p[0][0], p[0][1]);
        else if (op.type === "Q") ctx.quadraticCurveTo(p[0][0], p[0][1], p[1][0], p[1][1]);
        else if (op.type === "C") ctx.bezierCurveTo(p[0][0], p[0][1], p[1][0], p[1][1], p[2][0], p[2][1]);
        else if (op.type === "Z") ctx.closePath();
      }
      ctx.stroke();
    }
  }
}

function ringsToSVGD(box, contours) {
  const parts = [];
  for (const contour of contours) {
    const [cx, cy] = contourCentroid(contour);
    for (let k = 0; k < box.ringCount; k++) {
      const offset = k * box.ringInterval;
      for (const op of contour.ops) {
        const p = op.pts.map(([x, y]) => pushRadial(x, y, cx, cy, offset));
        parts.push(opToSVGPart(op.type, p));
      }
    }
  }
  return parts.join(" ");
}

// Export:

function exportPNG() {
  saveCanvas(p5Canvas, "mbz34-sound-reactive", "png");
}

function opToSVGPart(type, pts) {
  if (type === "M") return `M${pts[0][0].toFixed(2)} ${pts[0][1].toFixed(2)}`;
  if (type === "L") return `L${pts[0][0].toFixed(2)} ${pts[0][1].toFixed(2)}`;
  if (type === "Q") return `Q${pts[0][0].toFixed(2)} ${pts[0][1].toFixed(2)} ${pts[1][0].toFixed(2)} ${pts[1][1].toFixed(2)}`;
  if (type === "C")
    return `C${pts[0][0].toFixed(2)} ${pts[0][1].toFixed(2)} ${pts[1][0].toFixed(2)} ${pts[1][1].toFixed(2)} ${pts[2][0].toFixed(2)} ${pts[2][1].toFixed(2)}`;
  if (type === "Z") return "Z";
  return "";
}

function opsToSVGD(ops) {
  return ops.map((op) => opToSVGPart(op.type, op.pts)).join(" ");
}

function svgBgImage() {
  if (!bgImageShow || !bgImage.img || bgImage.opacity <= 0) return "";
  const r = bgImageRect();
  return (
    `  <image href="${bgImage.dataUrl}" x="${r.x.toFixed(2)}" y="${r.y.toFixed(2)}" ` +
    `width="${r.w.toFixed(2)}" height="${r.h.toFixed(2)}" opacity="${bgImage.opacity / 100}" preserveAspectRatio="none"/>\n`
  );
}

function exportSVG() {
  if (!hbFace) return;

  const shapes = [];
  let maskCounter = 0;

  for (const box of boxes) {
    const contours = buildBoxContours(box, currentT);
    if (contours.length === 0) continue;
    const ops = contours.flatMap((c) => c.ops);

    if (box.renderMode === "rings") {
      const d = ringsToSVGD(box, contours);
      shapes.push(
        `<path d="${d}" fill="none" stroke="${box.strokeColor}" stroke-width="${box.strokeThickness}" stroke-linejoin="round" stroke-linecap="round"/>`
      );
    } else if (box.renderMode === "fill-evenodd") {
      const d = opsToSVGD(ops);
      const maskId = `overlapMask${maskCounter++}`;
      shapes.push(`<path d="${d}" fill="${box.fillColor}" fill-rule="nonzero"/>`);
      shapes.push(
        `<mask id="${maskId}"><path d="${d}" fill="#fff" fill-rule="nonzero"/><path d="${d}" fill="#000" fill-rule="evenodd"/></mask>` +
          `<rect x="0" y="0" width="${canvasW}" height="${canvasH}" fill="${box.overlapColor}" mask="url(#${maskId})"/>`
      );
    } else {
      const doFill = box.renderMode === "fill-nonzero" || box.renderMode === "fill-outline";
      const doStroke = box.renderMode === "stroke" || box.renderMode === "fill-outline";
      const d = opsToSVGD(ops);
      if (doFill) shapes.push(`<path d="${d}" fill="${box.fillColor}" fill-rule="nonzero" stroke="none"/>`);
      if (doStroke)
        shapes.push(
          `<path d="${d}" fill="none" stroke="${box.strokeColor}" stroke-width="${box.strokeThickness}" stroke-linejoin="round" stroke-linecap="round"/>`
        );
    }
  }

  const cx = canvasW / 2;
  const cy = canvasH / 2;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${canvasW}" height="${canvasH}">\n` +
    (transparentBg ? "" : `  <rect width="100%" height="100%" fill="${bgColor}"/>\n`) +
    svgBgImage() +
    `  <g transform="translate(${cx} ${cy}) scale(${zoom}) translate(${-cx} ${-cy})">\n` +
    `    ${shapes.join("\n    ")}\n` +
    `  </g>\n` +
    `</svg>\n`;

  const blob = new Blob([svg], { type: "image/svg+xml" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "mbz34-sound-reactive.svg";
  a.click();
  URL.revokeObjectURL(url);
}

// MP4 export:
// Renders frame by frame on the timeline clock, exactly like the PNG sequence export (same
// range, same FPS, same offline sound reaction), but encodes the frames as H.264 with the
// browser's video encoder (WebCodecs) and packs them into an .mp4 with the mp4-muxer library.
// The loaded audio, cut to the same range, is encoded as AAC and added; where the browser can't
// encode AAC the video is exported silent. The range may be at most MP4_MAX_SECONDS long.
// MP4 can't be transparent, so a transparent background is filled with the background color.
// Frames are scaled to the chosen resolution (also on Retina screens). Click the button again to cancel.

// Feeds the part of the loaded track from startS, lengthS long, to the audio encoder (timestamps from 0):
function encodeAudioSpan(audioEncoder, config, startS, lengthS) {
  const sr = audioBuffer.sampleRate;
  const channels = config.numberOfChannels;
  const first = Math.min(audioBuffer.length, Math.round(startS * sr));
  const last = Math.min(audioBuffer.length, first + Math.round(lengthS * sr));
  const block = 4096; // samples per AudioData
  const chData = [];
  for (let c = 0; c < channels; c++) chData.push(audioBuffer.getChannelData(c));

  for (let pos = first; pos < last; pos += block) {
    const n = Math.min(block, last - pos);
    const planar = new Float32Array(n * channels); // one channel after the other
    for (let c = 0; c < channels; c++) planar.set(chData[c].subarray(pos, pos + n), c * n);
    const data = new AudioData({
      format: "f32-planar",
      sampleRate: sr,
      numberOfFrames: n,
      numberOfChannels: channels,
      timestamp: Math.round(((pos - first) * 1000000) / sr),
      data: planar,
    });
    audioEncoder.encode(data);
    data.close();
  }
}

async function exportMP4() {
  if (exportingVideo) {
    cancelVideoExport = true;
    return;
  }
  if (exportingFrames) {
    statusEl.html("Wait for the PNG sequence export to finish (or cancel it) first.");
    return;
  }
  if (!hbFace) return;
  if (typeof VideoEncoder === "undefined" || typeof VideoFrame === "undefined" || typeof Mp4Muxer === "undefined") {
    statusEl.html("This browser can't export MP4. Please use a recent Chrome, Edge or Safari.");
    return;
  }

  const w = canvasW;
  const h = canvasH;
  const videoFps = fps;

  const durationS = audioLoaded ? audioDuration : FALLBACK_DURATION;
  // Either slider may be the earlier one:
  const startS = Math.min(exportStart, exportEnd, durationS);
  const endS = Math.min(Math.max(exportStart, exportEnd), durationS);
  const frameCount = Math.max(1, Math.round((endS - startS) * videoFps));
  if (frameCount > MP4_MAX_SECONDS * videoFps) {
    statusEl.html(
      `The selected span is ${(frameCount / videoFps).toFixed(2)} s long -- MP4 exports can be at most ${MP4_MAX_SECONDS} s ` +
        `(${MP4_MAX_SECONDS * videoFps} frames at ${videoFps} fps). Shorten "Export from" / "Export to" and try again.`
    );
    return;
  }

  // Find an H.264 setting the browser supports at this size and frame rate. Preferred: a high
  // bitrate (~30 Mbps at 1080 × 1440, 30 fps) with the encoder explicitly set to quality mode and
  // variable bitrate; if the browser rejects that, the same bitrate without those options; and
  // as a last resort the earlier, lower bitrate (~16 Mbps).
  const tiers = [
    { bitrate: Math.round(w * h * videoFps * 0.65), latencyMode: "quality", bitrateMode: "variable" },
    { bitrate: Math.round(w * h * videoFps * 0.65) },
    { bitrate: Math.round(w * h * videoFps * 0.35) },
  ];
  let config = null;
  search: for (const tier of tiers) {
    for (const codec of ["avc1.640034", "avc1.640033", "avc1.4d0034", "avc1.42003e"]) {
      const c = { codec, width: w, height: h, framerate: videoFps, ...tier };
      try {
        const support = await VideoEncoder.isConfigSupported(c);
        if (support.supported) {
          config = c;
          break search;
        }
      } catch (e) {}
    }
  }
  if (!config) {
    statusEl.html(`This browser can't encode H.264 video at ${w} × ${h}, ${videoFps} fps.`);
    return;
  }

  // AAC setting for the audio, if there is audio and the browser can encode it:
  let audioConfig = null;
  let audioNote = "";
  if (audioLoaded && audioBuffer) {
    if (typeof AudioEncoder === "undefined" || typeof AudioData === "undefined") {
      audioNote = "this browser can't encode audio";
    } else {
      const c = {
        codec: "mp4a.40.2", // AAC-LC
        sampleRate: audioBuffer.sampleRate,
        numberOfChannels: Math.min(2, audioBuffer.numberOfChannels),
        bitrate: 192000,
      };
      try {
        if ((await AudioEncoder.isConfigSupported(c)).supported) audioConfig = c;
      } catch (e) {}
      if (!audioConfig) audioNote = "this browser can't encode AAC audio";
    }
  }

  // exportingFrames also stops the resolution from being changed during the export.
  exportingVideo = true;
  exportingFrames = true;
  cancelVideoExport = false;
  const wasPlaying = playing;
  const savedT = currentT;
  playing = false;
  if (audioLoaded) audioEl.elt.pause();
  playButton.html("Play");
  noLoop();

  let encoder = null;
  let audioEncoder = null;
  let encodeError = null;

  try {
    let spectra = null;
    if (audioLoaded && audioBuffer) {
      statusEl.html("Analysing audio ...");
      spectra = await analyseSpectraOffline(SIM_RATE);
    }

    // Start the sound smoothing from rest, like a fresh playback:
    resetSoundLevels();
    for (const box of boxes) {
      box.chaos = 0;
      box.bandLoudness = 0;
      box.flickerPhase = 0;
      getBoxBands(box).fill(0);
    }

    const muxer = new Mp4Muxer.Muxer({
      target: new Mp4Muxer.ArrayBufferTarget(),
      video: { codec: "avc", width: w, height: h },
      audio: audioConfig
        ? { codec: "aac", numberOfChannels: audioConfig.numberOfChannels, sampleRate: audioConfig.sampleRate }
        : undefined,
      fastStart: "in-memory",
      firstTimestampBehavior: "offset",
    });
    encoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: (e) => {
        encodeError = e;
      },
    });
    encoder.configure(config);

    // Each frame is copied onto its own canvas in the exact video size, on the background color:
    const frameCanvas = document.createElement("canvas");
    frameCanvas.width = w;
    frameCanvas.height = h;
    const fc = frameCanvas.getContext("2d");
    fc.imageSmoothingEnabled = true;
    fc.imageSmoothingQuality = "high";

    let simStep = 0;

    for (let f = 0; f < frameCount; f++) {
      if (encodeError) throw encodeError;
      if (cancelVideoExport) {
        statusEl.html(`MP4 export cancelled after ${f} frames.`);
        return;
      }

      // The sound smoothing still runs from 0 s, so frames match a full playback:
      currentT = startS + f / videoFps;
      if (spectra) {
        while (simStep <= currentT * SIM_RATE && simStep < spectra.length) {
          spectrum.set(spectra[simStep]);
          stepSound();
          simStep++;
        }
      } else {
        for (const box of boxes) box.chaos = 0;
      }

      renderFrame();
      fc.fillStyle = bgColor;
      fc.fillRect(0, 0, w, h);
      fc.drawImage(p5Canvas.elt, 0, 0, w, h);

      const frame = new VideoFrame(frameCanvas, {
        timestamp: Math.round((f * 1000000) / videoFps),
        duration: Math.round(1000000 / videoFps),
      });
      encoder.encode(frame, { keyFrame: f % (videoFps * 2) === 0 });
      frame.close();

      // Show progress and let the encoder catch up:
      if (f % 5 === 0 || f === frameCount - 1 || encoder.encodeQueueSize > 4) {
        statusEl.html(`Exporting MP4 frame ${f + 1} / ${frameCount} (click the button again to cancel) ...`);
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }

    statusEl.html("Finishing MP4 ...");
    await encoder.flush();
    if (encodeError) throw encodeError;

    if (audioConfig) {
      statusEl.html("Encoding audio ...");
      audioEncoder = new AudioEncoder({
        output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
        error: (e) => {
          encodeError = e;
        },
      });
      audioEncoder.configure(audioConfig);
      encodeAudioSpan(audioEncoder, audioConfig, startS, frameCount / videoFps);
      await audioEncoder.flush();
      if (encodeError) throw encodeError;
    }

    muxer.finalize();

    const blob = new Blob([muxer.target.buffer], { type: "video/mp4" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "mbz34-sound-reactive.mp4";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    statusEl.html(
      `Exported MP4 (${w} × ${h}, ${frameCount} frames, ${startS.toFixed(2)}s to ${endS.toFixed(2)}s at ${videoFps} fps, ` +
        `${(config.bitrate / 1e6).toFixed(0)} Mbps${config.latencyMode ? ", quality mode" : ""}, ` +
        `${audioConfig ? "with audio" : audioNote ? `no audio -- ${audioNote}` : "no audio loaded"}).`
    );
  } catch (err) {
    console.error(err);
    statusEl.html(`MP4 export failed: ${err && err.message ? err.message : err}`);
  } finally {
    for (const enc of [encoder, audioEncoder]) {
      if (!enc) continue;
      try {
        enc.close();
      } catch (e) {}
    }
    exportingVideo = false;
    exportingFrames = false;
    currentT = savedT;
    if (audioLoaded) audioEl.elt.currentTime = savedT;
    timeSlider.value(currentT);
    if (wasPlaying) togglePlay();
    loop();
  }
}

// PNG sequence export:
// Renders frame by frame (not in real time), so no frames are dropped. The sound reaction is
// computed from the audio file offline, at the same rate as the live preview.

async function exportPNGSequence() {
  if (exportingFrames) {
    cancelFrameExport = true;
    return;
  }
  if (!hbFace) return;

  // Chrome/Edge: write the frames straight into a folder. Other browsers: download one ZIP.
  let outDir = null;
  if (window.showDirectoryPicker) {
    try {
      const parent = await window.showDirectoryPicker({ mode: "readwrite" });
      const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, "");
      outDir = await parent.getDirectoryHandle(`mbz34-frames-${stamp}`, { create: true });
    } catch (e) {
      return; // picker cancelled
    }
  }

  exportingFrames = true;
  cancelFrameExport = false;
  const wasPlaying = playing;
  const savedT = currentT;
  playing = false;
  if (audioLoaded) audioEl.elt.pause();
  playButton.html("Play");
  noLoop();

  try {
    const durationS = audioLoaded ? audioDuration : FALLBACK_DURATION;
    // Either slider may be the earlier one:
    const startS = Math.min(exportStart, exportEnd, durationS);
    const endS = Math.min(Math.max(exportStart, exportEnd), durationS);
    const frameCount = Math.max(1, Math.round((endS - startS) * fps));

    let spectra = null;
    if (audioLoaded && audioBuffer) {
      statusEl.html("Analysing audio ...");
      spectra = await analyseSpectraOffline(SIM_RATE);
    }

    // Start the sound smoothing from rest, like a fresh playback:
    resetSoundLevels();
    for (const box of boxes) {
      box.chaos = 0;
      box.bandLoudness = 0;
      box.flickerPhase = 0;
      getBoxBands(box).fill(0);
    }

    const zipEntries = outDir ? null : [];
    let simStep = 0;

    for (let f = 0; f < frameCount; f++) {
      if (cancelFrameExport) {
        statusEl.html(`PNG export cancelled after ${f} frames.`);
        return;
      }

      // The sound smoothing still runs from 0 s, so frames match a full playback:
      currentT = startS + f / fps;
      if (spectra) {
        while (simStep <= currentT * SIM_RATE && simStep < spectra.length) {
          spectrum.set(spectra[simStep]);
          stepSound();
          simStep++;
        }
      } else {
        for (const box of boxes) box.chaos = 0;
      }

      renderFrame();
      const blob = await new Promise((resolve) => p5Canvas.elt.toBlob(resolve, "image/png"));
      const name = `mbz34_${String(f).padStart(5, "0")}.png`;

      if (outDir) {
        const fh = await outDir.getFileHandle(name, { create: true });
        const w = await fh.createWritable();
        await w.write(blob);
        await w.close();
      } else {
        zipEntries.push({ name, data: new Uint8Array(await blob.arrayBuffer()) });
      }

      if (f % 5 === 0 || f === frameCount - 1) {
        statusEl.html(`Exporting PNG frame ${f + 1} / ${frameCount} (click the button again to cancel) ...`);
      }
    }

    if (zipEntries) {
      statusEl.html("Packing ZIP ...");
      const url = URL.createObjectURL(makeZip(zipEntries));
      const a = document.createElement("a");
      a.href = url;
      a.download = "mbz34-frames.zip";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    }
    statusEl.html(
      `Exported ${frameCount} PNG frames (${startS.toFixed(2)}s to ${endS.toFixed(2)}s) at ${fps} fps${outDir ? ` to folder ${outDir.name}` : ""}.`
    );
  } catch (err) {
    statusEl.html(`PNG export failed: ${err.message}`);
  } finally {
    exportingFrames = false;
    currentT = savedT;
    if (audioLoaded) audioEl.elt.currentTime = savedT;
    timeSlider.value(currentT);
    if (wasPlaying) togglePlay();
    loop();
  }
}

// Spectrum snapshots of the whole track, `rate` per second, using the same analyser
// settings as the live preview.
async function analyseSpectraOffline(rate) {
  const off = new OfflineAudioContext(audioBuffer.numberOfChannels, audioBuffer.length, audioBuffer.sampleRate);
  const src = off.createBufferSource();
  src.buffer = audioBuffer;
  const an = off.createAnalyser();
  an.fftSize = FFT_SIZE;
  an.smoothingTimeConstant = 0.8;
  src.connect(an);
  an.connect(off.destination);

  const quantum = 128 / audioBuffer.sampleRate;
  const count = Math.floor((audioBuffer.duration - quantum) * rate);
  const out = [];
  for (let i = 0; i < count; i++) {
    const t = Math.max(quantum, i / rate);
    off
      .suspend(t)
      .then(() => {
        const s = new Uint8Array(an.frequencyBinCount);
        an.getByteFrequencyData(s);
        out[i] = s;
        off.resume();
      })
      .catch(() => {});
  }
  src.start(0);
  await off.startRendering();

  // Fill any gaps (e.g. two suspends landing in the same audio block):
  for (let i = 0; i < count; i++) if (!out[i]) out[i] = out[i - 1] || new Uint8Array(an.frequencyBinCount);
  return out;
}

// Minimal uncompressed ZIP writer (PNGs are already compressed):
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(data) {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function makeZip(entries) {
  const parts = [];
  const central = [];
  let offset = 0;
  const enc = new TextEncoder();

  for (const e of entries) {
    const name = enc.encode(e.name);
    const crc = crc32(e.data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, e.data.length, true);
    local.setUint32(22, e.data.length, true);
    local.setUint16(26, name.length, true);
    parts.push(local, name, e.data);

    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, e.data.length, true);
    cd.setUint32(24, e.data.length, true);
    cd.setUint16(28, name.length, true);
    cd.setUint32(42, offset, true);
    central.push(cd, name);

    offset += 30 + name.length + e.data.length;
  }

  const cdSize = central.reduce((n, p) => n + p.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);

  return new Blob([...parts, ...central, end], { type: "application/zip" });
}

// ----------------- Layouts (named list, saved in this browser) -----------------
// A layout is a copy of every setting except the audio: the font, canvas size, background,
// zoom, all text boxes (including their sound-reactivity settings), margins, grid and guides.
// Not saved: the audio track, the live sound levels, "Sampling detail", playback position
// and the export settings (range and FPS), so any layout works with any song.
// "Open" applies a layout in place (no page reload), so a loaded audio track stays loaded.
//
// The list is kept in localStorage. A font loaded from the computer is stored in the
// browser's database (IndexedDB), once, however many layouts use it. Both only exist in
// this browser on this computer: "Export file" / "Import file" save all layouts (with their
// fonts) to a .json file and read them back -- for backups and for moving to another computer.

const LAYOUTS_KEY = "mbz34-20260929-layouts"; // the whole github.io site shares one localStorage
const LAYOUT_DB_NAME = "mbz34-20260929-layouts";
// Box fields that change while sound plays, or belong to the font / UI -- never saved:
const BOX_RUNTIME_KEYS = ["flickerPhase", "bands", "bandLoudness", "chaos", "hbFont", "hbBuffer", "hbFaceRef", "tabButtonEl", "ui"];
const BOX_AXIS_KEYS = ["axisValues", "axisLoudValues", "axisReactive"];

let loadedFontName = null; // name/path of the font that is loaded right now
let loadedFontBuffer = null; // its file, so a layout can store a local font
let customSizeEl, customWidthEl, customHeightEl;
let fontSelectEl, sizeSelectEl, bgColorInputEl, transparentCbEl, zoomSliderEl;
let layoutSelectEl;
let layoutBusy = false;

// UI:

function buildLayoutControls() {
  section("Presets");
  const wrap = createDiv("").parent(panelEl);
  wrap.addClass("field");
  fieldLabel(wrap, "Saved presets");
  layoutSelectEl = createSelect().parent(wrap);
  refreshLayoutList();

  let row = fieldRow(panelEl);
  row.addClass("row-tight");
  layoutButton(row, "Save as new", saveLayoutAsNew);
  layoutButton(row, "Save", saveSelectedLayout);
  row = fieldRow(panelEl);
  row.addClass("row-close");
  layoutButton(row, "Open", openSelectedLayout);
  layoutButton(row, "Rename", renameSelectedLayout);
  layoutButton(row, "Delete", deleteSelectedLayout);
  row = fieldRow(panelEl);
  layoutButton(row, "Save preset", exportLayoutsFile);
  layoutButton(row, "Load preset", pickLayoutsFile);

  presetStatusEl = createDiv("").parent(panelEl);
  presetStatusEl.addClass("status");
}

function layoutButton(row, label, action) {
  const wrap = createDiv("").parent(row);
  wrap.addClass("field");
  const btn = createButton(label).parent(wrap).addClass("full-btn");
  btn.mousePressed(() => {
    btn.elt.blur();
    runLayoutAction(action);
  });
}

// One layout action at a time, and none during an export.
async function runLayoutAction(action) {
  if (layoutBusy) return;
  if (exportingFrames) {
    presetStatusEl.html("Layouts can't be changed during an export.");
    return;
  }
  layoutBusy = true;
  try {
    await action();
  } catch (err) {
    console.error(err);
    presetStatusEl.html(`Layout action failed: ${err && err.message ? err.message : err}`);
  } finally {
    layoutBusy = false;
  }
}

function refreshLayoutList(selectName) {
  const list = readLayouts();
  const sel = layoutSelectEl.elt;
  const keep = selectName !== undefined ? selectName : sel.value;
  sel.innerHTML = "";
  if (!list.length) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = "(no layouts saved yet)";
    sel.appendChild(opt);
    return;
  }
  for (const L of list) {
    const opt = document.createElement("option");
    opt.value = L.name;
    opt.textContent = L.name;
    sel.appendChild(opt);
  }
  sel.value = list.some((L) => L.name === keep) ? keep : list[0].name;
}

function selectedLayoutName() {
  return layoutSelectEl.elt.value || null;
}

function askLayoutName(message, suggestion) {
  const answer = prompt(message, suggestion);
  if (answer === null) return null;
  const name = answer.trim();
  return name || null;
}

function uniqueLayoutName(list, base) {
  if (!list.some((L) => L.name === base)) return base;
  let n = 2;
  while (list.some((L) => L.name === `${base} (${n})`)) n++;
  return `${base} (${n})`;
}

// Actions:

async function saveLayoutAsNew() {
  const list = readLayouts();
  const name = askLayoutName("Name for the new layout:", uniqueLayoutName(list, `Layout ${list.length + 1}`));
  if (!name) return;
  const existing = list.findIndex((L) => L.name === name);
  if (existing >= 0 && !confirm(`A layout called "${name}" already exists. Replace it?`)) return;
  await storeLayout(list, name, existing);
}

async function saveSelectedLayout() {
  const name = selectedLayoutName();
  if (!name) return saveLayoutAsNew();
  if (!confirm(`Replace "${name}" with the current settings?`)) return;
  const list = readLayouts();
  await storeLayout(list, name, list.findIndex((L) => L.name === name));
}

async function storeLayout(list, name, index) {
  const entry = { name, savedAt: new Date().toISOString(), settings: await collectLayout() };
  if (index >= 0) list[index] = entry;
  else list.push(entry);
  writeLayouts(list);
  refreshLayoutList(name);
  cleanUpLayoutFonts();
  presetStatusEl.html(`Saved layout "${name}".`);
}

async function openSelectedLayout() {
  const name = selectedLayoutName();
  const entry = name && readLayouts().find((L) => L.name === name);
  if (!entry) {
    presetStatusEl.html("Save a layout first, then choose it in the list to open it.");
    return;
  }
  presetStatusEl.html(`Opening layout "${name}" ...`);
  const note = await applyLayout(entry.settings);
  presetStatusEl.html(`Opened preset "${name}".${note}`);
}

async function renameSelectedLayout() {
  const name = selectedLayoutName();
  if (!name) return;
  const list = readLayouts();
  const newName = askLayoutName(`New name for "${name}":`, name);
  if (!newName || newName === name) return;
  if (list.some((L) => L.name === newName)) {
    presetStatusEl.html(`A layout called "${newName}" already exists. Choose another name.`);
    return;
  }
  const entry = list.find((L) => L.name === name);
  if (!entry) return;
  entry.name = newName;
  writeLayouts(list);
  refreshLayoutList(newName);
  presetStatusEl.html(`Renamed "${name}" to "${newName}".`);
}

async function deleteSelectedLayout() {
  const name = selectedLayoutName();
  if (!name) return;
  if (!confirm(`Delete the layout "${name}"? This can't be undone.`)) return;
  writeLayouts(readLayouts().filter((L) => L.name !== name));
  refreshLayoutList();
  cleanUpLayoutFonts();
  presetStatusEl.html(`Deleted layout "${name}".`);
}

// All layouts and the local fonts they use, in one .json file:
async function exportLayoutsFile() {
  const list = readLayouts();
  if (!list.length) {
    presetStatusEl.html("There are no layouts to export yet.");
    return;
  }
  const fonts = {};
  for (const key of layoutFontKeys(list)) {
    const buf = await layoutFontGet(key).catch(() => null);
    if (buf) fonts[key] = bufferToBase64(buf);
  }
  const data = { app: "mbz34-layouts", version: 1, exportedAt: new Date().toISOString(), layouts: list, fonts };
  const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
  const stamp = new Date().toISOString().slice(0, 10);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `mbz34-layouts-${stamp}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  presetStatusEl.html(`Exported ${list.length} ${list.length === 1 ? "layout" : "layouts"} to a .json file.`);
}

// The file picker isn't awaited (a cancelled picker never reports back); the import runs
// as its own action once a file is chosen.
function pickLayoutsFile() {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.addEventListener("change", () => {
    const file = input.files && input.files[0];
    if (file) runLayoutAction(() => importLayoutsFile(file));
  });
  input.click();
}

async function importLayoutsFile(file) {
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch (e) {
    presetStatusEl.html(`"${file.name}" isn't a layouts file.`);
    return;
  }
  if (!data || data.app !== "mbz34-layouts" || !Array.isArray(data.layouts)) {
    presetStatusEl.html(`"${file.name}" isn't a layouts file from this tool.`);
    return;
  }
  const fonts = data.fonts && typeof data.fonts === "object" ? data.fonts : {};
  for (const key of Object.keys(fonts)) {
    if (typeof fonts[key] === "string") await layoutFontPut(key, base64ToBuffer(fonts[key]));
  }
  // Layouts with a name that is already taken are added with a number, nothing is replaced:
  const list = readLayouts();
  let added = 0;
  for (const L of data.layouts) {
    if (!L || typeof L.name !== "string" || !L.name.trim() || !L.settings || typeof L.settings !== "object") continue;
    list.push({ name: uniqueLayoutName(list, L.name.trim()), savedAt: L.savedAt || null, settings: L.settings });
    added++;
  }
  writeLayouts(list);
  refreshLayoutList();
  cleanUpLayoutFonts();
  presetStatusEl.html(`Imported ${added} ${added === 1 ? "layout" : "layouts"} from "${file.name}".`);
}

// Storage:

function readLayouts() {
  try {
    const list = JSON.parse(localStorage.getItem(LAYOUTS_KEY));
    return Array.isArray(list) ? list.filter((L) => L && typeof L.name === "string" && L.settings) : [];
  } catch (e) {
    return [];
  }
}

function writeLayouts(list) {
  localStorage.setItem(LAYOUTS_KEY, JSON.stringify(list));
}

// Collecting & applying:

// Every current setting except the audio, as plain data:
async function collectLayout() {
  let font;
  if (loadedFontBuffer && !FONT_FILES.includes(loadedFontName)) {
    // A font from the computer: store the file itself, the name alone can't be loaded again.
    const key = fontKey(loadedFontBuffer);
    await layoutFontPut(key, loadedFontBuffer);
    font = { file: loadedFontName, asset: key };
  } else {
    font = { file: loadedFontName || currentFontPath };
  }
  return {
    version: 1,
    font,
    canvas: `${canvasW}x${canvasH}`,
    bgColor,
    transparentBg,
    zoom,
    boxes: boxes.map(boxSettings),
    activeBoxIndex,
    margins: { ...margins },
    grid: { ...grid },
    guides: guides.map((g) => ({ ...g })),
    guidesShow,
    activeGuideIndex,
  };
}

// The settings of one text box, without the live sound values and the font / UI objects:
function boxSettings(box) {
  const out = {};
  for (const key of Object.keys(createBox({}))) {
    if (BOX_RUNTIME_KEYS.includes(key)) continue;
    out[key] = box[key] === undefined ? null : JSON.parse(JSON.stringify(box[key]));
  }
  return out;
}

// Puts a saved layout into the variables and rebuilds the controls. Anything missing or of the
// wrong type keeps its default. Returns a note for the status line ("" if all went well).
async function applyLayout(s) {
  let note = "";
  const num = (v, d, min = -Infinity, max = Infinity) => (typeof v === "number" && isFinite(v) ? Math.min(max, Math.max(min, v)) : d);
  const bool = (v, d) => (typeof v === "boolean" ? v : d);
  const hex = (v, d) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v.toUpperCase() : d);

  // 1. Font first: loading a font resets the axis values, so they're applied after it.
  const f = s.font && typeof s.font === "object" ? s.font : {};
  if (typeof f.file === "string" && f.file) {
    if (f.asset) {
      const buf = await layoutFontGet(f.asset).catch(() => null);
      if (buf) {
        currentFontPath = f.file;
        await onFontLoaded(buf, f.file);
      }
    } else if (FONT_FILES.includes(f.file)) {
      await loadFontFile(f.file);
      if (fontSelectEl) fontSelectEl.selected(f.file);
    }
    if (loadedFontName !== f.file) {
      note += ` The font "${f.file}" isn't available, so the current font was kept -- its axis settings may differ.`;
    }
  }

  // 2. Canvas size (before margins and guides, which must fit inside it):
  if (typeof s.canvas === "string") {
    const [w, h] = s.canvas.split("x").map(Number);
    const valid = (v) => Number.isInteger(v) && v % 2 === 0 && v >= CUSTOM_SIZE_MIN && v <= CUSTOM_SIZE_MAX;
    if ((CANVAS_SIZES.some(([cw, ch]) => cw === w && ch === h) || (valid(w) && valid(h))) && setCanvasSize(w, h)) {
      syncSizeUI();
    }
  }

  // 3. Background & zoom:
  bgColor = hex(s.bgColor, bgColor);
  transparentBg = bool(s.transparentBg, transparentBg);
  zoom = num(s.zoom, zoom, 1, 5);
  setColorFieldValue(bgColorInputEl, bgColor);
  transparentCbEl.checked(transparentBg);
  p5Canvas.elt.classList.toggle("transparent-bg", transparentBg);
  setSliderFieldValue(zoomSliderEl, zoom);

  // 4. Text boxes:
  if (Array.isArray(s.boxes) && s.boxes.length) {
    const defaults = createBox({});
    const usedIds = new Set();
    const loaded = s.boxes.filter((sb) => sb && typeof sb === "object").map((sb) => {
      const b = createBox({});
      for (const key of Object.keys(defaults)) {
        if (BOX_RUNTIME_KEYS.includes(key) || BOX_AXIS_KEYS.includes(key) || key === "id") continue;
        b[key] = sameKindOrDefault(sb[key], defaults[key]);
      }
      // Ids are kept: the flicker pattern of a box is based on its id.
      if (Number.isInteger(sb.id) && sb.id > 0 && !usedIds.has(sb.id)) b.id = sb.id;
      else b.id = 0;
      if (b.id) usedIds.add(b.id);

      if (!(b.align in ALIGN_SHIFT)) b.align = "left";
      if (!(b.valign in VALIGN_SHIFT)) b.valign = "top";

      // Axis values for the font that is loaded now, kept inside its ranges:
      applyDefaultAxesToBox(b);
      for (const axis of fvarAxes) {
        const tag = axis.tag;
        if (sb.axisValues && tag in sb.axisValues) b.axisValues[tag] = num(sb.axisValues[tag], b.axisValues[tag], axis.min, axis.max);
        if (sb.axisLoudValues && tag in sb.axisLoudValues) b.axisLoudValues[tag] = num(sb.axisLoudValues[tag], b.axisLoudValues[tag], axis.min, axis.max);
        if (sb.axisReactive && typeof sb.axisReactive[tag] === "boolean") b.axisReactive[tag] = sb.axisReactive[tag];
      }
      return b;
    });
    if (loaded.length) {
      let maxId = Math.max(0, ...usedIds);
      for (const b of loaded) if (!b.id) b.id = ++maxId;
      boxes = loaded;
      nextBoxId = maxId + 1;
      activeBoxIndex = Math.round(num(s.activeBoxIndex, 0, 0, boxes.length - 1));
    }
  }

  // 5. Margins, grid and guide lines:
  const m = s.margins && typeof s.margins === "object" ? s.margins : {};
  margins.show = bool(m.show, margins.show);
  margins.top = num(m.top, margins.top, 0, canvasH / 2);
  margins.bottom = num(m.bottom, margins.bottom, 0, canvasH / 2);
  margins.left = num(m.left, margins.left, 0, canvasW / 2);
  margins.right = num(m.right, margins.right, 0, canvasW / 2);
  margins.color = hex(m.color, margins.color);

  const g = s.grid && typeof s.grid === "object" ? s.grid : {};
  grid.show = bool(g.show, grid.show);
  grid.rows = Math.round(num(g.rows, grid.rows, 1, 24));
  grid.columns = Math.round(num(g.columns, grid.columns, 1, 24));
  grid.color = hex(g.color, grid.color);

  if (Array.isArray(s.guides)) {
    let maxGuideId = 0;
    guides = s.guides
      .filter((sg) => sg && typeof sg === "object")
      .map((sg) => {
        const orientation = sg.orientation === "vertical" ? "vertical" : "horizontal";
        const id = Number.isInteger(sg.id) && sg.id > 0 ? sg.id : 0;
        maxGuideId = Math.max(maxGuideId, id);
        return {
          id,
          label: typeof sg.label === "string" ? sg.label : "Guide",
          show: bool(sg.show, false),
          orientation,
          position: num(sg.position, 0, 0, orientation === "horizontal" ? canvasH : canvasW),
          color: hex(sg.color, GUIDE_COLOR),
        };
      });
    for (const gd of guides) if (!gd.id) gd.id = ++maxGuideId;
    nextGuideId = maxGuideId + 1;
    activeGuideIndex = Math.round(num(s.activeGuideIndex, 0, 0, Math.max(0, guides.length - 1)));
  }
  // Presets from before the section switch existed: on if any of their guide lines was shown.
  guidesShow = bool(s.guidesShow, guides.some((gd) => gd.show));

  // 6. Controls:
  buildGuidesControls();
  buildTabBar();
  renderBoxSettingsUI();
  return note;
}

// A saved value if it has the same kind as the default (objects are merged into the default):
function sameKindOrDefault(v, d) {
  if (d === null || d === undefined) return v === undefined ? d : v;
  if (typeof d === "number") return typeof v === "number" && isFinite(v) ? v : d;
  if (typeof d === "object") {
    if (!v || typeof v !== "object" || Array.isArray(v) !== Array.isArray(d)) return JSON.parse(JSON.stringify(d));
    const out = JSON.parse(JSON.stringify(d));
    for (const k of Object.keys(out)) out[k] = sameKindOrDefault(v[k], out[k]);
    return out;
  }
  return typeof v === typeof d ? v : d;
}

// Moves a slider made by sliderField(), and its number box, to a value:
function setSliderFieldValue(slider, v) {
  if (!slider) return;
  slider.value(v);
  const box = slider.elt.parentElement.querySelector("input.val-input");
  if (box) {
    const step = String(slider.elt.step || "");
    const decimals = Math.min(4, step.includes(".") ? step.split(".")[1].length : 0);
    box.value = Number(v).toFixed(decimals);
  }
}

// Sets a color field made by colorField() (the picker and its hex box):
function setColorFieldValue(input, v) {
  if (!input) return;
  input.elt.value = v.toLowerCase();
  const box = input.elt.parentElement.querySelector("input.val-input");
  if (box) box.value = v.toUpperCase();
}

// Fonts from the computer (IndexedDB):

let layoutDB = null;

function openLayoutDB() {
  if (!layoutDB) {
    layoutDB = new Promise((resolve, reject) => {
      const req = indexedDB.open(LAYOUT_DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore("fonts");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return layoutDB;
}

async function layoutFontPut(key, buf) {
  const db = await openLayoutDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("fonts", "readwrite");
    tx.objectStore("fonts").put(buf, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function layoutFontGet(key) {
  const db = await openLayoutDB();
  return new Promise((resolve, reject) => {
    const req = db.transaction("fonts").objectStore("fonts").get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

function layoutFontKeys(list) {
  const keys = new Set();
  for (const L of list) if (L.settings && L.settings.font && L.settings.font.asset) keys.add(L.settings.font.asset);
  return keys;
}

// Removes stored fonts that no layout uses any more:
async function cleanUpLayoutFonts() {
  try {
    const used = layoutFontKeys(readLayouts());
    const db = await openLayoutDB();
    const store = db.transaction("fonts", "readwrite").objectStore("fonts");
    const req = store.getAllKeys();
    req.onsuccess = () => {
      for (const key of req.result) if (!used.has(key)) store.delete(key);
    };
  } catch (e) {
    console.error(e);
  }
}

// A fingerprint of a font file (same file = same key, so it's stored only once):
function fontKey(buf) {
  const bytes = new Uint8Array(buf);
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 16777619);
  return `font-${(h >>> 0).toString(36)}-${bytes.length}`;
}

function bufferToBase64(buf) {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function base64ToBuffer(b64) {
  const s = atob(b64);
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return bytes.buffer;
}
