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
var diagnosis_exports = {};
__export(diagnosis_exports, {
  DIAG_FORMAT: () => DIAG_FORMAT,
  DIAG_MAX_FRAMES: () => DIAG_MAX_FRAMES,
  DIAG_MAX_MS: () => DIAG_MAX_MS,
  DIAG_STEPS: () => DIAG_STEPS,
  DiagnosisRecorder: () => DiagnosisRecorder,
  MASK: () => MASK,
  anonymizeExtraInfo: () => anonymizeExtraInfo,
  anonymizeFrame: () => anonymizeFrame,
  diagnosisFileName: () => diagnosisFileName
});
module.exports = __toCommonJS(diagnosis_exports);
const DIAG_FORMAT = "mc-diagnosis-1";
const DIAG_MAX_FRAMES = 5e3;
const DIAG_MAX_MS = 30 * 6e4;
const DIAG_STEPS = [
  {
    id: "idle",
    de: "Ger\xE4t einschalten und warten, bis es verbunden ist (etwa 1 Minute nichts tun).",
    en: "Switch the appliance on and wait until it is connected (do nothing for about 1 minute)."
  },
  {
    id: "scale",
    de: "Waage \xF6ffnen und 500 g Wasser in den Mixbeh\xE4lter einwiegen.",
    en: "Open the scale and weigh 500 g of water into the bowl."
  },
  {
    id: "manual",
    de: "Manuell starten: 3 Min. / 60 \xB0C / Stufe 1.",
    en: "Start manual cooking: 3 min / 60 \xB0C / speed 1."
  },
  {
    id: "speed",
    de: "W\xE4hrend es l\xE4uft die Stufe auf 4 stellen.",
    en: "While it is running, change the speed to 4."
  },
  {
    id: "pause",
    de: "Pause dr\xFCcken, kurz warten, dann fortsetzen.",
    en: "Press pause, wait a moment, then resume."
  },
  {
    id: "done",
    de: "Bis zum Ende laufen lassen, bis das Ger\xE4t \u201Efertig\u201C meldet.",
    en: 'Let it run until the appliance reports "done".'
  },
  {
    id: "reverse",
    de: "Linkslauf starten: 1 Min. / Stufe 1 / ohne Temperatur.",
    en: "Start reverse rotation: 1 min / speed 1 / no temperature."
  },
  {
    id: "turbo",
    de: "Falls vorhanden: Turbo kurz antippen. Sonst \u201E\xFCberspringen\u201C.",
    en: 'If available: tap turbo briefly. Otherwise "skip".'
  },
  {
    id: "recipe",
    de: "Falls vorhanden: ein gef\xFChrtes Rezept \xF6ffnen, starten und einen Schritt weiterschalten. Sonst \u201E\xFCberspringen\u201C.",
    en: 'If available: open a guided recipe, start it and go one step further. Otherwise "skip".'
  }
];
const KEEP_KEYS = /* @__PURE__ */ new Set([
  "recipeid",
  "currentservingsizeid",
  "servingsizeid",
  "stepid",
  "modeid",
  "recipename",
  "stepname"
]);
const SECRET_KEY = /(id|sn|mac|mail|token|serial|uuid|name|user|account|phone|ip)$|token|mail|serial|password|macaddr|^mac/i;
const EMAIL = /[^\s"'@]+@[^\s"'@]+\.[a-z]{2,}/gi;
const MASK = "xxx";
function scrub(value) {
  if (Array.isArray(value)) {
    return value.map(scrub);
  }
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = !KEEP_KEYS.has(k.toLowerCase()) && SECRET_KEY.test(k) && v !== null && v !== "" ? MASK : scrub(v);
    }
    return out;
  }
  if (typeof value === "string") {
    return value.replace(EMAIL, MASK);
  }
  return value;
}
function anonymizeExtraInfo(extraInfo) {
  if (!extraInfo) {
    return "";
  }
  try {
    return JSON.stringify(scrub(JSON.parse(extraInfo)));
  } catch {
    return extraInfo.replace(EMAIL, MASK);
  }
}
function anonymizeFrame(msg, t, step, decoded) {
  return {
    t,
    step,
    model: msg.deviceModel,
    deviceType: msg.deviceType,
    connection: msg.iotConnectionStatus,
    eventTimestamp: msg.eventTimestamp,
    hexCommand: msg.hexCommand,
    extraInfo: anonymizeExtraInfo(msg.extraInfo),
    decoded
  };
}
class DiagnosisRecorder {
  constructor(adapterVersion, german, now = Date.now, maxFrames = DIAG_MAX_FRAMES, maxMs = DIAG_MAX_MS) {
    this.adapterVersion = adapterVersion;
    this.german = german;
    this.now = now;
    this.maxFrames = maxFrames;
    this.maxMs = maxMs;
  }
  startMs = 0;
  stepIdx = -1;
  steps = [];
  frames = [];
  truncated = false;
  done = false;
  /** Recording in progress. */
  get active() {
    return this.stepIdx >= 0 && !this.done;
  }
  /** All steps done or stopped. */
  get finished() {
    return this.done;
  }
  /** Recording is older than the time limit. */
  expired() {
    return this.active && this.now() - this.startMs > this.maxMs;
  }
  text(s) {
    return this.german ? s.de : s.en;
  }
  enter(idx) {
    this.stepIdx = idx;
    const s = DIAG_STEPS[idx];
    this.steps.push({ nr: idx + 1, id: s.id, title: s.en, startedAt: this.now() - this.startMs, skipped: false });
    return `${this.german ? "Schritt" : "Step"} ${idx + 1}/${DIAG_STEPS.length}: ${this.text(s)}`;
  }
  /** Starts a new run; returns the first instruction. */
  start() {
    this.startMs = this.now();
    this.steps = [];
    this.frames = [];
    this.truncated = false;
    this.done = false;
    return this.enter(0);
  }
  /**
   * Ends the current step (optionally as skipped); returns the next instruction or the end text.
   *
   * @param skip current step was not possible on this model
   */
  next(skip = false) {
    if (!this.active) {
      return this.german ? "Keine Diagnose aktiv. Bitte zuerst \u201EDiagnose starten\u201C." : "No diagnosis running. Please start it first.";
    }
    if (skip) {
      this.steps[this.steps.length - 1].skipped = true;
    }
    if (this.stepIdx + 1 >= DIAG_STEPS.length) {
      this.done = true;
      return this.german ? "Fertig, danke! Jetzt \u201EDiagnose herunterladen\u201C klicken." : 'Done, thank you! Now click "Download diagnosis".';
    }
    return this.enter(this.stepIdx + 1);
  }
  /** Stops early; the recording so far can still be downloaded. */
  stop() {
    if (this.stepIdx >= 0) {
      this.done = true;
    }
  }
  /**
   * Adds a live frame (anonymized) while recording.
   *
   * @param msg live frame
   * @param decoded what the adapter understood
   */
  record(msg, decoded) {
    if (!this.active) {
      return;
    }
    if (this.frames.length >= this.maxFrames) {
      this.truncated = true;
      return;
    }
    this.frames.push(anonymizeFrame(msg, this.now() - this.startMs, this.stepIdx + 1, decoded));
  }
  /** Number of recorded frames. */
  get frameCount() {
    return this.frames.length;
  }
  /** The diagnosis document (null before the first start). */
  result() {
    if (this.stepIdx < 0) {
      return null;
    }
    return {
      format: DIAG_FORMAT,
      adapterVersion: this.adapterVersion,
      createdAt: new Date(this.startMs).toISOString(),
      durationMs: this.now() - this.startMs,
      models: [...new Set(this.frames.map((f) => f.model).filter(Boolean))],
      finished: this.done && this.steps.length === DIAG_STEPS.length,
      truncated: this.truncated,
      steps: this.steps,
      frames: this.frames
    };
  }
}
function diagnosisFileName(result) {
  const model = (result.models[0] || "unknown").replace(/[^A-Za-z0-9._-]/g, "");
  const stamp = result.createdAt.slice(0, 16).replace("T", "-").replace(":", "");
  return `mc-diagnosis-${model}-${stamp}.json`;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  DIAG_FORMAT,
  DIAG_MAX_FRAMES,
  DIAG_MAX_MS,
  DIAG_STEPS,
  DiagnosisRecorder,
  MASK,
  anonymizeExtraInfo,
  anonymizeFrame,
  diagnosisFileName
});
//# sourceMappingURL=diagnosis.js.map
