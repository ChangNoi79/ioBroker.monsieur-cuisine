import { expect } from 'chai';
import { emptyDeviceStatus, type DeviceStatus } from './grpc';
import {
    anonymizeExtraInfo,
    anonymizeFrame,
    DIAG_STEPS,
    DiagnosisRecorder,
    diagnosisFileName,
    MASK,
} from './diagnosis';

function frame(extra: Record<string, unknown> | string, model = 'MC2.0'): DeviceStatus {
    return {
        ...emptyDeviceStatus(),
        userId: '987654321',
        deviceId: 'SN-ABC-123',
        appConnectingId: 'app-uuid-1',
        deviceCustomName: 'Küche Christian',
        deviceModel: model,
        deviceType: 7,
        iotConnectionStatus: 'CONNECT',
        eventTimestamp: 1_800_000_000_000,
        hexCommand: 'a1b2',
        extraInfo: typeof extra === 'string' ? extra : JSON.stringify(extra),
    };
}

describe('diagnosis anonymization', () => {
    it('drops ids and the custom name, keeps the cooking values', () => {
        const f = anonymizeFrame(frame({ commandType: 'running', temperature: 60, speed: 4 }), 1500, 3, { x: 1 });
        const text = JSON.stringify(f);
        for (const secret of ['987654321', 'SN-ABC-123', 'app-uuid-1', 'Küche Christian']) {
            expect(text).to.not.contain(secret);
        }
        expect(f).to.include({ t: 1500, step: 3, model: 'MC2.0', deviceType: 7, hexCommand: 'a1b2' });
        expect(JSON.parse(f.extraInfo)).to.deep.equal({ commandType: 'running', temperature: 60, speed: 4 });
    });

    it('masks smuggled personal fields inside extraInfo, also nested', () => {
        const out = JSON.parse(
            anonymizeExtraInfo(
                JSON.stringify({
                    deviceId: 'D1',
                    userId: 42,
                    sn: 'S1',
                    macAddress: 'aa:bb',
                    accessToken: 'eyJ…',
                    deviceName: 'Meine MC',
                    recipeId: 57325,
                    recipeName: 'Kartoffeln kochen',
                    currentServingSizeId: 2,
                    note: 'mail an jemand@example.org',
                    nested: { serialNumber: 'X', owner: { email: 'a@b.de' }, time: 180 },
                    list: [{ userId: 1, speed: 2 }],
                }),
            ),
        );
        expect(out).to.deep.equal({
            deviceId: MASK,
            userId: MASK,
            sn: MASK,
            macAddress: MASK,
            accessToken: MASK,
            deviceName: MASK,
            recipeId: 57325,
            recipeName: 'Kartoffeln kochen',
            currentServingSizeId: 2,
            note: `mail an ${MASK}`,
            nested: { serialNumber: MASK, owner: { email: MASK }, time: 180 },
            list: [{ userId: MASK, speed: 2 }],
        });
    });

    it('plain text extraInfo keeps text but masks mail addresses', () => {
        expect(anonymizeExtraInfo('status ok for x@y.com')).to.equal(`status ok for ${MASK}`);
        expect(anonymizeExtraInfo('')).to.equal('');
    });
});

describe('diagnosis recorder', () => {
    it('guides through all steps with markers and records only while active', () => {
        let now = 1000;
        const r = new DiagnosisRecorder('0.0.1', true, () => now);
        r.record(frame({ a: 1 }));
        expect(r.result()).to.equal(null);
        expect(r.start()).to.match(/^Schritt 1\/9: Gerät einschalten/);
        now = 2000;
        r.record(frame({ commandType: 'prepare' }));
        expect(r.next()).to.match(/^Schritt 2\/9: Waage/);
        now = 3000;
        r.record(frame({ commandType: 'scale' }));
        for (let i = 2; i < DIAG_STEPS.length; i++) {
            r.next(i === 8);
        }
        expect(r.next(true)).to.contain('Fertig');
        expect(r.finished).to.equal(true);
        r.record(frame({ late: true }));
        const res = r.result()!;
        expect(res).to.include({ format: 'mc-diagnosis-1', adapterVersion: '0.0.1', finished: true, truncated: false });
        expect(res.models).to.deep.equal(['MC2.0']);
        expect(res.frames.map(f => [f.t, f.step])).to.deep.equal([
            [1000, 1],
            [2000, 2],
        ]);
        expect(res.steps).to.have.length(9);
        expect(res.steps.filter(s => s.skipped).map(s => s.id)).to.deep.equal(['turbo', 'recipe']);
        expect(diagnosisFileName(res)).to.match(/^mc-diagnosis-MC2\.0-\d{4}-\d{2}-\d{2}-\d{4}\.json$/);
    });

    it('next without start, early stop, limits', () => {
        let now = 0;
        const r = new DiagnosisRecorder('0.0.1', false, () => now, 2, 60_000);
        expect(r.next()).to.contain('No diagnosis running');
        r.start();
        r.record(frame({ a: 1 }));
        r.record(frame({ a: 2 }));
        r.record(frame({ a: 3 }));
        expect(r.frameCount).to.equal(2);
        expect(r.result()!.truncated).to.equal(true);
        expect(r.expired()).to.equal(false);
        now = 60_001;
        expect(r.expired()).to.equal(true);
        r.stop();
        expect(r.active).to.equal(false);
        expect(r.result()!.finished).to.equal(false);
    });
});
