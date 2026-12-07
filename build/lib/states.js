"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name2 in all)
    __defProp(target, name2, { get: all[name2], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var states_exports = {};
__export(states_exports, {
  ACCOUNT_STATE_DEFS: () => ACCOUNT_STATE_DEFS,
  DEVICE_STATE_DEFS: () => DEVICE_STATE_DEFS,
  LEGACY_CHANNELS: () => LEGACY_CHANNELS,
  OFFLINE_RESET: () => OFFLINE_RESET,
  deviceDisplayName: () => deviceDisplayName,
  deviceObjectName: () => deviceObjectName,
  isFactoryName: () => isFactoryName
});
module.exports = __toCommonJS(states_exports);
var import_names = require("./names");
const name = (en, de) => ({ en, de, ...import_names.NAME_TRANSLATIONS[en] });
const ch = (id, en, de) => ({ id, type: "channel", common: { name: name(en, de) } });
const st = (id, type, role, en, de, extra = {}) => ({
  id,
  type: "state",
  common: { name: name(en, de), type, role, read: true, write: false, ...extra }
});
const DEVICE_STATE_DEFS = [
  ch("info", "Device information", "Ger\xE4teinformation"),
  st("info.online", "boolean", "indicator", "Device online", "Ger\xE4t online", { def: false }),
  st("info.unreach", "boolean", "indicator.maintenance.unreach", "Device not reachable", "Ger\xE4t nicht erreichbar", {
    def: true
  }),
  st("info.model", "string", "info.model", "Model", "Modell"),
  st("info.name", "string", "info.name", "Name", "Name"),
  ch("status", "Status", "Status"),
  st(
    "status.state",
    "string",
    "text",
    "State (prepare, running, pause, done \u2026)",
    "Zustand (prepare, running, pause, done \u2026)"
  ),
  st("status.running", "boolean", "indicator.working", "Cooking", "Kocht gerade", { def: false }),
  st(
    "status.finished",
    "boolean",
    "indicator",
    "Finished (true when done, false on next start)",
    "Fertig (true bei \u201Edone\u201C, false beim n\xE4chsten Start)",
    {
      def: false
    }
  ),
  st("status.stepFinished", "boolean", "indicator", "Recipe step finished", "Rezeptschritt fertig", { def: false }),
  st("status.mode", "string", "text", "Operating mode", "Betriebsart"),
  st("status.targetTemperature", "number", "value.temperature", "Target temperature", "Zieltemperatur", {
    unit: "\xB0C"
  }),
  st("status.speed", "number", "value", "Speed level", "Stufe"),
  st("status.direction", "string", "text", "Direction (right/left)", "Drehrichtung (right/left)"),
  st("status.remainingTime", "number", "value.timer", "Remaining time", "Restzeit", { unit: "s" }),
  st("status.remainingTimeText", "string", "text", "Remaining time (mm:ss)", "Restzeit (mm:ss)"),
  st("status.elapsedTime", "number", "value.interval", "Elapsed time", "Verstrichene Zeit", { unit: "s" }),
  st("status.totalTime", "number", "value", "Total time", "Gesamtzeit", { unit: "s" }),
  st(
    "status.countdown",
    "boolean",
    "indicator",
    "Timer counts down (false = stopwatch)",
    "Timer z\xE4hlt r\xFCckw\xE4rts (false = Stoppuhr)"
  ),
  st("status.preheat", "boolean", "indicator", "Preheating", "Heizt vor"),
  st("status.scaleActive", "boolean", "indicator", "Scale active", "Waage aktiv"),
  st("status.turbo", "boolean", "indicator", "Turbo", "Turbo"),
  st("status.lastUpdate", "number", "value.time", "Last message", "Letzte Meldung"),
  ch("recipe", "Recipe", "Rezept"),
  st("recipe.id", "number", "value", "Recipe id", "Rezept-ID"),
  st("recipe.name", "string", "text", "Recipe name", "Rezeptname"),
  st("recipe.image", "string", "text.url", "Recipe image", "Rezeptbild"),
  st("recipe.servingSize", "number", "value", "Servings", "Portionen"),
  st("recipe.step", "number", "value", "Current step", "Aktueller Schritt"),
  st("recipe.totalSteps", "number", "value", "Number of steps", "Anzahl Schritte"),
  st("recipe.stepText", "string", "text", "Step text", "Schritttext"),
  st("recipe.stepName", "string", "text", "Step title", "Schritttitel")
];
const OFFLINE_RESET = {
  "status.running": false,
  "status.state": "",
  "status.remainingTime": 0,
  "status.remainingTimeText": "00:00"
};
const ACCOUNT_STATE_DEFS = [
  ch("debug", "Debug", "Fehlersuche"),
  st("debug.lastFrame", "string", "json", "Last raw message", "Letzte Rohmeldung")
];
const LEGACY_CHANNELS = ["device", "status", "recipe"];
const MODEL_NAMES = { "MC3.0": "Smart", "MC0.5": "Compact" };
const OWN_DEFAULT_NAMES = /* @__PURE__ */ new Set([
  "Monsieur Cuisine",
  ...Object.values(MODEL_NAMES).map((n) => `Monsieur Cuisine ${n}`)
]);
function isFactoryName(name2, deviceId) {
  const n = (name2 != null ? name2 : "").trim();
  if (!n) {
    return false;
  }
  if (deviceId && n.toLowerCase() === deviceId.trim().toLowerCase()) {
    return true;
  }
  return /^MC[A-Za-z]*\d+[A-Za-z0-9]{4,}$/.test(n);
}
function deviceDisplayName(model, customName, deviceId) {
  if (customName && customName.trim() && !isFactoryName(customName, deviceId)) {
    return customName.trim();
  }
  const known = Object.keys(MODEL_NAMES).find((m) => model.includes(m));
  return `Monsieur Cuisine ${known ? MODEL_NAMES[known] : model || ""}`.trim();
}
function deviceObjectName(current, display, deviceId) {
  var _a, _b;
  const text = typeof current === "string" ? current : (_b = (_a = current == null ? void 0 : current.en) != null ? _a : current == null ? void 0 : current.de) != null ? _b : "";
  const ours = !text.trim() || isFactoryName(text, deviceId) || OWN_DEFAULT_NAMES.has(text.trim());
  if (!ours) {
    return void 0;
  }
  return text === display ? void 0 : display;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  ACCOUNT_STATE_DEFS,
  DEVICE_STATE_DEFS,
  LEGACY_CHANNELS,
  OFFLINE_RESET,
  deviceDisplayName,
  deviceObjectName,
  isFactoryName
});
//# sourceMappingURL=states.js.map
