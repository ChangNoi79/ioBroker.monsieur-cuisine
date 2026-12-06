import { expect } from 'chai';
import { COMPACT_FINISH_MAX_REMAINING_S, deviceKey, newDeviceContext, updateFlags } from './devices';
import { type LiveStatus, decodeStatus } from './status';
import { deviceDisplayName, deviceObjectName, isFactoryName } from './states';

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
});
