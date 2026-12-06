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
  deviceKey: () => deviceKey,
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
function newDeviceContext(key, model) {
  return { key, model, lastState: "" };
}
function updateFlags(ctx, st) {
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
  deviceKey,
  newDeviceContext,
  updateFlags
});
//# sourceMappingURL=devices.js.map
