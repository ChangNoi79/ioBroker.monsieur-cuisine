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
var status_exports = {};
__export(status_exports, {
  APP_COOK_MODE: () => APP_COOK_MODE,
  DEVICE_MODE: () => DEVICE_MODE,
  DONE_STATES: () => DONE_STATES,
  MC3_FRAME_MIN_LEN: () => MC3_FRAME_MIN_LEN,
  McStatusError: () => McStatusError,
  RUNNING_STATES: () => RUNNING_STATES,
  decodeExtraInfo: () => decodeExtraInfo,
  decodeMc3: () => decodeMc3,
  decodeStatus: () => decodeStatus,
  decodeTargetTemp: () => decodeTargetTemp,
  formatDuration: () => formatDuration
});
module.exports = __toCommonJS(status_exports);
class McStatusError extends Error {
  constructor(message) {
    super(message);
    this.name = "McStatusError";
  }
}
const APP_COOK_MODE = {
  1: "turbo",
  3: "manual",
  4: "steam",
  5: "roast",
  6: "knead",
  17: "scale",
  /** cleaning program (seen live on MC3.0, 2026-12-06) */
  122: "clean"
};
const DEVICE_MODE = {
  0: "off",
  1: "manual",
  3: "steam",
  4: "roast",
  5: "knead",
  6: "keep_warm",
  7: "clean",
  8: "cook",
  9: "sous_vide",
  16: "defrost",
  101: "scale"
};
const MC3_FRAME_MIN_LEN = 28;
const OFF_TARGET_TEMP = 10;
const OFF_SPEED = 16;
const OFF_DIRECTION = 17;
const OFF_DEVICE_MODE = 19;
const OFF_REMAIN_MIN = 26;
const OFF_REMAIN_SEC = 27;
function decodeTargetTemp(index) {
  if (index <= 0) {
    return void 0;
  }
  if (index === 1) {
    return 37;
  }
  return 40 + (index - 2) * 5;
}
function newStatus(source) {
  return { sources: source ? [source] : [], problems: [] };
}
function cleanHex(hex) {
  let c = hex.trim().replace(/\s+/g, "");
  if (c.toLowerCase().startsWith("0x")) {
    c = c.slice(2);
  }
  if (!/^([0-9a-fA-F]{2})*$/.test(c)) {
    throw new McStatusError("MC3.0 frame is not a valid hex string");
  }
  return Buffer.from(c, "hex");
}
function decodeMc3(frameHex) {
  const raw = cleanHex(frameHex);
  if (raw.length < MC3_FRAME_MIN_LEN) {
    throw new McStatusError(`MC3.0 frame too short (${raw.length} bytes, at least ${MC3_FRAME_MIN_LEN})`);
  }
  const st = newStatus("mc3");
  st.targetTemp = decodeTargetTemp(raw[OFF_TARGET_TEMP]);
  st.speedRaw = raw[OFF_SPEED];
  st.speed = raw[OFF_SPEED] / 2;
  st.direction = raw[OFF_DIRECTION] ? "left" : "right";
  st.deviceModeRaw = raw[OFF_DEVICE_MODE];
  st.deviceMode = DEVICE_MODE[raw[OFF_DEVICE_MODE]];
  if (st.deviceMode === void 0) {
    st.problems.push(`unknown operating mode ${raw[OFF_DEVICE_MODE]}`);
  }
  const min = raw[OFF_REMAIN_MIN];
  const sec = raw[OFF_REMAIN_SEC];
  if (sec > 59) {
    st.problems.push(`seconds byte ${sec} > 59`);
  }
  st.remainingSeconds = min * 60 + sec;
  return st;
}
const isInt = (v) => typeof v === "number" && Number.isInteger(v);
const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const isBool = (v) => typeof v === "boolean";
const isStr = (v) => typeof v === "string" && v.length > 0;
function decodeExtraInfo(extraInfo) {
  let d;
  try {
    d = JSON.parse(extraInfo);
  } catch {
    throw new McStatusError("extraInfo is not JSON");
  }
  if (!d || typeof d !== "object" || Array.isArray(d)) {
    throw new McStatusError("extraInfo is not a JSON object");
  }
  const o = d;
  const st = newStatus("extraInfo");
  if (isStr(o.commandType) && o.commandType.trim()) {
    st.commandType = o.commandType.trim().toLowerCase();
  }
  if (isInt(o.cookMode)) {
    st.cookModeRaw = o.cookMode;
    st.cookMode = APP_COOK_MODE[o.cookMode];
  }
  if (isBool(o.isPreHeat)) {
    st.isPreheat = o.isPreHeat;
  }
  if (isBool(o.isScaleState)) {
    st.scaleActive = o.isScaleState;
  }
  if (isBool(o.isTurboRunningState)) {
    st.turboActive = o.isTurboRunningState;
  }
  for (const name of ["temperature", "temperatureValue"]) {
    const v = o[name];
    if (isInt(v) && v > 0) {
      st.targetTemp = v;
      break;
    }
  }
  if (isStr(o.temperatureUnit)) {
    st.tempUnit = o.temperatureUnit.toUpperCase().includes("F") ? "F" : "C";
  }
  for (const name of ["speed", "speedLevel"]) {
    const v = o[name];
    if (isInt(v) && v >= 0) {
      st.speedRaw = v;
      st.speed = v;
      break;
    }
  }
  if (isBool(o.isMotorAnti)) {
    st.direction = o.isMotorAnti ? "left" : "right";
  }
  if (isBool(o.isUpwardTimer)) {
    st.isCountdown = !o.isUpwardTimer;
  }
  const times = [
    ["remainingTime", "remainingSeconds"],
    ["runningTime", "elapsedSeconds"],
    ["totalTime", "totalSeconds"]
  ];
  for (const [name, target] of times) {
    const v = o[name];
    if (isNum(v) && v >= 0) {
      st[target] = Math.floor(v / 1e3);
    }
  }
  if (st.elapsedSeconds === void 0 && st.totalSeconds !== void 0 && st.remainingSeconds !== void 0) {
    st.elapsedSeconds = Math.max(st.totalSeconds - st.remainingSeconds, 0);
  }
  if (isInt(o.command) && o.command !== 1) {
    st.problems.push(`extraInfo command=${o.command} (app only evaluates 1)`);
  }
  if (isStr(o.recipeName)) {
    st.recipeName = o.recipeName;
  }
  if (isStr(o.recipeImage)) {
    st.recipeImage = o.recipeImage;
  }
  if (isInt(o.currentServingSizeId) && o.currentServingSizeId > 0) {
    st.servingSizeId = o.currentServingSizeId;
  }
  if (isInt(o.recipeID) && o.recipeID > 0) {
    st.recipeId = o.recipeID;
  }
  if (isInt(o.stepIndex)) {
    st.stepIndex = o.stepIndex;
  }
  if (isInt(o.totalStepIndex)) {
    st.totalStepIndex = o.totalStepIndex;
  }
  return st;
}
function merge(base, extra) {
  const b = base;
  for (const [k, v] of Object.entries(extra)) {
    if (k === "sources" || k === "problems") {
      continue;
    }
    if (b[k] === void 0 && v !== void 0) {
      b[k] = v;
    }
  }
  base.sources = [.../* @__PURE__ */ new Set([...base.sources, ...extra.sources])];
  base.problems = [.../* @__PURE__ */ new Set([...base.problems, ...extra.problems])];
  return base;
}
function decodeStatus(hexCommand, extraInfo) {
  let st = newStatus();
  if (extraInfo) {
    try {
      st = merge(st, decodeExtraInfo(extraInfo));
    } catch (err) {
      st.problems.push(`extraInfo: ${err.message}`);
    }
  }
  if (hexCommand) {
    const raw = hexCommand.trim();
    if (raw.startsWith("{") || raw.slice(0, 4).toLowerCase() === "5aa5") {
      st.problems.push("hexCommand: TLV frame (MC0.5/Compact) not supported yet");
    } else {
      try {
        st = merge(st, decodeMc3(raw));
      } catch (err) {
        st.problems.push(`hexCommand: ${err.message}`);
      }
    }
  }
  if (!st.sources.length) {
    st.problems.push("no usable source");
  }
  return st;
}
const RUNNING_STATES = /* @__PURE__ */ new Set(["start", "running", "resume", "turbo"]);
const DONE_STATES = /* @__PURE__ */ new Set(["done", "recipe_done"]);
function formatDuration(seconds) {
  if (seconds === void 0 || seconds < 0) {
    return "";
  }
  const h = Math.floor(seconds / 3600);
  const m = Math.floor(seconds % 3600 / 60);
  const s = seconds % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  APP_COOK_MODE,
  DEVICE_MODE,
  DONE_STATES,
  MC3_FRAME_MIN_LEN,
  McStatusError,
  RUNNING_STATES,
  decodeExtraInfo,
  decodeMc3,
  decodeStatus,
  decodeTargetTemp,
  formatDuration
});
//# sourceMappingURL=status.js.map
