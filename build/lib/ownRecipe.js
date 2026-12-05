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
var ownRecipe_exports = {};
__export(ownRecipe_exports, {
  DEVICE_MC_SMART: () => DEVICE_MC_SMART,
  LIMITS: () => LIMITS,
  OwnRecipeError: () => OwnRecipeError,
  STATUS_DRAFT: () => STATUS_DRAFT,
  buildRecipePayload: () => buildRecipePayload,
  describeSetting: () => describeSetting,
  previewRecipe: () => previewRecipe,
  validateOwnRecipe: () => validateOwnRecipe
});
module.exports = __toCommonJS(ownRecipe_exports);
const DEVICE_MC_SMART = 13;
const STATUS_DRAFT = "draft";
const COMPLEXITY_MEDIUM = 99;
const NUTRIENT_UNITS = { calories: "kCal", protein: "g", carbohydrate: "g", fat: "g" };
const LIMITS = {
  title: 80,
  description: 240,
  stepDescription: 240,
  temperature: 130,
  speed: 10,
  /** 99:59 min – longest time of the manual mode */
  timeS: 99 * 60 + 59
};
class OwnRecipeError extends Error {
  constructor(problems) {
    super(`Invalid recipe: ${problems.join("; ")}`);
    this.problems = problems;
    this.name = "OwnRecipeError";
  }
}
const isNum = (v) => typeof v === "number" && Number.isFinite(v);
function validateOwnRecipe(input) {
  var _a;
  const p = [];
  const r = input;
  if (!r || typeof r !== "object") {
    throw new OwnRecipeError(["recipe must be an object"]);
  }
  if (typeof r.title !== "string" || !r.title.trim()) {
    p.push("title missing");
  } else if (r.title.length > LIMITS.title) {
    p.push(`title longer than ${LIMITS.title} characters`);
  }
  if (r.description !== void 0 && typeof r.description !== "string") {
    p.push("description must be text");
  }
  if (r.nutrientsPerServing !== void 0) {
    const n = r.nutrientsPerServing;
    if (!n || typeof n !== "object") {
      p.push("nutrientsPerServing must be an object");
    } else {
      for (const [k, v] of Object.entries(n)) {
        if (!(k in NUTRIENT_UNITS)) {
          p.push(`nutrient ${k} unknown (calories, protein, carbohydrate, fat)`);
        } else if (!isNum(v) || v < 0) {
          p.push(`nutrient ${k} must be a number >= 0`);
        }
      }
    }
  }
  if (r.servings !== void 0 && !(isNum(r.servings) && r.servings > 0)) {
    p.push("servings must be a positive number");
  }
  const groups = (_a = r.groups) != null ? _a : r.ingredients ? [{ name: "Zutaten", ingredients: r.ingredients }] : [];
  if (!Array.isArray(groups)) {
    p.push("groups must be a list");
  } else {
    groups.forEach((g, gi) => {
      if (!g || !Array.isArray(g.ingredients)) {
        p.push(`ingredient group ${gi + 1}: ingredients missing`);
        return;
      }
      g.ingredients.forEach((i, ii) => {
        if (!i || typeof i.name !== "string" || !i.name.trim()) {
          p.push(`ingredient ${ii + 1} in group ${gi + 1}: name missing`);
        }
      });
    });
  }
  if (!Array.isArray(r.steps) || !r.steps.length) {
    p.push("at least one step needed");
  } else {
    r.steps.forEach((s, n) => {
      var _a2;
      const at = `step ${n + 1}`;
      if (!s || typeof s.title !== "string" || !s.title.trim()) {
        p.push(`${at}: title missing`);
        return;
      }
      if (s.description !== void 0 && typeof s.description !== "string") {
        p.push(`${at}: description must be text`);
      } else if (((_a2 = s.description) != null ? _a2 : "").length > LIMITS.stepDescription) {
        p.push(`${at}: description longer than ${LIMITS.stepDescription} characters`);
      }
      const st = s.setting;
      if (st === void 0) {
        return;
      }
      if (!st || typeof st !== "object") {
        p.push(`${at}: setting must be an object`);
      } else if ("weight" in st) {
        if (!isNum(st.weight) || st.weight <= 0) {
          p.push(`${at}: weight must be a positive number (g)`);
        }
      } else {
        if (!isNum(st.time) || st.time <= 0 || st.time > LIMITS.timeS) {
          p.push(`${at}: time must be 1\u2013${LIMITS.timeS} seconds`);
        }
        if (!isNum(st.speed) || st.speed < 0 || st.speed > LIMITS.speed) {
          p.push(`${at}: speed must be 0\u2013${LIMITS.speed}`);
        }
        if (st.temperature !== void 0 && (!isNum(st.temperature) || st.temperature < 0 || st.temperature > LIMITS.temperature)) {
          p.push(`${at}: temperature must be 0\u2013${LIMITS.temperature} \xB0C`);
        }
        if (st.reverse !== void 0 && typeof st.reverse !== "boolean") {
          p.push(`${at}: reverse must be true or false`);
        }
      }
    });
  }
  if (p.length) {
    throw new OwnRecipeError(p);
  }
  return r;
}
function stepPayload(s) {
  var _a, _b;
  const out = {
    id: null,
    title: s.title.trim(),
    description: ((_a = s.description) != null ? _a : "").trim(),
    ingredients: []
  };
  const st = s.setting;
  if (!st) {
    return out;
  }
  const deviceSettings = "weight" in st ? [{ order: 0, weight: Math.round(st.weight) }] : [
    {
      order: 0,
      temperature: Math.round((_b = st.temperature) != null ? _b : 0),
      speed: st.speed,
      time: Math.round(st.time),
      clockwise: !st.reverse
    }
  ];
  out.mode = { type: "weight" in st ? "scale" : "customized", modeSetting: null, deviceSettings };
  return out;
}
function buildRecipePayload(input, language = "de-DE") {
  var _a, _b, _c, _d, _e, _f, _g, _h;
  const r = validateOwnRecipe(input);
  const groups = (_b = r.groups) != null ? _b : [{ name: "Zutaten", ingredients: (_a = r.ingredients) != null ? _a : [] }];
  return {
    status: STATUS_DRAFT,
    source: "member",
    languageLocale: language,
    deviceTypeIds: [DEVICE_MC_SMART],
    title: r.title.trim(),
    description: ((_c = r.description) != null ? _c : "").slice(0, LIMITS.description),
    complexityId: COMPLEXITY_MEDIUM,
    allowSocialSharing: false,
    categoryIds: [],
    nutrients: Object.entries((_d = r.nutrientsPerServing) != null ? _d : {}).filter(([k, v]) => k in NUTRIENT_UNITS && isNum(v)).map(([k, v]) => ({ name: k, unit: NUTRIENT_UNITS[k], amount: v })),
    servingSizes: [
      {
        id: null,
        isDefault: true,
        amount: (_e = r.servings) != null ? _e : 4,
        unit: (_f = r.servingUnit) != null ? _f : "Portionen",
        instruction: "",
        preparationTime: (_g = r.preparationMin) != null ? _g : 0,
        readyInTime: (_h = r.readyInMin) != null ? _h : 0,
        ingredientGroups: groups.map((g, gi) => ({
          id: null,
          name: g.name || "Zutaten",
          isDefault: gi === 0,
          ingredients: g.ingredients.map((i, n) => {
            var _a2, _b2;
            return {
              id: null,
              name: i.name.trim(),
              amount: String((_a2 = i.amount) != null ? _a2 : ""),
              unit: (_b2 = i.unit) != null ? _b2 : "",
              systemIngredientId: null,
              order: n,
              ingredientGroupId: null,
              iconUrl: null
            };
          })
        })),
        steps: r.steps.map(stepPayload)
      }
    ]
  };
}
function describeSetting(st) {
  if ("weight" in st) {
    return `Waage ${st.weight} g`;
  }
  const m = Math.floor(st.time / 60);
  const s = st.time % 60;
  const parts = [m && s ? `${m} Min. ${s} Sek.` : m ? `${m} Min.` : `${s} Sek.`];
  if (st.temperature) {
    parts.push(`${st.temperature} \xB0C`);
  }
  parts.push(`Stufe ${st.speed}`);
  if (st.reverse) {
    parts.push("Linkslauf");
  }
  return parts.join(" / ");
}
function previewRecipe(input) {
  var _a, _b, _c, _d;
  const r = validateOwnRecipe(input);
  const lines = [`# ${r.title}`];
  if (r.description) {
    lines.push(r.description);
  }
  lines.push("", `${(_a = r.servings) != null ? _a : 4} ${(_b = r.servingUnit) != null ? _b : "Portionen"}`, "");
  for (const g of (_d = r.groups) != null ? _d : [{ name: "Zutaten", ingredients: (_c = r.ingredients) != null ? _c : [] }]) {
    lines.push(`## ${g.name}`);
    for (const i of g.ingredients) {
      lines.push(`- ${[i.amount, i.unit, i.name].filter((x) => x !== void 0 && x !== "").join(" ")}`);
    }
    lines.push("");
  }
  lines.push("## Schritte");
  r.steps.forEach((s, n) => {
    lines.push(`${n + 1}. ${s.title}${s.setting ? `  [${describeSetting(s.setting)}]` : ""}`);
    if (s.description) {
      lines.push(`   ${s.description}`);
    }
  });
  return lines.join("\n");
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  DEVICE_MC_SMART,
  LIMITS,
  OwnRecipeError,
  STATUS_DRAFT,
  buildRecipePayload,
  describeSetting,
  previewRecipe,
  validateOwnRecipe
});
//# sourceMappingURL=ownRecipe.js.map
