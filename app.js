// Shows the model that ?model=<id> names, if models.json lists that id.

import { PIECES, Player } from "./music.js";

const root = document.documentElement;
const heading = document.querySelector("#name");
const stage = document.querySelector("#stage");
const message = document.querySelector("#message");
const arPrompt = document.querySelector("#ar-prompt");
const openARButton = document.querySelector("#open-ar");
const arButton = document.querySelector("#ar-button-template");
const menu = document.querySelector("#menu");
const menuTitle = document.querySelector("#menu-title");
const musicButton = document.querySelector("#music-button");

// A layer is a JSON file that holds only what differs from the base look in style.css.
// Each field has a check, and a field that fails it is left out, so the base stays.
// tests/test_config.py checks the layer files with the same rules.
const isColour = (value) => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
const LAYER_FIELDS = {
  title: (value) => typeof value === "string" && value.trim() !== "",
  sky: isColour,
  accent: isColour,
  menuOpacity: (value) => typeof value === "number" && value >= 0 && value <= 1,
  music: (value) => typeof value === "string" && Object.hasOwn(PIECES, value),
};

function show(state, text = "") {
  root.dataset.state = state;
  message.textContent = text;
}

// "..." opens the menu. A tap on its handle or above it closes it, and so does Esc.
// While it's open, style.css hides the buttons on the page.
function setUpMenu() {
  document.querySelector("#menu-button").addEventListener("click", () => {
    menu.showModal();
    root.dataset.menu = "open";
  });
  menu.addEventListener("close", () => delete root.dataset.menu);
  document.querySelector("#menu-handle").addEventListener("click", () => menu.close());
  // The menu's content fills it, so a tap on the menu itself was on the backdrop above it.
  menu.addEventListener("click", (event) => {
    if (event.target === menu) menu.close();
  });
}

// Only an exact id from models.json counts, so a link can't bring its own address.
function findModel(config, query) {
  const id = query.has("model") ? query.get("model") : config.default;
  return config.models.find((model) => model.id === id);
}

// Returns the full address of a file, or null if it's outside the site's folder.
function siteUrl(file) {
  if (typeof file !== "string") return null;
  const folder = new URL(".", document.baseURI).href;
  const url = new URL(file, folder).href;
  return url.startsWith(folder) ? url : null;
}

// Returns the fields of a layer file that pass their checks. Without a file, or if it
// can't be read, the page keeps the base look: the model matters more than the look.
async function loadLayer(file) {
  if (file === undefined) return {};
  const url = siteUrl(file);
  if (!url) {
    console.error("The layer isn't a file in the site's folder, so the base look stays");
    return {};
  }
  let layer;
  try {
    const response = await fetch(url, { cache: "no-cache" });
    if (!response.ok) throw new Error(`status ${response.status}`);
    layer = await response.json();
  } catch (error) {
    console.error(`The layer couldn't be loaded, so the base look stays: ${error}`);
    return {};
  }
  if (typeof layer !== "object" || layer === null || Array.isArray(layer)) return {};
  const fields = {};
  for (const [key, value] of Object.entries(layer)) {
    if (Object.hasOwn(LAYER_FIELDS, key) && LAYER_FIELDS[key](value)) {
      fields[key] = value;
    } else {
      console.warn(`The layer's "${key}" is left out: it's unknown or its value isn't allowed`);
    }
  }
  return fields;
}

// The colours become CSS variables, which style.css uses. The title shows above the menu's list.
function applyLayer(layer) {
  if (layer.sky) root.style.setProperty("--sky", layer.sky);
  if (layer.accent) root.style.setProperty("--accent", layer.accent);
  if ("menuOpacity" in layer) root.style.setProperty("--menu-opacity", String(layer.menuOpacity));
  if (layer.title) {
    menuTitle.textContent = layer.title;
    menuTitle.hidden = false;
  }
  if (layer.music) setUpMusic(layer.music);
}

// The music only plays after a tap, because browsers block sound that starts by itself.
function setUpMusic(name) {
  const player = new Player(name);
  musicButton.addEventListener("click", () => {
    if (player.playing) player.stop();
    else player.start();
    musicButton.setAttribute("aria-pressed", String(player.playing));
  });
  musicButton.hidden = false;
}

function createViewer(config, model, src) {
  const viewer = document.createElement("model-viewer");
  // The "ar-" prefix lets the config set any AR option, but never src or ios-src.
  for (const [key, value] of Object.entries({ ...config.ar, ...model.ar })) {
    viewer.setAttribute(`ar-${key}`, value);
  }
  viewer.setAttribute("ar", "");
  viewer.setAttribute("camera-controls", "");
  viewer.setAttribute("alt", model.alt);
  viewer.setAttribute("src", src);
  // In the "ar-button" slot, model-viewer shows our button only where AR can start,
  // and a tap on it calls activateAR(), as its own button does.
  viewer.append(arButton.content.cloneNode(true));
  return viewer;
}

// model-viewer only starts AR through activateAR(), and its AR button calls it too.
// Replacing it on the viewer means that nothing starts AR before a tap on Open AR.
function askBeforeAR(viewer) {
  // Safari's way to check for Apple's AR viewer. model-viewer checks this too.
  const hasQuickLook = document.createElement("a").relList.supports("ar");
  const mode = hasQuickLook ? "quick-look" : "scene-viewer";
  for (const text of arPrompt.querySelectorAll("[data-ar-mode]")) {
    text.hidden = text.dataset.arMode !== mode;
  }

  const startAR = viewer.activateAR;
  viewer.activateAR = () => arPrompt.showModal();
  // Call it directly from the tap, or the browser may ignore it.
  openARButton.addEventListener("click", () => startAR.call(viewer));
}

async function start() {
  // "no-cache" checks for a newer file each time, so a changed config shows at once.
  const response = await fetch("models.json", { cache: "no-cache" });
  if (!response.ok) throw new Error(`models.json: status ${response.status}`);
  const config = await response.json();

  const model = findModel(config, new URLSearchParams(location.search));
  // A model's own layer replaces the one for every model. The link never picks one.
  applyLayer(await loadLayer(model?.layer ?? config.layer));
  if (!model) {
    // Never show the id from the link: it could be anyone's text.
    show("not-found", "Model not found");
    return;
  }

  const src = siteUrl(model.file);
  if (!src) throw new Error(`"${model.id}" points outside the site's folder`);

  const viewer = createViewer(config, model, src);
  askBeforeAR(viewer);
  viewer.addEventListener("load", () => show("ready"));
  viewer.addEventListener("error", () => show("error", "The model couldn't be loaded"));
  heading.textContent = model.name;
  document.title = model.name;
  show("loading");
  stage.append(viewer);
}

setUpMenu();
start().catch((error) => {
  console.error(error);
  show("error", "The model couldn't be loaded");
});
