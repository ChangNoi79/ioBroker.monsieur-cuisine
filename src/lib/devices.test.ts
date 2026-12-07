import { expect } from 'chai';
import {
    COMPACT_FINISH_MAX_REMAINING_S,
    LATE_RUNNING_WINDOW_MS,
    MAX_LATE_MS,
    deviceKey,
    isStale,
    newDeviceContext,
    updateFlags,
} from './devices';
import { type LiveStatus, decodeStatus } from './status';
import { DEVICE_STATE_DEFS, OFFLINE_RESET, deviceDisplayName, deviceObjectName, isFactoryName } from './states';
import { formatDuration } from './status';

const status = (commandType: string, extra: Partial<LiveStatus> = {}): LiveStatus => ({
    commandType,
    sources: ['test'],
    problems: [],
    ...extra,
});

describe('devices', () => {
    it('key is stable, readable and does not contain the device id', () => {
        const k = deviceKey('MC3.0', 'SN123456789');
        expect(k).to.match(/^MC3_0_[0-9a-f]{6}$/);
        expect(k).to.equal(deviceKey('MC3.0', 'SN123456789'));
        expect(k).to.not.contain('SN123456789');
        expect(deviceKey('MC0.5', 'SN123456789')).to.match(/^MC0_5_/);
        expect(deviceKey('MC3.0', 'other')).to.not.equal(k);
        expect(deviceKey('', '')).to.match(/^MC_[0-9a-f]{6}$/);
    });

    it('display name: own name, else model name', () => {
        expect(deviceDisplayName('MC3.0', 'Küche')).to.equal('Küche');
        expect(deviceDisplayName('MC3.0')).to.equal('Monsieur Cuisine Smart');
        expect(deviceDisplayName('MC0.5', '  ')).to.equal('Monsieur Cuisine Compact');
    });

    it('factory names (serial number) are replaced by the model name', () => {
        expect(isFactoryName('MCSmart301234ABCD5678')).to.equal(true);
        expect(isFactoryName('MCCompact05XY12Z9')).to.equal(true);
        expect(isFactoryName('dev-42', 'DEV-42')).to.equal(true);
        expect(isFactoryName('Küche')).to.equal(false);
        expect(isFactoryName('MC Küche 2')).to.equal(false);
        expect(isFactoryName('')).to.equal(false);
        expect(deviceDisplayName('MC3.0', 'MCSmart301234ABCD5678')).to.equal('Monsieur Cuisine Smart');
        expect(deviceDisplayName('MC0.5', 'X1', 'X1')).to.equal('Monsieur Cuisine Compact');
        expect(deviceDisplayName('MC3.0', 'Oma ihr Gerät')).to.equal('Oma ihr Gerät');
    });

    it('existing object names: fix factory names, keep names the user set in ioBroker', () => {
        expect(deviceObjectName('MCSmart301234ABCD5678', 'Monsieur Cuisine Smart')).to.equal('Monsieur Cuisine Smart');
        expect(deviceObjectName({ en: 'MCSmart301234ABCD5678' }, 'Küche')).to.equal('Küche');
        expect(deviceObjectName('Monsieur Cuisine Smart', 'Küche')).to.equal('Küche');
        expect(deviceObjectName('Monsieur Cuisine Smart', 'Monsieur Cuisine Smart')).to.equal(undefined);
        expect(deviceObjectName('Mein Thermo-Ding', 'Monsieur Cuisine Smart')).to.equal(undefined);
        expect(deviceObjectName('', 'Monsieur Cuisine Smart')).to.equal('Monsieur Cuisine Smart');
        expect(deviceObjectName('Monsieur Cuisine Küche', 'Monsieur Cuisine Smart')).to.equal(undefined);
        expect(deviceObjectName('Monsieur Cuisine Compact', 'Küche')).to.equal('Küche');
        expect(deviceObjectName(' Monsieur Cuisine ', 'Monsieur Cuisine Smart')).to.equal('Monsieur Cuisine Smart');
    });

    it('Smart: real sequence of 06.12.2026 (Kirschragout + cleaning) gives the same flags as 0.1', () => {
        // commandType changes as recorded live (see devserver log of the cooking test)
        const seq = [
            'prepare',
            'start', // scale
            'prepare',
            'start',
            'prepare',
            'start', // cooking step 6
            'running',
            'step_done',
            'prepare',
            'start',
            'running',
            'step_done',
            'prepare',
            'start',
            'running',
            'step_done',
            'prepare',
            'recipe_done',
            'prepare', // back to the menu right after recipe_done
            'start',
            'stop',
            'start', // cleaning
            'running',
            'done',
        ];
        const ctx = newDeviceContext('MC3_0_x', 'MC3.0');
        let finished = false;
        let stepFinished = false;
        const finishedAt: string[] = [];
        for (const [i, state] of seq.entries()) {
            const f = updateFlags(ctx, status(state));
            if (f.finished !== undefined) {
                finished = f.finished;
            }
            if (f.stepFinished !== undefined) {
                stepFinished = f.stepFinished;
            }
            if (finished) {
                finishedAt.push(`${i}:${state}`);
            }
            if (state === 'step_done') {
                expect(stepFinished, `step_done at ${i}`).to.equal(true);
            }
        }
        // finished from recipe_done until the next start, and again after the cleaning
        expect(finishedAt).to.deep.equal(['17:recipe_done', '18:prepare', '23:done']);
    });

    it('two devices do not overwrite each other', () => {
        const smart = newDeviceContext('MC3_0_a', 'MC3.0');
        const compact = newDeviceContext('MC0_5_b', 'MC0.5');
        updateFlags(smart, status('running'));
        updateFlags(compact, status('prepare'));
        expect(updateFlags(smart, status('done')).finished).to.equal(true);
        expect(compact.lastState).to.equal('prepare');
        expect(smart.lastState).to.equal('done');
        // the Smart being done does not touch the Compact
        expect(updateFlags(compact, status('prepare'))).to.deep.equal({});
    });

    it('Compact: running → prepare at the end of the countdown counts as finished', () => {
        const ctx = newDeviceContext('MC0_5_b', 'MC0.5');
        updateFlags(ctx, status('running', { remainingSeconds: 33, isCountdown: true }));
        updateFlags(ctx, status('running', { remainingSeconds: 5, isCountdown: true }));
        expect(updateFlags(ctx, status('prepare', { remainingSeconds: 0 })).finished).to.equal(true);
        expect(updateFlags(ctx, status('running', { remainingSeconds: 100 })).finished).to.equal(false);
    });

    it('Compact: stopped in the middle is not finished', () => {
        const ctx = newDeviceContext('MC0_5_b', 'MC0.5');
        updateFlags(ctx, status('running', { remainingSeconds: 80, isCountdown: true }));
        expect(updateFlags(ctx, status('prepare', { remainingSeconds: 0 })).finished).to.equal(undefined);
        updateFlags(ctx, status('running', { remainingSeconds: COMPACT_FINISH_MAX_REMAINING_S + 1 }));
        expect(updateFlags(ctx, status('prepare')).finished).to.equal(undefined);
    });

    it('Compact frames from PR 7: running then finished', () => {
        const extra = '{"command":1,"commandType":"START","cookMode":3,"timeStamp":1796040432641}';
        const running =
            '{"main":"5AA5D910004E000D00020701FFFFFFFF0000010203780000020202000103020301320005020102070206000000000000080203010000090201010E020100110203210000100205FFFFFFFF000B020100060203000000"}';
        const done =
            '{"main":"5AA50B10004E000D00020701FFFFFFFF0000010203000000020202000003020301000005020100070206000000000000080203010000090201010E020100110203000000100205FFFFFFFF000B020100060203000000"}';
        const ctx = newDeviceContext('MC0_5_b', 'MC0.5');
        // 33 s left in the recorded frame: more than the limit → a stop would be assumed
        updateFlags(ctx, decodeStatus(running, extra, 'MC0.5'));
        expect(updateFlags(ctx, decodeStatus(done, extra, 'MC0.5')).finished).to.equal(undefined);
        // a later frame close to zero → finished
        updateFlags(ctx, decodeStatus(running, extra, 'MC0.5'));
        updateFlags(ctx, { ...decodeStatus(running, extra, 'MC0.5'), remainingSeconds: 4 });
        expect(updateFlags(ctx, decodeStatus(done, extra, 'MC0.5')).finished).to.equal(true);
    });

    it('Smart does not use the Compact rule', () => {
        const ctx = newDeviceContext('MC3_0_a', 'MC3.0');
        updateFlags(ctx, status('running', { remainingSeconds: 2, isCountdown: true }));
        expect(updateFlags(ctx, status('prepare')).finished).to.equal(undefined);
    });
    describe('late messages', () => {
        /** runs a sequence like main.ts: drop stale, else update flags; returns finished per step */
        const run = (
            ctx: ReturnType<typeof newDeviceContext>,
            seq: [string, number | undefined, number][],
        ): string[] => {
            let finished = false;
            const shown: string[] = [];
            for (const [state, deviceTime, now] of seq) {
                const st = status(state, { deviceTime });
                if (isStale(ctx, st, now)) {
                    shown.push(`drop:${state}`);
                    continue;
                }
                const f = updateFlags(ctx, st, now);
                if (f.finished !== undefined) {
                    finished = f.finished;
                }
                shown.push(`${state}:${finished}`);
            }
            return shown;
        };

        it('RUNNING → DONE → late RUNNING (older device time) is dropped, finished stays true', () => {
            const ctx = newDeviceContext('MC3_0_a', 'MC3.0');
            expect(
                run(ctx, [
                    ['running', 1000, 1],
                    ['running', 11000, 2],
                    ['done', 18000, 3],
                    ['running', 11000, 4], // the late one, 7 s left
                ]),
            ).to.deep.equal(['running:false', 'running:false', 'done:true', 'drop:running']);
            expect(ctx.lastState).to.equal('done');
        });

        it('without device times: RUNNING right after DONE is dropped, START then RUNNING is a real restart', () => {
            const ctx = newDeviceContext('MC3_0_a', 'MC3.0');
            expect(
                run(ctx, [
                    ['running', undefined, 0],
                    ['done', undefined, 1000],
                    ['running', undefined, 1060],
                    ['start', undefined, 5000],
                    ['running', undefined, 6000],
                ]),
            ).to.deep.equal(['running:false', 'done:true', 'drop:running', 'start:false', 'running:false']);
        });

        it('without device times the guard ends after the window', () => {
            const ctx = newDeviceContext('MC3_0_a', 'MC3.0');
            run(ctx, [['done', undefined, 0]]);
            expect(isStale(ctx, status('running'), LATE_RUNNING_WINDOW_MS + 1)).to.equal(false);
        });

        it('pause and resume, same program again, step_done → next step: nothing dropped', () => {
            const ctx = newDeviceContext('MC3_0_a', 'MC3.0');
            const seq: [string, number, number][] = [
                ['running', 1000, 1],
                ['pause', 2000, 2],
                ['running', 3000, 3],
                ['step_done', 4000, 4],
                ['prepare', 5000, 5],
                ['start', 6000, 6],
                ['running', 7000, 7],
                ['done', 8000, 8],
                ['start', 9000, 9],
                ['running', 10000, 10],
            ];
            expect(run(ctx, seq).filter(x => x.startsWith('drop'))).to.deep.equal([]);
        });

        it('same device time again is not stale (Compact repeats its last command)', () => {
            const ctx = newDeviceContext('MC0_5_b', 'MC0.5');
            expect(isStale(ctx, status('running', { deviceTime: 5000 }))).to.equal(false);
            expect(isStale(ctx, status('prepare', { deviceTime: 5000 }))).to.equal(false);
        });

        it('device clock jumps far back (reset): accepted and used from then on', () => {
            const ctx = newDeviceContext('MC3_0_a', 'MC3.0');
            const t = 1796557843343;
            expect(isStale(ctx, status('running', { deviceTime: t }))).to.equal(false);
            expect(isStale(ctx, status('prepare', { deviceTime: t - MAX_LATE_MS - 1 }))).to.equal(false);
            expect(isStale(ctx, status('running', { deviceTime: t - MAX_LATE_MS - 2 }))).to.equal(true);
        });
    });

    it('decodeStatus reads the device time from extraInfo', () => {
        expect(decodeStatus(undefined, '{"commandType":"DONE","timeStamp":1796558050716}').deviceTime).to.equal(
            1796558050716,
        );
    });
});

describe('offline reset (issue #8)', () => {
    it('resets running, state and remaining time, keeps finished and stepFinished', () => {
        expect(OFFLINE_RESET).to.deep.equal({
            'status.running': false,
            'status.state': '',
            'status.remainingTime': 0,
            'status.remainingTimeText': formatDuration(0),
        });
        expect(OFFLINE_RESET).to.not.have.any.keys('status.finished', 'status.stepFinished');
    });

    it('only uses existing device states with the right type', () => {
        for (const [id, val] of Object.entries(OFFLINE_RESET)) {
            const def = DEVICE_STATE_DEFS.find(d => d.id === id);
            expect(def, id).to.not.equal(undefined);
            expect(def!.common.type, id).to.equal(typeof val);
        }
    });
});
