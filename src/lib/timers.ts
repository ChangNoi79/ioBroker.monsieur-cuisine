/**
 * Timer functions handed in from outside. In the adapter these are `adapter.setTimeout` /
 * `adapter.clearTimeout`, so every pending timer is cleared automatically on unload.
 */
export interface Timers {
    /** start a timer (adapter.setTimeout) */
    start(callback: () => void, ms: number): unknown;
    /** stop a timer (adapter.clearTimeout) */
    stop(handle: unknown): void;
}
