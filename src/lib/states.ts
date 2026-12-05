/** Object definitions of all channels and states (names de/en, the rest falls back to en). */

type Name = { en: string; de: string };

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

const ch = (id: string, en: string, de: string): StateDef => ({ id, type: 'channel', common: { name: { en, de } } });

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
    common: { name: { en, de }, type, role, read: true, write: false, ...extra },
});

export const STATE_DEFS: StateDef[] = [
    ch('device', 'Device', 'Gerät'),
    st('device.online', 'boolean', 'indicator.reachable', 'Device online', 'Gerät online', { def: false }),
    st('device.model', 'string', 'info.model', 'Model', 'Modell'),
    st('device.name', 'string', 'info.name', 'Name', 'Name'),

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
    st('status.remainingTime', 'number', 'value.interval', 'Remaining time', 'Restzeit', { unit: 's' }),
    st('status.remainingTimeText', 'string', 'text', 'Remaining time (mm:ss)', 'Restzeit (mm:ss)'),
    st('status.elapsedTime', 'number', 'value.interval', 'Elapsed time', 'Verstrichene Zeit', { unit: 's' }),
    st('status.totalTime', 'number', 'value.interval', 'Total time', 'Gesamtzeit', { unit: 's' }),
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

    ch('debug', 'Debug', 'Fehlersuche'),
    st('debug.lastFrame', 'json', 'json', 'Last raw message', 'Letzte Rohmeldung'),
];
