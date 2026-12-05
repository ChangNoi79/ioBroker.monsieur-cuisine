"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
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
  STATE_DEFS: () => STATE_DEFS
});
module.exports = __toCommonJS(states_exports);
const ch = (id, en, de) => ({ id, type: "channel", common: { name: { en, de } } });
const st = (id, type, role, en, de, extra = {}) => ({
  id,
  type: "state",
  common: { name: { en, de }, type, role, read: true, write: false, ...extra }
});
const STATE_DEFS = [
  ch("device", "Device", "Ger\xE4t"),
  st("device.online", "boolean", "indicator.reachable", "Device online", "Ger\xE4t online", { def: false }),
  st("device.model", "string", "info.model", "Model", "Modell"),
  st("device.name", "string", "info.name", "Name", "Name"),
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
  st("status.remainingTime", "number", "value.interval", "Remaining time", "Restzeit", { unit: "s" }),
  st("status.remainingTimeText", "string", "text", "Remaining time (mm:ss)", "Restzeit (mm:ss)"),
  st("status.elapsedTime", "number", "value.interval", "Elapsed time", "Verstrichene Zeit", { unit: "s" }),
  st("status.totalTime", "number", "value.interval", "Total time", "Gesamtzeit", { unit: "s" }),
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
  st("recipe.stepName", "string", "text", "Step title", "Schritttitel"),
  ch("debug", "Debug", "Fehlersuche"),
  st("debug.lastFrame", "json", "json", "Last raw message", "Letzte Rohmeldung")
];
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  STATE_DEFS
});
//# sourceMappingURL=states.js.map
