/**
 * Tests ported from ha-monsieur-cuisine tests/test_live_status.py (MIT, Copyright (c) 2026 MrVain74).
 */
import { expect } from 'chai';
import {
    COMPANION_APP_MODEL,
    COMPANION_APP_NAME,
    decodeDeviceStatus,
    emptyDeviceStatus,
    encodeInOutRequest,
    isConnected,
    varint,
} from './grpc';
import { McStatusError, decodeExtraInfo, decodeMc3, decodeStatus, decodeTargetTemp, formatDuration } from './status';

type Fields = Partial<Record<string, string | number | bigint>>;
const NUMBERS: Record<string, [number, boolean]> = {
    userId: [1, false],
    deviceId: [2, true],
    hexCommand: [3, true],
    eventTimestamp: [4, false],
    iotConnectionStatus: [5, true],
    appConnectingId: [6, true],
    extraInfo: [7, true],
    deviceCustomName: [8, true],
    deviceModel: [9, true],
    deviceType: [10, false],
};

/** Builds a DeviceStatusResponse by hand (field numbers from status.proto). */
function answer(fields: Fields): Buffer {
    const parts: Buffer[] = [];
    for (const [name, value] of Object.entries(fields)) {
        const [nr, isText] = NUMBERS[name];
        if (isText) {
            const raw = Buffer.from(String(value), 'utf8');
            parts.push(varint((nr << 3) | 2), varint(raw.length), raw);
        } else {
            parts.push(varint((nr << 3) | 0), varint(BigInt(value as number)));
        }
    }
    return Buffer.concat(parts);
}

function mc3Frame(
    o: { temp?: number; speed?: number; dir?: number; mode?: number; min?: number; sec?: number } = {},
): string {
    const b = Buffer.alloc(38);
    Buffer.from('aa0025024f4200', 'hex').copy(b, 0);
    b[8] = 0x08;
    b[9] = 0x02;
    b[10] = o.temp ?? 0;
    b[16] = o.speed ?? 0;
    b[17] = o.dir ?? 0;
    b[19] = o.mode ?? 0;
    b[26] = o.min ?? 0;
    b[27] = o.sec ?? 0;
    return b.toString('hex');
}

describe('protobuf codec', () => {
    it('encodes InOutRequest byte by byte', () => {
        const expected = Buffer.concat([
            Buffer.from([0x08, 0x01]),
            Buffer.from([0x12, 0x02]),
            Buffer.from('ab'),
            Buffer.from([0x1a, COMPANION_APP_MODEL.length]),
            Buffer.from(COMPANION_APP_MODEL),
            Buffer.from([0x22, COMPANION_APP_NAME.length]),
            Buffer.from(COMPANION_APP_NAME),
        ]);
        expect(encodeInOutRequest('1', 'ab').equals(expected)).to.equal(true);
    });

    it('handles multi-byte and > 2^53 user ids', () => {
        const raw = encodeInOutRequest('1234567', 'x');
        expect(decodeDeviceStatus(raw.subarray(0, varint(1234567).length + 1)).userId).to.equal('1234567');
        const big = encodeInOutRequest('9007199254740993', 'x');
        expect(decodeDeviceStatus(big.subarray(0, varint(9007199254740993n).length + 1)).userId).to.equal(
            '9007199254740993',
        );
    });

    it('encodes an empty app id', () => {
        expect(
            encodeInOutRequest(5, '')
                .subarray(0, 4)
                .equals(Buffer.from([0x08, 0x05, 0x12, 0x00])),
        ).to.equal(true);
    });

    it('decodes a DeviceStatusResponse', () => {
        const st = decodeDeviceStatus(
            answer({
                userId: 1234567,
                deviceId: 'GERAET',
                hexCommand: 'aa00',
                iotConnectionStatus: 'CONNECT',
                extraInfo: '{}',
                deviceModel: 'MC3.0',
                deviceType: 7,
                eventTimestamp: 1792000000123,
            }),
        );
        expect(st).to.include({
            userId: '1234567',
            deviceId: 'GERAET',
            hexCommand: 'aa00',
            deviceModel: 'MC3.0',
            deviceType: 7,
            eventTimestamp: 1792000000123,
        });
        expect(isConnected(st)).to.equal(true);
    });

    it('skips unknown fields and decodes empty input', () => {
        expect(decodeDeviceStatus(Buffer.alloc(0))).to.deep.equal(emptyDeviceStatus());
        const raw = Buffer.concat([
            varint((99 << 3) | 0),
            varint(7),
            answer({ deviceModel: 'MC3.0' }),
            varint((98 << 3) | 2),
            varint(3),
            Buffer.from('xyz'),
        ]);
        expect(decodeDeviceStatus(raw).deviceModel).to.equal('MC3.0');
    });

    it('rejects truncated data', () => {
        expect(() => decodeDeviceStatus(Buffer.from([0x12, 0x05, 0x41]))).to.throw();
        expect(() => decodeDeviceStatus(Buffer.from([0x08, 0x80]))).to.throw();
    });

    it('reports DISCONNECT as offline', () => {
        expect(isConnected(decodeDeviceStatus(answer({ iotConnectionStatus: 'DISCONNECT' })))).to.equal(false);
    });
});

describe('MC3.0 frame', () => {
    it('decodes the target temperature index', () => {
        const table: [number, number | undefined][] = [
            [0, undefined],
            [1, 37],
            [2, 40],
            [3, 45],
            [4, 50],
            [10, 80],
            [20, 130],
        ];
        for (const [i, deg] of table) {
            expect(decodeTargetTemp(i)).to.equal(deg);
        }
    });

    it('decodes the confirmed offsets', () => {
        const st = decodeMc3(mc3Frame({ temp: 20, speed: 7, min: 12, sec: 30 }));
        expect(st.targetTemp).to.equal(130);
        expect(st.speedRaw).to.equal(7);
        expect(st.speed).to.equal(3.5);
        expect(st.remainingSeconds).to.equal(750);
        expect(st.sources).to.deep.equal(['mc3']);
    });

    it('heating off', () => {
        expect(decodeMc3(mc3Frame()).targetTemp).to.equal(undefined);
    });

    it('notes implausible seconds', () => {
        expect(decodeMc3(mc3Frame({ sec: 90 })).problems.join()).to.contain('90');
    });

    it('rejects garbage', () => {
        for (const bad of ['', 'aa', 'nicht hex', 'aa00'.repeat(3)]) {
            expect(() => decodeMc3(bad)).to.throw(McStatusError);
        }
    });

    it('operating mode from byte 19 and direction from byte 17', () => {
        const modes: [number, string][] = [
            [0, 'off'],
            [1, 'manual'],
            [3, 'steam'],
            [5, 'knead'],
            [4, 'roast'],
            [101, 'scale'],
        ];
        for (const [raw, name] of modes) {
            const st = decodeMc3(mc3Frame({ mode: raw }));
            expect([st.deviceModeRaw, st.deviceMode]).to.deep.equal([raw, name]);
        }
        const unknown = decodeMc3(mc3Frame({ mode: 99 }));
        expect(unknown.deviceMode).to.equal(undefined);
        expect(unknown.problems.join()).to.contain('99');
        expect(decodeMc3(mc3Frame({ dir: 0 })).direction).to.equal('right');
        expect(decodeMc3(mc3Frame({ dir: 1 })).direction).to.equal('left');
    });

    it('kneading step as measured on 13.10.', () => {
        const st = decodeMc3(mc3Frame({ speed: 8, mode: 5, min: 2 }));
        expect(st.targetTemp).to.equal(undefined);
        expect(st.speed).to.equal(4);
        expect(st.deviceMode).to.equal('knead');
        expect(st.remainingSeconds).to.equal(120);
    });
});

describe('extraInfo', () => {
    const FULL = {
        commandType: 'RUNNING',
        cookMode: 3,
        isPreHeat: true,
        temperatureValue: 100,
        temperatureUnit: '°C',
        speedLevel: 4,
        isMotorAnti: true,
        isUpwardTimer: false,
        remainingTime: 90000,
        totalTime: 600000,
        recipeID: 2295848,
        stepIndex: 2,
        totalStepIndex: 5,
        isScaleState: false,
        isTurboRunningState: false,
    };

    it('decodes all fields (times in ms)', () => {
        const st = decodeExtraInfo(JSON.stringify(FULL));
        expect(st).to.include({
            commandType: 'running',
            cookModeRaw: 3,
            cookMode: 'manual',
            isPreheat: true,
            targetTemp: 100,
            tempUnit: 'C',
            speedRaw: 4,
            speed: 4,
            direction: 'left',
            isCountdown: true,
            remainingSeconds: 90,
            totalSeconds: 600,
            elapsedSeconds: 510,
            recipeId: 2295848,
            stepIndex: 2,
            totalStepIndex: 5,
        });
        expect(st.sources).to.deep.equal(['extraInfo']);
    });

    it('stopwatch mode', () => {
        const st = decodeExtraInfo(
            JSON.stringify({ ...FULL, isUpwardTimer: true, runningTime: 45000, remainingTime: 0 }),
        );
        expect(st.isCountdown).to.equal(false);
        expect(st.elapsedSeconds).to.equal(45);
    });

    it('fahrenheit and turbo', () => {
        const st = decodeExtraInfo(JSON.stringify({ temperatureUnit: '°F', cookMode: 1, isTurboRunningState: true }));
        expect(st).to.include({ tempUnit: 'F', cookMode: 'turbo', turboActive: true });
    });

    it('MC3.0 field names, -1 means missing', () => {
        const st = decodeExtraInfo(
            JSON.stringify({
                command: 1,
                commandType: 'RUNNING',
                cookMode: 4,
                type: 1,
                temperature: 100,
                speed: 3,
                isMotorAnti: false,
                isUpwardTimer: false,
                remainingTime: 120000,
                totalTime: 300000,
            }),
        );
        expect(st).to.include({
            targetTemp: 100,
            speed: 3,
            cookMode: 'steam',
            direction: 'right',
            remainingSeconds: 120,
        });
        expect(st.problems).to.deep.equal([]);
        const missing = decodeExtraInfo(JSON.stringify({ command: 1, temperature: -1, speed: -1 }));
        expect(missing.targetTemp).to.equal(undefined);
        expect(missing.speed).to.equal(undefined);
    });

    it('notes a foreign command but still evaluates', () => {
        const st = decodeExtraInfo(JSON.stringify({ command: 0, commandType: 'STOP' }));
        expect(st.problems.join()).to.contain('command=0');
        expect(st.commandType).to.equal('stop');
    });

    it('recipe fields', () => {
        const st = decodeExtraInfo(
            JSON.stringify({
                command: 1,
                commandType: 'RUNNING',
                type: 1,
                cookMode: 4,
                recipeID: 57325,
                recipeName: 'Kartoffeln kochen',
                recipeImage: 'https://example.invalid/bild.jpg',
                currentServingSizeId: 1,
                stepIndex: 8,
                temperature: 120,
                speed: 1,
            }),
        );
        expect(st).to.include({ recipeId: 57325, recipeName: 'Kartoffeln kochen', servingSizeId: 1, stepIndex: 8 });
        const manual = decodeExtraInfo(JSON.stringify({ command: 1, commandType: 'RUNNING', type: 2, recipeID: 0 }));
        expect(manual.recipeId).to.equal(undefined);
        expect(manual.recipeName).to.equal(undefined);
    });

    it('all observed commandType values', () => {
        for (const ct of ['DONE', 'RECIPE_DONE', 'STEP_DONE', 'STEP_STOP', 'PREPARE']) {
            expect(decodeExtraInfo(JSON.stringify({ command: 1, commandType: ct })).commandType).to.equal(
                ct.toLowerCase(),
            );
        }
    });

    it('derives elapsed time when runningTime is missing', () => {
        const st = decodeExtraInfo(
            JSON.stringify({ command: 1, isUpwardTimer: false, remainingTime: 202000, totalTime: 332000 }),
        );
        expect([st.remainingSeconds, st.totalSeconds, st.elapsedSeconds]).to.deep.equal([202, 332, 130]);
    });

    it('countdown: runningTime equal to remainingTime (real Smart frame) is ignored for the elapsed time', () => {
        const st = decodeExtraInfo(
            JSON.stringify({
                command: 1,
                commandType: 'RUNNING',
                isUpwardTimer: false,
                remainingTime: 215239,
                runningTime: 215239,
                totalTime: 360000,
            }),
        );
        expect([st.remainingSeconds, st.totalSeconds, st.elapsedSeconds]).to.deep.equal([215, 360, 145]);
    });

    it('rejects garbage', () => {
        for (const bad of ['', 'kein json', '[1,2]']) {
            expect(() => decodeExtraInfo(bad)).to.throw(McStatusError);
        }
    });
});

describe('decodeStatus (both sources)', () => {
    it('extraInfo wins, frame fills gaps', () => {
        const st = decodeStatus(
            mc3Frame({ temp: 4, speed: 6, min: 1, sec: 5 }),
            JSON.stringify({ commandType: 'RUNNING' }),
        );
        expect(st).to.include({ commandType: 'running', targetTemp: 50, speed: 3, remainingSeconds: 65 });
        expect(st.sources).to.have.members(['extraInfo', 'mc3']);
    });

    it('byte 19 beats unknown cookMode 124', () => {
        const st = decodeStatus(
            mc3Frame({ speed: 8, mode: 5, min: 2 }),
            JSON.stringify({ command: 1, cookMode: 124, commandType: 'RUNNING' }),
        );
        expect(st.deviceMode).to.equal('knead');
        expect(st.cookMode).to.equal(undefined);
    });

    it('never throws', () => {
        const st = decodeStatus('voelliger murks', 'auch kein json');
        expect(st.problems.some(p => p.startsWith('extraInfo'))).to.equal(true);
        expect(st.problems.some(p => p.startsWith('hexCommand'))).to.equal(true);
        expect(decodeStatus().problems).to.deep.equal(['no usable source']);
    });

    it('full chain from raw bytes', () => {
        const msg = decodeDeviceStatus(
            answer({
                userId: 1234567,
                deviceModel: 'MC3.0',
                iotConnectionStatus: 'CONNECT',
                hexCommand: mc3Frame({ temp: 10, speed: 5, min: 3, sec: 20 }),
                extraInfo: JSON.stringify({
                    commandType: 'RUNNING',
                    cookMode: 3,
                    isPreHeat: false,
                    isUpwardTimer: false,
                }),
            }),
        );
        const st = decodeStatus(msg.hexCommand, msg.extraInfo);
        expect(st).to.include({
            commandType: 'running',
            cookMode: 'manual',
            targetTemp: 80,
            speed: 2.5,
            remainingSeconds: 200,
            isCountdown: true,
        });
        expect(st.problems).to.deep.equal([]);
    });
});

describe('formatDuration', () => {
    it('formats seconds', () => {
        expect(formatDuration(0)).to.equal('00:00');
        expect(formatDuration(65)).to.equal('01:05');
        expect(formatDuration(3725)).to.equal('1:02:05');
        expect(formatDuration(undefined)).to.equal('');
    });
});

describe('cleaning program (live frame MC3.0)', () => {
    it('is decoded as mode clean', () => {
        const st = decodeStatus(
            'AA0025024F4200B80802040000000000140000070000000000000126000000000000000000C0',
            '{"commandType":"RUNNING","cookMode":122,"remainingTime":98000,"speed":10,"temperature":50,"totalTime":105000,"type":2}',
        );
        expect(st.deviceMode).to.equal('clean');
        expect(st.cookMode).to.equal('clean');
    });
});

// Anonymized Compact frames (2 min, 50 °C, speed 1) from ha-monsieur-cuisine PR 7 by giuseppe-falco (MIT).
const COMPACT_EXTRA = '{"command":1,"commandType":"START","cookMode":3,"timeStamp":1796040432641}';
const COMPACT_RUNNING =
    '{"main":"5AA5D910004E000D00020701FFFFFFFF0000010203780000020202000103020301320005020102070206000000000000080203010000090201010E020100110203210000100205FFFFFFFF000B020100060203000000","footer":"25000000000000000000000000000000"}';
const COMPACT_DONE =
    '{"main":"5AA50B10004E000D00020701FFFFFFFF0000010203000000020202000003020301000005020100070206000000000000080203010000090201010E020100110203000000100205FFFFFFFF000B020100060203000000","footer":"45000000000000000000000000000000"}';

describe('Compact (MC0.5) TLV frame', () => {
    it('state and plain speed come from the frame', () => {
        const st = decodeStatus(COMPACT_RUNNING, COMPACT_EXTRA, 'MC0.5');
        expect(st.commandType).to.equal('running');
        expect(st.speed).to.equal(1);
        expect(st.targetTemp).to.equal(50);
        expect(st.remainingSeconds).to.equal(33);
        expect(st.totalSeconds).to.equal(120);
        expect(st.direction).to.equal('right');
        expect(st.deviceMode).to.equal('manual');
        expect(st.recipeId).to.equal(undefined);
    });

    it('after the end extraInfo still says START, the frame says prepare', () => {
        const st = decodeStatus(COMPACT_DONE, COMPACT_EXTRA, 'MC0.5');
        expect(st.commandType).to.equal('prepare');
        expect(st.remainingSeconds).to.equal(0);
    });

    it('without model the behaviour is unchanged (extraInfo wins, speed halved)', () => {
        const st = decodeStatus(COMPACT_RUNNING, COMPACT_EXTRA);
        expect(st.commandType).to.equal('start');
        expect(st.speed).to.equal(0.5);
    });

    it('footer and broken frames do not throw', () => {
        expect(decodeStatus('{"footer":"25"}', undefined, 'MC0.5').problems.join()).to.contain('no TLV main frame');
        expect(decodeStatus('{"main":"5AA5zz"}', undefined, 'MC0.5').problems.join()).to.contain('hexCommand');
    });
});
