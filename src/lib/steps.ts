/**
 * Recipe steps from the recipe data (`GET api/v2/recipes/{id}` → servingSizes[].steps[]).
 *
 * Ported from ha-monsieur-cuisine (mcbridge/steps.py), MIT License,
 * Copyright (c) 2026 MrVain74.
 *
 * Pitfalls:
 *  - The number of steps depends on the serving size.
 *  - `currentServingSizeId` matches `servingSizes[].id`, NOT `amount`.
 *  - `description` may be empty; then `name` carries the text.
 */

export type Recipe = Record<string, any>;
type Obj = Record<string, any>;

const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);

/** Serving size the steps belong to: reported one, else recipe default, else the first. */
export function chooseServingSize(recipe: Recipe, servingSizeId: number | undefined): Obj | undefined {
    const sizes = (Array.isArray(recipe?.servingSizes) ? recipe.servingSizes : []).filter(isObj);
    if (!sizes.length) {
        return undefined;
    }
    if (servingSizeId !== undefined) {
        const s = sizes.find(g => g.id === servingSizeId);
        if (s) {
            return s;
        }
    }
    if (recipe.defaultServingSizeId !== undefined && recipe.defaultServingSizeId !== null) {
        const s = sizes.find(g => g.id === recipe.defaultServingSizeId);
        if (s) {
            return s;
        }
    }
    return sizes[0];
}

/** Step list of the matching serving size. */
export function readSteps(recipe: Recipe, servingSizeId: number | undefined): Obj[] {
    const size = chooseServingSize(recipe, servingSizeId);
    return size && Array.isArray(size.steps) ? size.steps.filter(isObj) : [];
}

/** Removes HTML tags/entities and collapses whitespace. */
export function cleanText(text: string): string {
    return text
        .replace(/<br\s*\/?>/gi, ' ')
        .replace(/<\/(p|div|li)>/gi, ' ')
        .replace(/<[^>]*>/g, '')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;|&apos;/gi, "'")
        .replace(/\s+/g, ' ')
        .trim();
}

/** Text of a step – description, else name (official) or title (own recipes). */
export function stepText(step: Obj): string | undefined {
    for (const field of ['description', 'name', 'title']) {
        const v = step[field];
        if (typeof v === 'string') {
            const t = cleanText(v);
            if (t) {
                return t;
            }
        }
    }
    return undefined;
}

/** Finds the step for the 1-based stepIndex: `step`, then `order` (0-based), then position. */
export function findStep(steps: Obj[], stepIndex: number | undefined): Obj | undefined {
    if (!stepIndex || !steps.length) {
        return undefined;
    }
    return (
        steps.find(s => s.step === stepIndex) ??
        steps.find(s => s.order === stepIndex - 1) ??
        (stepIndex >= 1 && stepIndex <= steps.length ? steps[stepIndex - 1] : undefined)
    );
}

export interface StepInfo {
    totalSteps?: number;
    text?: string;
    name?: string;
    servingSize?: number;
}

/**
 * Everything the recipe states need.
 *
 * @param recipe loaded recipe or undefined
 * @param servingSizeId reported serving size id
 * @param stepIndex reported 1-based step
 */
export function stepInfo(
    recipe: Recipe | undefined,
    servingSizeId: number | undefined,
    stepIndex: number | undefined,
): StepInfo {
    if (!recipe) {
        return {};
    }
    const info: StepInfo = {};
    const size = chooseServingSize(recipe, servingSizeId);
    if (size && typeof size.amount === 'number') {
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
    for (const field of ['name', 'title']) {
        if (typeof step[field] === 'string' && cleanText(step[field])) {
            info.name = cleanText(step[field]);
            break;
        }
    }
    return info;
}
