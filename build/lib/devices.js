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
var devices_exports = {};
__export(devices_exports, {
  COMPACT_FINISH_MAX_REMAINING_S: () => COMPACT_FINISH_MAX_REMAINING_S,
  LATE_RUNNING_WINDOW_MS: () => LATE_RUNNING_WINDOW_MS,
  MAX_LATE_MS: () => MAX_LATE_MS,
  deviceKey: () => deviceKey,
  isStale: () => isStale,
  newDeviceContext: () => newDeviceContext,
  updateFlags: () => updateFlags
});
module.exports = __toCommonJS(devices_exports);
var import_node_crypto = require("node:crypto");
var import_status = require("./status");
function deviceKey(model, deviceId) {
  const m = (model || "MC").replace(/[^A-Za-z0-9-]/g, "_");
  const h = (0, import_node_crypto.createHash)("sha256").update(deviceId || "unknown").digest("hex").slice(0, 6);
  return `${m}_${h}`;
}
const COMPACT_FINISH_MAX_REMAINING_S = 15;
const MAX_LATE_MS = 5 * 6e4;
const LATE_RUNNING_WINDOW_MS = 3e4;
function isStale(ctx, st, now = Date.now()) {
  var _a;
  if (st.deviceTime !== void 0 && ctx.lastDeviceTime !== void 0) {
    const behind = ctx.lastDeviceTime - st.deviceTime;
    if (behind > 0 && behind <= MAX_LATE_MS) {
      return true;
    }
    if (behind > MAX_LATE_MS) {
      ctx.lastDeviceTime = st.deviceTime;
      return false;
    }
  } else if (st.commandType === "running" && (import_status.DONE_STATES.has(ctx.lastState) || ctx.lastState === "step_done") && ctx.lastEndAt !== void 0 && now - ctx.lastEndAt < LATE_RUNNING_WINDOW_MS) {
    return true;
  }
  if (st.deviceTime !== void 0) {
    ctx.lastDeviceTime = Math.max(st.deviceTime, (_a = ctx.lastDeviceTime) != null ? _a : 0);
  }
  return false;
}
function newDeviceContext(key, model) {
  return { key, model, lastState: "" };
}
function updateFlags(ctx, st, now = Date.now()) {
  var _a;
  const state = (_a = st.commandType) != null ? _a : "";
  const out = {};
  const compact = (0, import_status.isCompact)(ctx.model);
  if (state && state !== ctx.lastState) {
    if (import_status.DONE_STATES.has(state)) {
      out.finished = true;
    } else if (import_status.RUNNING_STATES.has(state)) {
      out.finished = false;
    } else if (compact && state === "prepare" && import_status.RUNNING_STATES.has(ctx.lastState) && ctx.lastRunningRemaining !== void 0 && ctx.lastRunningRemaining <= COMPACT_FINISH_MAX_REMAINING_S) {
      out.finished = true;
    }
    if (state === "step_done") {
      out.stepFinished = true;
    } else if (import_status.RUNNING_STATES.has(state) || state === "prepare" || import_status.DONE_STATES.has(state)) {
      out.stepFinished = false;
    }
    if (import_status.DONE_STATES.has(state) || state === "step_done") {
      ctx.lastEndAt = now;
    }
    ctx.lastState = state;
  }
  if (import_status.RUNNING_STATES.has(state)) {
    ctx.lastRunningRemaining = st.isCountdown !== false ? st.remainingSeconds : void 0;
  } else {
    ctx.lastRunningRemaining = void 0;
  }
  ctx.lastStatus = st;
  return out;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  COMPACT_FINISH_MAX_REMAINING_S,
  LATE_RUNNING_WINDOW_MS,
  MAX_LATE_MS,
  deviceKey,
  isStale,
  newDeviceContext,
  updateFlags
});
//# sourceMappingURL=devices.js.map
