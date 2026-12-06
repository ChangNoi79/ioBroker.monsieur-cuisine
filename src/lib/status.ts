/**
 * Decoding of the MC3.0 live status.
 *
 * Ported from ha-monsieur-cuisine (mcbridge/status.py), MIT License,
 * Copyright (c) 2026 MrVain74.
 *
 * Preferred source is `extraInfo` (JSON, times in milliseconds). The fixed
 * 38-byte MC3.0 hex frame (`AA 00 25 02 …`) only fills gaps, using the few
 * confirmed offsets. The TLV frame (`5A A5`) of the MC0.5/Compact is not
 * decoded here (planned for later).
 */

export class McStatusError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'McStatusError';
    }
}

/** Decoded live status; undefined = not reported. */
export interface LiveStatus {
    /** lower-case commandType: prepare, start, running, pause, resume, stop, done, step_done, step_stop, recipe_done … */
    commandType?: string;
    /** cookMode from extraInfo (app numbering) */
    cookModeRaw?: number;
    cookMode?: string;
    /** operating mode from frame byte 19 (device numbering) */
    deviceModeRaw?: number;
    deviceMode?: string;
    isPreheat?: boolean;
    scaleActive?: boolean;
    turboActive?: boolean;
    targetTemp?: number;
    tempUnit?: 'C' | 'F';
    speedRaw?: number;
    speed?: number;
    direction?: 'right' | 'left';
    isCountdown?: boolean;
    remainingSeconds?: number;
    elapsedSeconds?: number;
    totalSeconds?: number;
    recipeId?: number;
    recipeName?: string;
    recipeImage?: string;
    servingSizeId?: number;
    stepIndex?: number;
    totalStepIndex?: number;
    /** which sources contributed */
    sources: string[];
    /** problems noticed while decoding (for the debug log) */
    problems: string[];
}

/** cookMode in extraInfo uses the app numbering. */
export const APP_COOK_MODE: Record<number, string> = {
    1: 'turbo',
    3: 'manual',
    4: 'steam',
    5: 'roast',
    6: 'knead',
    17: 'scale',
    /** cleaning program (seen live on MC3.0, 2026-12-06) */
    122: 'clean',
};

/** Operating mode in the device numbering (frame byte 19). */
export const DEVICE_MODE: Record<number, string> = {
    0: 'off',
    1: 'manual',
    3: 'steam',
    4: 'roast',
    5: 'knead',
    6: 'keep_warm',
    7: 'clean',
    8: 'cook',
    9: 'sous_vide',
    16: 'defrost',
    101: 'scale',
};

export const MC3_FRAME_MIN_LEN = 28;
const OFF_TARGET_TEMP = 10;
const OFF_SPEED = 16;
const OFF_DIRECTION = 17;
const OFF_DEVICE_MODE = 19;
const OFF_REMAIN_MIN = 26;
const OFF_REMAIN_SEC = 27;

/** Target temperature index of the MC3.0: 0 off, 1 = 37 °C, from 2: 40 + (i−2)·5. */
export function decodeTargetTemp(index: number): number | undefined {
    if (index <= 0) {
        return undefined;
    }
    if (index === 1) {
        return 37;
    }
    return 40 + (index - 2) * 5;
}

function newStatus(source?: string): LiveStatus {
    return { sources: source ? [source] : [], problems: [] };
}

function cleanHex(hex: string): Buffer {
    let c = hex.trim().replace(/\s+/g, '');
    if (c.toLowerCase().startsWith('0x')) {
        c = c.slice(2);
    }
    if (!/^([0-9a-fA-F]{2})*$/.test(c)) {
        throw new McStatusError('MC3.0 frame is not a valid hex string');
    }
    return Buffer.from(c, 'hex');
}

/** Decodes the fixed MC3.0 frame (confirmed offsets only). */
export function decodeMc3(frameHex: string): LiveStatus {
    const raw = cleanHex(frameHex);
    if (raw.length < MC3_FRAME_MIN_LEN) {
        throw new McStatusError(`MC3.0 frame too short (${raw.length} bytes, at least ${MC3_FRAME_MIN_LEN})`);
    }
    const st = newStatus('mc3');
    st.targetTemp = decodeTargetTemp(raw[OFF_TARGET_TEMP]);
    // half steps: the raw value is twice the displayed speed
    st.speedRaw = raw[OFF_SPEED];
    st.speed = raw[OFF_SPEED] / 2;
    st.direction = raw[OFF_DIRECTION] ? 'left' : 'right';
    st.deviceModeRaw = raw[OFF_DEVICE_MODE];
    st.deviceMode = DEVICE_MODE[raw[OFF_DEVICE_MODE]];
    if (st.deviceMode === undefined) {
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

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/** Decodes `DeviceStatusResponse.extraInfo` (JSON). */
export function decodeExtraInfo(extraInfo: string): LiveStatus {
    let d: unknown;
    try {
        d = JSON.parse(extraInfo);
    } catch {
        throw new McStatusError('extraInfo is not JSON');
    }
    if (!d || typeof d !== 'object' || Array.isArray(d)) {
        throw new McStatusError('extraInfo is not a JSON object');
    }
    const o = d as Record<string, unknown>;
    const st = newStatus('extraInfo');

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
    for (const name of ['temperature', 'temperatureValue']) {
        const v = o[name];
        if (isInt(v) && v > 0) {
            st.targetTemp = v;
            break;
        }
    }
    if (isStr(o.temperatureUnit)) {
        st.tempUnit = o.temperatureUnit.toUpperCase().includes('F') ? 'F' : 'C';
    }
    // unlike the hex frame NOT a doubled value
    for (const name of ['speed', 'speedLevel']) {
        const v = o[name];
        if (isInt(v) && v >= 0) {
            st.speedRaw = v;
            st.speed = v;
            break;
        }
    }
    if (isBool(o.isMotorAnti)) {
        st.direction = o.isMotorAnti ? 'left' : 'right';
    }
    if (isBool(o.isUpwardTimer)) {
        st.isCountdown = !o.isUpwardTimer;
    }
    const times: [string, 'remainingSeconds' | 'elapsedSeconds' | 'totalSeconds'][] = [
        ['remainingTime', 'remainingSeconds'],
        ['runningTime', 'elapsedSeconds'],
        ['totalTime', 'totalSeconds'],
    ];
    for (const [name, target] of times) {
        const v = o[name];
        // 0 is meaningful here (countdown reached zero), unlike in the original
        if (isNum(v) && v >= 0) {
            st[target] = Math.floor(v / 1000);
        }
    }
    if (st.elapsedSeconds === undefined && st.totalSeconds !== undefined && st.remainingSeconds !== undefined) {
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

/** Fills empty fields of `base` from `extra` without overwriting. */
function merge(base: LiveStatus, extra: LiveStatus): LiveStatus {
    const b = base as unknown as Record<string, unknown>;
    for (const [k, v] of Object.entries(extra)) {
        if (k === 'sources' || k === 'problems') {
            continue;
        }
        if (b[k] === undefined && v !== undefined) {
            b[k] = v;
        }
    }
    base.sources = [...new Set([...base.sources, ...extra.sources])];
    base.problems = [...new Set([...base.problems, ...extra.problems])];
    return base;
}

/**
 * Builds the live status from both sources – never throws.
 * extraInfo first (structured), then the hex frame for everything still empty.
 *
 * @param hexCommand raw hex frame
 * @param extraInfo extraInfo JSON
 */
export function decodeStatus(hexCommand?: string, extraInfo?: string): LiveStatus {
    let st = newStatus();
    if (extraInfo) {
        try {
            st = merge(st, decodeExtraInfo(extraInfo));
        } catch (err) {
            st.problems.push(`extraInfo: ${(err as Error).message}`);
        }
    }
    if (hexCommand) {
        const raw = hexCommand.trim();
        if (raw.startsWith('{') || raw.slice(0, 4).toLowerCase() === '5aa5') {
            st.problems.push('hexCommand: TLV frame (MC0.5/Compact) not supported yet');
        } else {
            try {
                st = merge(st, decodeMc3(raw));
            } catch (err) {
                st.problems.push(`hexCommand: ${(err as Error).message}`);
            }
        }
    }
    if (!st.sources.length) {
        st.problems.push('no usable source');
    }
    return st;
}

/** States that mean "device is working". */
export const RUNNING_STATES = new Set(['start', 'running', 'resume', 'turbo']);
/** States that mean "the whole cooking process / recipe is done" (not step_done). */
export const DONE_STATES = new Set(['done', 'recipe_done']);

/** mm:ss (or h:mm:ss) text for seconds. */
export function formatDuration(seconds: number | undefined): string {
    if (seconds === undefined || seconds < 0) {
        return '';
    }
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    const pad = (n: number): string => String(n).padStart(2, '0');
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}
