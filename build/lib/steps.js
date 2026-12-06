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
var steps_exports = {};
__export(steps_exports, {
  chooseServingSize: () => chooseServingSize,
  cleanText: () => cleanText,
  findStep: () => findStep,
  readSteps: () => readSteps,
  stepInfo: () => stepInfo,
  stepText: () => stepText
});
module.exports = __toCommonJS(steps_exports);
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
function chooseServingSize(recipe, servingSizeId) {
  const sizes = (Array.isArray(recipe == null ? void 0 : recipe.servingSizes) ? recipe.servingSizes : []).filter(isObj);
  if (!sizes.length) {
    return void 0;
  }
  if (servingSizeId !== void 0) {
    const s = sizes.find((g) => g.id === servingSizeId);
    if (s) {
      return s;
    }
  }
  if (recipe.defaultServingSizeId !== void 0 && recipe.defaultServingSizeId !== null) {
    const s = sizes.find((g) => g.id === recipe.defaultServingSizeId);
    if (s) {
      return s;
    }
  }
  return sizes[0];
}
function readSteps(recipe, servingSizeId) {
  const size = chooseServingSize(recipe, servingSizeId);
  return size && Array.isArray(size.steps) ? size.steps.filter(isObj) : [];
}
function cleanText(text) {
  return text.replace(/<br\s*\/?>/gi, " ").replace(/<\/(p|div|li)>/gi, " ").replace(/<[^>]*>/g, "").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/\s+/g, " ").trim();
}
function stepText(step) {
  for (const field of ["description", "name", "title"]) {
    const v = step[field];
    if (typeof v === "string") {
      const t = cleanText(v);
      if (t) {
        return t;
      }
    }
  }
  return void 0;
}
function findStep(steps, stepIndex) {
  var _a, _b;
  if (!stepIndex || !steps.length) {
    return void 0;
  }
  return (_b = (_a = steps.find((s) => s.step === stepIndex)) != null ? _a : steps.find((s) => s.order === stepIndex - 1)) != null ? _b : stepIndex >= 1 && stepIndex <= steps.length ? steps[stepIndex - 1] : void 0;
}
function stepInfo(recipe, servingSizeId, stepIndex) {
  if (!recipe) {
    return {};
  }
  const info = {};
  const size = chooseServingSize(recipe, servingSizeId);
  if (size && typeof size.amount === "number") {
    info.servingSize = size.amount;
  }
  const steps = readSteps(recipe, servingSizeId);
  if (steps.length) {
    info.totalSteps = steps.length;
  }
  const step = findStep(steps, stepIndex);
  if (!step) {
    return info;
  }
  info.text = stepText(step);
  for (const field of ["name", "title"]) {
    if (typeof step[field] === "string" && cleanText(step[field])) {
      info.name = cleanText(step[field]);
      break;
    }
  }
  return info;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  chooseServingSize,
  cleanText,
  findStep,
  readSteps,
  stepInfo,
  stepText
});
//# sourceMappingURL=steps.js.map
