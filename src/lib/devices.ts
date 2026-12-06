/**
 * Several appliances per account: stable object key per device and the per-device
 * event flags (finished / stepFinished), kept apart so two devices never overwrite
 * each other.
 *
 * Multi-device and Compact handling based on ha-monsieur-cuisine PR 7 by
 * giuseppe-falco (MIT).
 */
import { createHash } from 'node:crypto';
import { DONE_STATES, type LiveStatus, RUNNING_STATES, isCompact } from './status';

/**
 * Stable object id for a device: model plus a short hash of the device id, e.g. `MC3_0_a1b2c3`.
 * The device id (often the serial number) itself never appears in the object tree.
 *
 * @param model deviceModel
 * @param deviceId device id from the stream
 */
export function deviceKey(model: string, deviceId: string): string {
    const m = (model || 'MC').replace(/[^A-Za-z0-9-]/g, '_');
    const h = createHash('sha256')
        .update(deviceId || 'unknown')
        .digest('hex')
        .slice(0, 6);
    return `${m}_${h}`;
}

/** Compact: "finished" if the countdown was at most this close to zero when it switched to prepare. */
export const COMPACT_FINISH_MAX_REMAINING_S = 15;

/** Per-device memory between two messages. */
export interface DeviceContext {
    key: string;
    model: string;
    lastState: string;
    lastStatus?: LiveStatus;
    /** last remaining time seen while running (countdown only) */
    lastRunningRemaining?: number;
}

/**
 * New context for a device.
 *
 * @param key object key
 * @param model deviceModel
 */
export function newDeviceContext(key: string, model: string): DeviceContext {
    return { key, model, lastState: '' };
}

export interface FlagChanges {
    finished?: boolean;
    stepFinished?: boolean;
}

/**
 * Updates the context with a decoded message and returns the flags to write (only on a state change).
 *
 * Smart: finished on done/recipe_done, reset on the next start (not on prepare, which follows
 * recipe_done at once). Compact reports no "done": running → prepare counts as finished only if
 * the countdown had (almost) reached zero; otherwise it was stopped.
 *
 * @param ctx device context (changed)
 * @param st decoded status
 */
export function updateFlags(ctx: DeviceContext, st: LiveStatus): FlagChanges {
    const state = st.commandType ?? '';
    const out: FlagChanges = {};
    const compact = isCompact(ctx.model);
    if (state && state !== ctx.lastState) {
        if (DONE_STATES.has(state)) {
            out.finished = true;
        } else if (RUNNING_STATES.has(state)) {
            out.finished = false;
        } else if (
            compact &&
            state === 'prepare' &&
            RUNNING_STATES.has(ctx.lastState) &&
            ctx.lastRunningRemaining !== undefined &&
            ctx.lastRunningRemaining <= COMPACT_FINISH_MAX_REMAINING_S
        ) {
            out.finished = true;
        }
        if (state === 'step_done') {
            out.stepFinished = true;
        } else if (RUNNING_STATES.has(state) || state === 'prepare' || DONE_STATES.has(state)) {
            out.stepFinished = false;
        }
        ctx.lastState = state;
    }
    if (RUNNING_STATES.has(state)) {
        ctx.lastRunningRemaining = st.isCountdown !== false ? st.remainingSeconds : undefined;
    } else {
        ctx.lastRunningRemaining = undefined;
    }
    ctx.lastStatus = st;
    return out;
}
