/** Object definitions of all channels and states (names in all 11 admin languages). */

import { NAME_TRANSLATIONS, type OtherLang } from './names';

type Name = { en: string; de: string } & Partial<Record<OtherLang, string>>;

/**
 * Builds the name object: en and de given here, the other languages from names.ts.
 *
 * @param en English name
 * @param de German name
 */
const name = (en: string, de: string): Name => ({ en, de, ...NAME_TRANSLATIONS[en] });

export interface StateDef {
    id: string;
    type: 'channel' | 'state';
    common: {
        name: Name;
        type?: 'boolean' | 'number' | 'string' | 'json';
        role?: string;
        unit?: string;
        read?: boolean;
        write?: boolean;
        def?: unknown;
        states?: Record<string, string>;
    };
}

const ch = (id: string, en: string, de: string): StateDef => ({ id, type: 'channel', common: { name: name(en, de) } });

const st = (
    id: string,
    type: 'boolean' | 'number' | 'string' | 'json',
    role: string,
    en: string,
    de: string,
    extra: Partial<StateDef['common']> = {},
): StateDef => ({
    id,
    type: 'state',
    common: { name: name(en, de), type, role, read: true, write: false, ...extra },
});

/** States below each device object `<device>.` (ids relative to it). */
export const DEVICE_STATE_DEFS: StateDef[] = [
    ch('info', 'Device information', 'Geräteinformation'),
    st('info.online', 'boolean', 'indicator', 'Device online', 'Gerät online', { def: false }),
    st('info.unreach', 'boolean', 'indicator.maintenance.unreach', 'Device not reachable', 'Gerät nicht erreichbar', {
        def: true,
    }),
    st('info.model', 'string', 'info.model', 'Model', 'Modell'),
    st('info.name', 'string', 'info.name', 'Name', 'Name'),

    ch('status', 'Status', 'Status'),
    st(
        'status.state',
        'string',
        'text',
        'State (prepare, running, pause, done …)',
        'Zustand (prepare, running, pause, done …)',
    ),
    st('status.running', 'boolean', 'indicator.working', 'Cooking', 'Kocht gerade', { def: false }),
    st(
        'status.finished',
        'boolean',
        'indicator',
        'Finished (true when done, false on next start)',
        'Fertig (true bei „done“, false beim nächsten Start)',
        {
            def: false,
        },
    ),
    st('status.stepFinished', 'boolean', 'indicator', 'Recipe step finished', 'Rezeptschritt fertig', { def: false }),
    st('status.mode', 'string', 'text', 'Operating mode', 'Betriebsart'),
    st('status.targetTemperature', 'number', 'value.temperature', 'Target temperature', 'Zieltemperatur', {
        unit: '°C',
    }),
    st('status.speed', 'number', 'value', 'Speed level', 'Stufe'),
    st('status.direction', 'string', 'text', 'Direction (right/left)', 'Drehrichtung (right/left)'),
    st('status.remainingTime', 'number', 'value.timer', 'Remaining time', 'Restzeit', { unit: 's' }),
    st('status.remainingTimeText', 'string', 'text', 'Remaining time (mm:ss)', 'Restzeit (mm:ss)'),
    st('status.elapsedTime', 'number', 'value.interval', 'Elapsed time', 'Verstrichene Zeit', { unit: 's' }),
    st('status.totalTime', 'number', 'value', 'Total time', 'Gesamtzeit', { unit: 's' }),
    st(
        'status.countdown',
        'boolean',
        'indicator',
        'Timer counts down (false = stopwatch)',
        'Timer zählt rückwärts (false = Stoppuhr)',
    ),
    st('status.preheat', 'boolean', 'indicator', 'Preheating', 'Heizt vor'),
    st('status.scaleActive', 'boolean', 'indicator', 'Scale active', 'Waage aktiv'),
    st('status.turbo', 'boolean', 'indicator', 'Turbo', 'Turbo'),
    st('status.lastUpdate', 'number', 'value.time', 'Last message', 'Letzte Meldung'),

    ch('recipe', 'Recipe', 'Rezept'),
    st('recipe.id', 'number', 'value', 'Recipe id', 'Rezept-ID'),
    st('recipe.name', 'string', 'text', 'Recipe name', 'Rezeptname'),
    st('recipe.image', 'string', 'text.url', 'Recipe image', 'Rezeptbild'),
    st('recipe.servingSize', 'number', 'value', 'Servings', 'Portionen'),
    st('recipe.step', 'number', 'value', 'Current step', 'Aktueller Schritt'),
    st('recipe.totalSteps', 'number', 'value', 'Number of steps', 'Anzahl Schritte'),
    st('recipe.stepText', 'string', 'text', 'Step text', 'Schritttext'),
    st('recipe.stepName', 'string', 'text', 'Step title', 'Schritttitel'),
];

/**
 * Values written when an appliance is (or may be) offline: at adapter start and on an offline
 * message. Nothing runs any more; `finished` and `stepFinished` keep their value for scripts.
 * Ids relative to the device object.
 */
export const OFFLINE_RESET: Record<string, ioBroker.StateValue> = {
    'status.running': false,
    'status.state': '',
    'status.remainingTime': 0,
    'status.remainingTimeText': '00:00',
};

/** Account-wide states (info.* comes from io-package instanceObjects). */
export const ACCOUNT_STATE_DEFS: StateDef[] = [
    ch('debug', 'Debug', 'Fehlersuche'),
    st('debug.lastFrame', 'string', 'json', 'Last raw message', 'Letzte Rohmeldung'),
];

/** Folders of 0.1.x (one device, no device object) – removed after the switch to device objects. */
export const LEGACY_CHANNELS = ['device', 'status', 'recipe'];

const MODEL_NAMES: Record<string, string> = { 'MC3.0': 'Smart', 'MC0.5': 'Compact' };

/** Names the adapter gives on its own (deviceDisplayName without a name from the app). */
const OWN_DEFAULT_NAMES = new Set([
    'Monsieur Cuisine',
    ...Object.values(MODEL_NAMES).map(n => `Monsieur Cuisine ${n}`),
]);

/**
 * True if a name looks like the factory name of the cloud ("MCSmart30" + digits/letters, often
 * containing the serial number) or equals the device id – such names are not shown.
 *
 * @param name name from the cloud
 * @param deviceId device id from the stream
 */
export function isFactoryName(name: string | undefined, deviceId?: string): boolean {
    const n = (name ?? '').trim();
    if (!n) {
        return false;
    }
    if (deviceId && n.toLowerCase() === deviceId.trim().toLowerCase()) {
        return true;
    }
    return /^MC[A-Za-z]*\d+[A-Za-z0-9]{4,}$/.test(n);
}

/**
 * Display name of a device: its own name, else "Monsieur Cuisine Smart/Compact/<model>".
 * Factory names (see isFactoryName) are replaced by the model name.
 *
 * @param model deviceModel
 * @param customName name given in the app
 * @param deviceId device id from the stream
 */
export function deviceDisplayName(model: string, customName?: string, deviceId?: string): string {
    if (customName && customName.trim() && !isFactoryName(customName, deviceId)) {
        return customName.trim();
    }
    const known = Object.keys(MODEL_NAMES).find(m => model.includes(m));
    return `Monsieur Cuisine ${known ? MODEL_NAMES[known] : model || ''}`.trim();
}

/**
 * Name the device object should get: the new display name, unless the current name was set by the
 * user in ioBroker (anything that is neither empty, a factory name nor exactly one of our default names).
 *
 * @param current current common.name of the object (undefined = new object)
 * @param display display name from deviceDisplayName
 * @param deviceId device id from the stream
 */
export function deviceObjectName(
    current: ioBroker.StringOrTranslated | undefined,
    display: string,
    deviceId?: string,
): string | undefined {
    const text = typeof current === 'string' ? current : (current?.en ?? current?.de ?? '');
    const ours = !text.trim() || isFactoryName(text, deviceId) || OWN_DEFAULT_NAMES.has(text.trim());
    if (!ours) {
        return undefined;
    }
    return text === display ? undefined : display;
}
