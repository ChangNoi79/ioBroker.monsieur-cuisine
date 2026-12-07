/**
 * Guided diagnosis for other Monsieur Cuisine models.
 *
 * The user runs a short, fixed program (water only) and clicks "next" after every step.
 * All live frames are recorded with a step marker and anonymized, so the file can be shared
 * publicly to teach the adapter a new model. Nothing is sent anywhere by the adapter.
 */

import type { DeviceStatus } from './grpc';

export const DIAG_FORMAT = 'mc-diagnosis-1';
export const DIAG_MAX_FRAMES = 5000;
export const DIAG_MAX_MS = 30 * 60_000;

export interface DiagStep {
    id: string;
    de: string;
    en: string;
}

/** The test program. */
export const DIAG_STEPS: DiagStep[] = [
    {
        id: 'idle',
        de: 'Gerät einschalten und warten, bis es verbunden ist (etwa 1 Minute nichts tun).',
        en: 'Switch the appliance on and wait until it is connected (do nothing for about 1 minute).',
    },
    {
        id: 'scale',
        de: 'Waage öffnen und 500 g Wasser in den Mixbehälter einwiegen.',
        en: 'Open the scale and weigh 500 g of water into the bowl.',
    },
    {
        id: 'manual',
        de: 'Manuell starten: 3 Min. / 60 °C / Stufe 1.',
        en: 'Start manual cooking: 3 min / 60 °C / speed 1.',
    },
    {
        id: 'speed',
        de: 'Während es läuft die Stufe auf 4 stellen.',
        en: 'While it is running, change the speed to 4.',
    },
    {
        id: 'pause',
        de: 'Pause drücken, kurz warten, dann fortsetzen.',
        en: 'Press pause, wait a moment, then resume.',
    },
    {
        id: 'done',
        de: 'Bis zum Ende laufen lassen, bis das Gerät „fertig“ meldet.',
        en: 'Let it run until the appliance reports "done".',
    },
    {
        id: 'reverse',
        de: 'Linkslauf starten: 1 Min. / Stufe 1 / ohne Temperatur.',
        en: 'Start reverse rotation: 1 min / speed 1 / no temperature.',
    },
    {
        id: 'turbo',
        de: 'Falls vorhanden: Turbo kurz antippen. Sonst „überspringen“.',
        en: 'If available: tap turbo briefly. Otherwise "skip".',
    },
    {
        id: 'recipe',
        de: 'Falls vorhanden: ein geführtes Rezept öffnen, starten und einen Schritt weiterschalten. Sonst „überspringen“.',
        en: 'If available: open a guided recipe, start it and go one step further. Otherwise "skip".',
    },
];

/** Keys inside extraInfo that are kept although they look like ids (recipe data, not personal). */
const KEEP_KEYS = new Set([
    'recipeid',
    'currentservingsizeid',
    'servingsizeid',
    'stepid',
    'modeid',
    'recipename',
    'stepname',
]);
const SECRET_KEY =
    /(id|sn|mac|mail|token|serial|uuid|name|user|account|phone|ip)$|token|mail|serial|password|macaddr|^mac/i;
const EMAIL = /[^\s"'@]+@[^\s"'@]+\.[a-z]{2,}/gi;
export const MASK = 'xxx';

function scrub(value: unknown): unknown {
    if (Array.isArray(value)) {
        return value.map(scrub);
    }
    if (value && typeof value === 'object') {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(value)) {
            out[k] = !KEEP_KEYS.has(k.toLowerCase()) && SECRET_KEY.test(k) && v !== null && v !== '' ? MASK : scrub(v);
        }
        return out;
    }
    if (typeof value === 'string') {
        return value.replace(EMAIL, MASK);
    }
    return value;
}

/**
 * Masks everything personal inside extraInfo (JSON text or plain text).
 *
 * @param extraInfo raw extraInfo of a frame
 */
export function anonymizeExtraInfo(extraInfo: string): string {
    if (!extraInfo) {
        return '';
    }
    try {
        return JSON.stringify(scrub(JSON.parse(extraInfo)));
    } catch {
        return extraInfo.replace(EMAIL, MASK);
    }
}

export interface DiagFrame {
    /** ms since recording start */
    t: number;
    /** 1-based step number */
    step: number;
    model: string;
    deviceType: number;
    connection: string;
    eventTimestamp: number;
    hexCommand: string;
    extraInfo: string;
    /** what the adapter understood (may be empty for unknown models) */
    decoded?: unknown;
}

/**
 * Frame without user id, device id, app id and custom device name.
 *
 * @param msg live frame
 * @param t ms since start
 * @param step current step
 * @param decoded decoded values
 */
export function anonymizeFrame(msg: DeviceStatus, t: number, step: number, decoded?: unknown): DiagFrame {
    return {
        t,
        step,
        model: msg.deviceModel,
        deviceType: msg.deviceType,
        connection: msg.iotConnectionStatus,
        eventTimestamp: msg.eventTimestamp,
        hexCommand: msg.hexCommand,
        extraInfo: anonymizeExtraInfo(msg.extraInfo),
        decoded,
    };
}

export interface DiagStepRecord {
    nr: number;
    id: string;
    title: string;
    /** ms since start */
    startedAt: number;
    skipped: boolean;
}

export interface DiagResult {
    format: string;
    adapterVersion: string;
    createdAt: string;
    durationMs: number;
    models: string[];
    finished: boolean;
    truncated: boolean;
    steps: DiagStepRecord[];
    frames: DiagFrame[];
}

/** Records one guided diagnosis run. */
export class DiagnosisRecorder {
    private startMs = 0;
    private stepIdx = -1;
    private steps: DiagStepRecord[] = [];
    private frames: DiagFrame[] = [];
    private truncated = false;
    private done = false;

    constructor(
        private readonly adapterVersion: string,
        private readonly german: boolean,
        private readonly now: () => number = Date.now,
        private readonly maxFrames = DIAG_MAX_FRAMES,
        private readonly maxMs = DIAG_MAX_MS,
    ) {}

    /** Recording in progress. */
    get active(): boolean {
        return this.stepIdx >= 0 && !this.done;
    }

    /** All steps done or stopped. */
    get finished(): boolean {
        return this.done;
    }

    /** Recording is older than the time limit. */
    expired(): boolean {
        return this.active && this.now() - this.startMs > this.maxMs;
    }

    private text(s: DiagStep): string {
        return this.german ? s.de : s.en;
    }

    private enter(idx: number): string {
        this.stepIdx = idx;
        const s = DIAG_STEPS[idx];
        this.steps.push({ nr: idx + 1, id: s.id, title: s.en, startedAt: this.now() - this.startMs, skipped: false });
        return `${this.german ? 'Schritt' : 'Step'} ${idx + 1}/${DIAG_STEPS.length}: ${this.text(s)}`;
    }

    /** Starts a new run; returns the first instruction. */
    start(): string {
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
    next(skip = false): string {
        if (!this.active) {
            return this.german
                ? 'Keine Diagnose aktiv. Bitte zuerst „Diagnose starten“.'
                : 'No diagnosis running. Please start it first.';
        }
        if (skip) {
            this.steps[this.steps.length - 1].skipped = true;
        }
        if (this.stepIdx + 1 >= DIAG_STEPS.length) {
            this.done = true;
            return this.german
                ? 'Fertig, danke! Jetzt „Diagnose herunterladen“ klicken.'
                : 'Done, thank you! Now click "Download diagnosis".';
        }
        return this.enter(this.stepIdx + 1);
    }

    /** Stops early; the recording so far can still be downloaded. */
    stop(): void {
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
    record(msg: DeviceStatus, decoded?: unknown): void {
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
    get frameCount(): number {
        return this.frames.length;
    }

    /** The diagnosis document (null before the first start). */
    result(): DiagResult | null {
        if (this.stepIdx < 0) {
            return null;
        }
        return {
            format: DIAG_FORMAT,
            adapterVersion: this.adapterVersion,
            createdAt: new Date(this.startMs).toISOString(),
            durationMs: this.now() - this.startMs,
            models: [...new Set(this.frames.map(f => f.model).filter(Boolean))],
            finished: this.done && this.steps.length === DIAG_STEPS.length,
            truncated: this.truncated,
            steps: this.steps,
            frames: this.frames,
        };
    }
}

/**
 * File name like mc-diagnosis-MC2.0-2026-12-06-2105.json (only safe characters).
 *
 * @param result diagnosis document
 */
export function diagnosisFileName(result: DiagResult): string {
    const model = (result.models[0] || 'unknown').replace(/[^A-Za-z0-9._-]/g, '');
    const stamp = result.createdAt.slice(0, 16).replace('T', '-').replace(':', '');
    return `mc-diagnosis-${model}-${stamp}.json`;
}
