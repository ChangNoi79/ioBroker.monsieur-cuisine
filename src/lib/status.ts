/**
 * Decoding of the MC3.0 live status.
 *
 * Ported from ha-monsieur-cuisine (mcbridge/status.py), MIT License,
 * Copyright (c) 2026 MrVain74.
 *
 * Preferred source is `extraInfo` (JSON, times in milliseconds). The fixed
 * 38-byte MC3.0 hex frame (`AA 00 25 02 …`) only fills gaps, using the few
 * confirmed offsets. The TLV frame (`5A A5`, inside `hexCommand.main`) of the
 * MC0.5/Compact is decoded tag by tag (decodeTlv). For the Compact the state and
 * the speed are taken from the TLV frame (see decodeStatus) – based on
 * ha-monsieur-cuisine PR 7 by giuseppe-falco (MIT).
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
    /** extraInfo.timeStamp: device time of the message in ms (to drop late, older messages) */
    deviceTime?: number;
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
    // The Smart sends runningTime = remainingTime while counting down (seen live 06.12.2026),
    // so for a countdown the elapsed time is always total minus remaining.
    const countdownWithTotal = st.isCountdown === true && !!st.totalSeconds && st.remainingSeconds !== undefined;
    if (
        countdownWithTotal ||
        (st.elapsedSeconds === undefined && st.totalSeconds !== undefined && st.remainingSeconds !== undefined)
    ) {
        st.elapsedSeconds = Math.max(st.totalSeconds! - st.remainingSeconds!, 0);
    }
    if (isNum(o.timeStamp) && o.timeStamp > 0) {
        st.deviceTime = o.timeStamp;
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

// --- TLV frame (MC0.5/Compact) ---------------------------------------------------
// Frame: 5A A5 | checksum | opcode (0x40 = command ack, no status) | seq | payload length (2 B LE)
// | tag count | payload. TLV: tag 2 B LE, length 1 B, value. Never use fixed offsets.

const TAG_MODE = 0x0200;
const TAG_SET_TIME = 0x0201;
const TAG_MONITOR = 0x0202;
const TAG_TEMPERATURE = 0x0203;
const TAG_STATE = 0x0205;
const TAG_TICK_TIME = 0x0211;
const OPCODE_COMMAND_ACK = 0x40;

/** Operating mode in TLV tag 0x0200. */
export const TLV_MODE: Record<number, string> = {
    1: 'manual',
    2: 'knead',
    3: 'steam',
    4: 'roast',
    5: 'scale',
    6: 'turbo',
};

/** Device state in TLV tag 0x0205 → commandType. */
export const TLV_STATE: Record<number, string> = {
    0: 'prepare',
    1: 'pause',
    2: 'running',
    4: 'done',
    5: 'stop',
    6: 'running',
    7: 'turbo',
    8: 'scale',
};
const TLV_STATE_PREHEAT = 6;

const le = (b: Buffer): number => b.reduceRight((acc, byte) => acc * 256 + byte, 0);

/**
 * Splits a TLV payload into {tag: value}; a cut-off last entry is ignored.
 *
 * @param payload TLV bytes
 */
export function parseTlv(payload: Buffer): Map<number, Buffer> {
    const out = new Map<number, Buffer>();
    let i = 0;
    while (i + 3 <= payload.length) {
        const tag = payload[i] | (payload[i + 1] << 8);
        const end = i + 3 + payload[i + 2];
        if (end > payload.length) {
            break;
        }
        out.set(tag, payload.subarray(i + 3, end));
        i = end;
    }
    return out;
}

/**
 * Gets the TLV frame from hexCommand: JSON `{main, footer}` (only main, footer stays private) or plain 5AA5… hex.
 *
 * @param hexCommand raw hexCommand
 */
export function extractMain(hexCommand: string): string | undefined {
    const raw = hexCommand.trim();
    if (raw.startsWith('{')) {
        try {
            const main = (JSON.parse(raw) as { main?: unknown }).main;
            return typeof main === 'string' && main ? main : undefined;
        } catch {
            return undefined;
        }
    }
    return raw.slice(0, 4).toLowerCase() === '5aa5' ? raw : undefined;
}

/**
 * Decodes a TLV status frame (main). Speed is reported raw (halving is decided by the caller).
 *
 * @param mainHex hex string starting with 5AA5
 */
export function decodeTlv(mainHex: string): LiveStatus & { tlvStateRaw?: number } {
    const c = mainHex.trim().replace(/\s+/g, '');
    if (!/^([0-9a-fA-F]{2})*$/.test(c)) {
        throw new McStatusError('TLV frame is not a valid hex string');
    }
    const raw = Buffer.from(c, 'hex');
    if (raw.length < 8) {
        throw new McStatusError('TLV frame too short');
    }
    if (raw[0] !== 0x5a || raw[1] !== 0xa5) {
        throw new McStatusError('TLV frame does not start with 5AA5');
    }
    const st: LiveStatus & { tlvStateRaw?: number } = newStatus('tlv');
    if (raw[3] === OPCODE_COMMAND_ACK) {
        return st;
    }
    const len = raw[5] | (raw[6] << 8);
    const tags = parseTlv(len ? raw.subarray(8, 8 + len) : raw.subarray(8));

    let v = tags.get(TAG_MODE);
    if (v && v.length >= 1) {
        st.deviceModeRaw = v[0];
        st.deviceMode = TLV_MODE[v[0]];
        if (v.length >= 5) {
            const rid = le(v.subarray(1, 5));
            if (rid !== 0xffffffff && rid > 0) {
                st.recipeId = rid;
            }
        }
        if (v.length >= 6 && v[5] > 0) {
            st.stepIndex = v[5];
        }
        if (v.length >= 7 && v[6] !== 0xff && v[6] > 0) {
            st.totalStepIndex = v[6];
        }
    }
    v = tags.get(TAG_STATE);
    if (v && v.length >= 1) {
        st.tlvStateRaw = v[0];
        st.commandType = TLV_STATE[v[0]];
        st.isPreheat = v[0] === TLV_STATE_PREHEAT;
        if (st.commandType === undefined) {
            st.problems.push(`unknown TLV state ${v[0]}`);
        }
    }
    v = tags.get(TAG_TEMPERATURE);
    if (v && v.length >= 3) {
        const t = le(v.subarray(1, 3));
        if (t > 0) {
            st.targetTemp = t;
        }
    }
    v = tags.get(TAG_MONITOR);
    if (v && v.length >= 2) {
        st.direction = v[0] === 1 ? 'left' : 'right';
        st.speedRaw = v[1];
        st.speed = v[1];
    }
    v = tags.get(TAG_TICK_TIME);
    if (v && v.length >= 3) {
        const tick = le(v.subarray(0, 2));
        st.isCountdown = v[2] === 0;
        if (st.isCountdown) {
            st.remainingSeconds = tick;
        } else {
            st.elapsedSeconds = tick;
        }
    }
    v = tags.get(TAG_SET_TIME);
    if (v && v.length >= 2) {
        st.totalSeconds = le(v.subarray(0, 2));
    }
    if (st.elapsedSeconds === undefined && st.totalSeconds !== undefined && st.remainingSeconds !== undefined) {
        st.elapsedSeconds = Math.max(st.totalSeconds - st.remainingSeconds, 0);
    }
    return st;
}

/** Models whose live status is decoded. */
export const LIVE_MODELS = ['MC3.0', 'MC0.5'];

/**
 * True for the Compact (MC0.5).
 *
 * @param model deviceModel
 */
export function isCompact(model?: string): boolean {
    return !!model && model.includes('MC0.5');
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
 * @param model deviceModel (MC0.5 takes state and speed from the TLV frame)
 */
export function decodeStatus(hexCommand?: string, extraInfo?: string, model?: string): LiveStatus {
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
        const main = extractMain(raw);
        try {
            if (main) {
                const tlv = decodeTlv(main);
                if (isCompact(model)) {
                    // Compact: extraInfo only carries the last command (stays START after the end);
                    // the state comes from the frame. Speed is the plain level there.
                    if (tlv.commandType !== undefined) {
                        st.commandType = tlv.commandType;
                    }
                    if (tlv.speed !== undefined) {
                        st.speed = tlv.speed;
                        st.speedRaw = tlv.speedRaw;
                    }
                    for (const k of ['remainingSeconds', 'totalSeconds', 'elapsedSeconds', 'isCountdown'] as const) {
                        if (tlv[k] !== undefined) {
                            (st as any)[k] = tlv[k];
                        }
                    }
                } else if (tlv.speedRaw !== undefined) {
                    // unknown models: halved like in the original until confirmed
                    tlv.speed = tlv.speedRaw / 2;
                }
                delete tlv.tlvStateRaw;
                st = merge(st, tlv);
            } else if (raw.startsWith('{') || raw.slice(0, 4).toLowerCase() === '5aa5') {
                st.problems.push('hexCommand: no TLV main frame');
            } else {
                st = merge(st, decodeMc3(raw));
            }
        } catch (err) {
            st.problems.push(`hexCommand: ${(err as Error).message}`);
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
