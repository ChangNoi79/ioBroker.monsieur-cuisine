/**
 * Own recipes: simple input format → body for `POST api/v3/auth/user/recipes/`.
 *
 * Write format ported from ha-monsieur-cuisine (mcbridge/payload.py, mcbridge/models.py),
 * MIT License, Copyright (c) 2026 MrVain74. Verified there against the website editor.
 *
 * New recipes are created as draft. To show up on the appliance a recipe must be set to
 * "private", which the server only accepts with a recipe image (upload via the website).
 */

/** Device type id of the Monsieur Cuisine Smart ("MC3.0"). */
export const DEVICE_MC_SMART = 13;
export const STATUS_DRAFT = 'draft';
const COMPLEXITY_MEDIUM = 99;
const NUTRIENT_UNITS: Record<string, string> = { calories: 'kCal', protein: 'g', carbohydrate: 'g', fat: 'g' };

export const LIMITS = {
    title: 80,
    description: 240,
    stepDescription: 240,
    temperature: 130,
    speed: 10,
    /** 99:59 min – longest time of the manual mode */
    timeS: 99 * 60 + 59,
} as const;

/** Machine setting of a step: manual cooking or scale. */
export type StepSetting =
    | {
          /** seconds */
          time: number;
          /** °C, 0 = no heating */
          temperature?: number;
          /** 0–10 */
          speed: number;
          /** reverse (counter-clockwise) rotation, gentle for whole pieces */
          reverse?: boolean;
      }
    | { weight: number };

export interface OwnStep {
    title: string;
    description?: string;
    setting?: StepSetting;
}

export interface OwnIngredient {
    name: string;
    amount?: string | number;
    unit?: string;
}

export interface OwnIngredientGroup {
    name: string;
    ingredients: OwnIngredient[];
}

export interface OwnRecipe {
    title: string;
    description?: string;
    servings?: number;
    servingUnit?: string;
    preparationMin?: number;
    readyInMin?: number;
    /** per serving: kcal, protein/carbohydrate/fat in g */
    nutrientsPerServing?: {
        calories?: number;
        protein?: number;
        carbohydrate?: number;
        fat?: number;
    };
    /** either flat ingredients or groups */
    ingredients?: OwnIngredient[];
    groups?: OwnIngredientGroup[];
    steps: OwnStep[];
}

/** Recipe did not pass the checks; `problems` lists every issue. */
export class OwnRecipeError extends Error {
    constructor(public readonly problems: string[]) {
        super(`Invalid recipe: ${problems.join('; ')}`);
        this.name = 'OwnRecipeError';
    }
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Checks a recipe (also untrusted JSON from scripts or a chat); throws OwnRecipeError.
 *
 * @param input recipe in the simple format
 */
export function validateOwnRecipe(input: unknown): OwnRecipe {
    const p: string[] = [];
    const r = input as OwnRecipe;
    if (!r || typeof r !== 'object') {
        throw new OwnRecipeError(['recipe must be an object']);
    }
    if (typeof r.title !== 'string' || !r.title.trim()) {
        p.push('title missing');
    } else if (r.title.length > LIMITS.title) {
        p.push(`title longer than ${LIMITS.title} characters`);
    }
    if (r.description !== undefined && typeof r.description !== 'string') {
        p.push('description must be text');
    }
    if (r.nutrientsPerServing !== undefined) {
        const n = r.nutrientsPerServing as Record<string, unknown>;
        if (!n || typeof n !== 'object') {
            p.push('nutrientsPerServing must be an object');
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
    if (r.servings !== undefined && !(isNum(r.servings) && r.servings > 0)) {
        p.push('servings must be a positive number');
    }
    const groups = r.groups ?? (r.ingredients ? [{ name: 'Zutaten', ingredients: r.ingredients }] : []);
    if (!Array.isArray(groups)) {
        p.push('groups must be a list');
    } else {
        groups.forEach((g, gi) => {
            if (!g || !Array.isArray(g.ingredients)) {
                p.push(`ingredient group ${gi + 1}: ingredients missing`);
                return;
            }
            g.ingredients.forEach((i, ii) => {
                if (!i || typeof i.name !== 'string' || !i.name.trim()) {
                    p.push(`ingredient ${ii + 1} in group ${gi + 1}: name missing`);
                }
            });
        });
    }
    if (!Array.isArray(r.steps) || !r.steps.length) {
        p.push('at least one step needed');
    } else {
        r.steps.forEach((s, n) => {
            const at = `step ${n + 1}`;
            if (!s || typeof s.title !== 'string' || !s.title.trim()) {
                p.push(`${at}: title missing`);
                return;
            }
            if (s.description !== undefined && typeof s.description !== 'string') {
                p.push(`${at}: description must be text`);
            } else if ((s.description ?? '').length > LIMITS.stepDescription) {
                p.push(`${at}: description longer than ${LIMITS.stepDescription} characters`);
            }
            const st = s.setting as any;
            if (st === undefined) {
                return;
            }
            if (!st || typeof st !== 'object') {
                p.push(`${at}: setting must be an object`);
            } else if ('weight' in st) {
                if (!isNum(st.weight) || st.weight <= 0) {
                    p.push(`${at}: weight must be a positive number (g)`);
                }
            } else {
                if (!isNum(st.time) || st.time <= 0 || st.time > LIMITS.timeS) {
                    p.push(`${at}: time must be 1–${LIMITS.timeS} seconds`);
                }
                if (!isNum(st.speed) || st.speed < 0 || st.speed > LIMITS.speed) {
                    p.push(`${at}: speed must be 0–${LIMITS.speed}`);
                }
                if (
                    st.temperature !== undefined &&
                    (!isNum(st.temperature) || st.temperature < 0 || st.temperature > LIMITS.temperature)
                ) {
                    p.push(`${at}: temperature must be 0–${LIMITS.temperature} °C`);
                }
                if (st.reverse !== undefined && typeof st.reverse !== 'boolean') {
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

function stepPayload(s: OwnStep): Record<string, unknown> {
    const out: Record<string, unknown> = {
        id: null,
        title: s.title.trim(),
        description: (s.description ?? '').trim(),
        ingredients: [],
    };
    const st = s.setting;
    if (!st) {
        return out;
    }
    const deviceSettings =
        'weight' in st
            ? [{ order: 0, weight: Math.round(st.weight) }]
            : [
                  {
                      order: 0,
                      temperature: Math.round(st.temperature ?? 0),
                      speed: st.speed,
                      time: Math.round(st.time),
                      clockwise: !st.reverse,
                  },
              ];
    out.mode = { type: 'weight' in st ? 'scale' : 'customized', modeSetting: null, deviceSettings };
    return out;
}

/**
 * Body for POST api/v3/auth/user/recipes/ (always a draft).
 *
 * @param input recipe in the simple format (validated here)
 * @param language recipe language, e.g. de-DE
 */
export function buildRecipePayload(input: unknown, language = 'de-DE'): Record<string, unknown> {
    const r = validateOwnRecipe(input);
    const groups = r.groups ?? [{ name: 'Zutaten', ingredients: r.ingredients ?? [] }];
    return {
        status: STATUS_DRAFT,
        source: 'member',
        languageLocale: language,
        deviceTypeIds: [DEVICE_MC_SMART],
        title: r.title.trim(),
        description: (r.description ?? '').slice(0, LIMITS.description),
        complexityId: COMPLEXITY_MEDIUM,
        allowSocialSharing: false,
        categoryIds: [],
        nutrients: Object.entries(r.nutrientsPerServing ?? {})
            .filter(([k, v]) => k in NUTRIENT_UNITS && isNum(v))
            .map(([k, v]) => ({ name: k, unit: NUTRIENT_UNITS[k], amount: v })),
        servingSizes: [
            {
                id: null,
                isDefault: true,
                amount: r.servings ?? 4,
                unit: r.servingUnit ?? 'Portionen',
                instruction: '',
                preparationTime: r.preparationMin ?? 0,
                readyInTime: r.readyInMin ?? 0,
                ingredientGroups: groups.map((g, gi) => ({
                    id: null,
                    name: g.name || 'Zutaten',
                    isDefault: gi === 0,
                    ingredients: g.ingredients.map((i, n) => ({
                        id: null,
                        name: i.name.trim(),
                        amount: String(i.amount ?? ''),
                        unit: i.unit ?? '',
                        systemIngredientId: null,
                        order: n,
                        ingredientGroupId: null,
                        iconUrl: null,
                    })),
                })),
                steps: r.steps.map(stepPayload),
            },
        ],
    };
}

/**
 * Human readable setting, e.g. "6 Min. / 100 °C / Stufe 1 / Linkslauf".
 *
 * @param st step setting
 */
export function describeSetting(st: StepSetting): string {
    if ('weight' in st) {
        return `Waage ${st.weight} g`;
    }
    const m = Math.floor(st.time / 60);
    const s = st.time % 60;
    const parts = [m && s ? `${m} Min. ${s} Sek.` : m ? `${m} Min.` : `${s} Sek.`];
    if (st.temperature) {
        parts.push(`${st.temperature} °C`);
    }
    parts.push(`Stufe ${st.speed}`);
    if (st.reverse) {
        parts.push('Linkslauf');
    }
    return parts.join(' / ');
}

/**
 * Readable preview (German) of a recipe, validated.
 *
 * @param input recipe in the simple format
 */
export function previewRecipe(input: unknown): string {
    const r = validateOwnRecipe(input);
    const lines = [`# ${r.title}`];
    if (r.description) {
        lines.push(r.description);
    }
    lines.push('', `${r.servings ?? 4} ${r.servingUnit ?? 'Portionen'}`, '');
    for (const g of r.groups ?? [{ name: 'Zutaten', ingredients: r.ingredients ?? [] }]) {
        lines.push(`## ${g.name}`);
        for (const i of g.ingredients) {
            lines.push(`- ${[i.amount, i.unit, i.name].filter(x => x !== undefined && x !== '').join(' ')}`);
        }
        lines.push('');
    }
    lines.push('## Schritte');
    r.steps.forEach((s, n) => {
        lines.push(`${n + 1}. ${s.title}${s.setting ? `  [${describeSetting(s.setting)}]` : ''}`);
        if (s.description) {
            lines.push(`   ${s.description}`);
        }
    });
    return lines.join('\n');
}
