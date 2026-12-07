/**
 * Live status stream of the device via gRPC (mc-grpc.tecpal.com).
 *
 * Ported from ha-monsieur-cuisine (mcbridge/grpcstatus.py + status.proto), MIT License,
 * Copyright (c) 2026 MrVain74.
 *
 * No generated stubs: both messages contain only integers and strings, so the
 * protobuf wire format is encoded and decoded by hand (see status.proto in the
 * original project for the field numbers).
 */
import { randomUUID } from 'node:crypto';
import * as grpc from '@grpc/grpc-js';
import type { Timers } from './timers';

export const GRPC_HOST = 'mc-grpc.tecpal.com:443';
export const METHOD_LOGIN_DEVICE_STATUS = '/com.tecpal.grpc.status.server.StatusService/loginDeviceStatus';

/** How we introduce ourselves to the service – honestly as ioBroker. */
export const COMPANION_APP_MODEL = 'ioBroker';
export const COMPANION_APP_NAME = 'iobroker.monsieur-cuisine';

/**
 * Channel keepalive: the stream is often idle for hours (device off). Without pings
 * a dead TCP connection (NAT/idle timeout) would go unnoticed.
 */
export const CHANNEL_OPTIONS: grpc.ChannelOptions = {
    'grpc.keepalive_time_ms': 60_000,
    'grpc.keepalive_timeout_ms': 20_000,
    'grpc.keepalive_permit_without_calls': 1,
    'grpc.http2.max_pings_without_data': 0,
};

// --- protobuf wire format, only what is needed ---------------------------------

/** Unsigned varint; negative int64 values as 64-bit two's complement. */
export function varint(value: bigint | number): Buffer {
    let v = BigInt(value);
    if (v < 0n) {
        v += 1n << 64n;
    }
    const out: number[] = [];
    for (;;) {
        const byte = Number(v & 0x7fn);
        v >>= 7n;
        if (v) {
            out.push(byte | 0x80);
        } else {
            out.push(byte);
            return Buffer.from(out);
        }
    }
}

/** Reads a varint at position i, returns [value, next position]. */
export function readVarint(buf: Buffer, i: number): [bigint, number] {
    let shift = 0n;
    let value = 0n;
    while (i < buf.length) {
        const byte = buf[i++];
        value |= BigInt(byte & 0x7f) << shift;
        if (!(byte & 0x80)) {
            return [value, i];
        }
        shift += 7n;
        if (shift > 63n) {
            break;
        }
    }
    throw new Error('truncated varint');
}

function tag(field: number, wire: number): Buffer {
    return varint((field << 3) | wire);
}

function stringField(field: number, text: string): Buffer {
    const raw = Buffer.from(text, 'utf8');
    return Buffer.concat([tag(field, 2), varint(raw.length), raw]);
}

function int64Field(field: number, value: bigint | number): Buffer {
    return Buffer.concat([tag(field, 0), varint(value)]);
}

/**
 * Encodes `InOutRequest { int64 userId=1; string companionAppId=2; string companionAppModel=3; string companionAppName=4; }`.
 *
 * @param userId user id (decimal string or number)
 * @param companionAppId persistent UUID of this "app"
 * @param appModel companion app model
 * @param appName companion app name
 */
export function encodeInOutRequest(
    userId: string | number | bigint,
    companionAppId: string,
    appModel = COMPANION_APP_MODEL,
    appName = COMPANION_APP_NAME,
): Buffer {
    return Buffer.concat([
        int64Field(1, BigInt(userId)),
        stringField(2, companionAppId || ''),
        stringField(3, appModel),
        stringField(4, appName),
    ]);
}

/** `DeviceStatusResponse` – fields 1–10 of status.proto. */
export interface DeviceStatus {
    userId: string;
    deviceId: string;
    hexCommand: string;
    eventTimestamp: number;
    iotConnectionStatus: string;
    appConnectingId: string;
    extraInfo: string;
    deviceCustomName: string;
    deviceModel: string;
    deviceType: number;
}

export function emptyDeviceStatus(): DeviceStatus {
    return {
        userId: '0',
        deviceId: '',
        hexCommand: '',
        eventTimestamp: 0,
        iotConnectionStatus: '',
        appConnectingId: '',
        extraInfo: '',
        deviceCustomName: '',
        deviceModel: '',
        deviceType: 0,
    };
}

/** Field number → [property, kind] */
const FIELDS: Record<number, [keyof DeviceStatus, 'string' | 'bigstr' | 'number']> = {
    1: ['userId', 'bigstr'],
    2: ['deviceId', 'string'],
    3: ['hexCommand', 'string'],
    4: ['eventTimestamp', 'number'],
    5: ['iotConnectionStatus', 'string'],
    6: ['appConnectingId', 'string'],
    7: ['extraInfo', 'string'],
    8: ['deviceCustomName', 'string'],
    9: ['deviceModel', 'string'],
    10: ['deviceType', 'number'],
};

/** Bytes → DeviceStatus. Unknown fields are skipped. */
export function decodeDeviceStatus(raw: Buffer): DeviceStatus {
    const st = emptyDeviceStatus() as unknown as Record<string, string | number>;
    let i = 0;
    while (i < raw.length) {
        const [key, next] = readVarint(raw, i);
        i = next;
        const field = Number(key >> 3n);
        const wire = Number(key & 7n);
        const def = FIELDS[field];
        if (wire === 0) {
            const [value, n2] = readVarint(raw, i);
            i = n2;
            if (def && def[1] === 'bigstr') {
                st[def[0]] = value.toString();
            } else if (def && def[1] === 'number') {
                st[def[0]] = Number(value);
            }
        } else if (wire === 2) {
            const [len, n2] = readVarint(raw, i);
            const end = n2 + Number(len);
            if (end > raw.length) {
                throw new Error('truncated length-delimited field');
            }
            if (def && def[1] === 'string') {
                st[def[0]] = raw.subarray(n2, end).toString('utf8');
            }
            i = end;
        } else if (wire === 5) {
            i += 4;
        } else if (wire === 1) {
            i += 8;
        } else {
            throw new Error(`unknown wire type ${wire}`);
        }
    }
    return st as unknown as DeviceStatus;
}

/** Device reports itself online. */
export function isConnected(st: DeviceStatus): boolean {
    return st.iotConnectionStatus.toUpperCase() === 'CONNECT';
}

// --- stream ---------------------------------------------------------------------

export interface StreamHandlers {
    onData(status: DeviceStatus): void;
    /** Server accepted the call (response headers received). */
    onOpen?(): void;
    /** Stream ended. `error` is set if it ended with an error status. */
    onEnd(error?: Error & { code?: number }): void;
}

export interface StreamHandle {
    cancel(): void;
}

/** Opens a live stream; returns a handle to cancel it. */
export type OpenStreamFn = (
    jwt: string,
    userId: string,
    companionAppId: string,
    handlers: StreamHandlers,
    timers: Timers,
) => StreamHandle;

/**
 * Subscribes to `loginDeviceStatus` (server stream) using @grpc/grpc-js.
 * The caller is responsible for reconnecting and token refresh.
 *
 * @param jwt Tecpal JWT
 * @param userId user id
 * @param companionAppId persistent app id
 * @param handlers callbacks
 * @param host gRPC host
 */
export function openGrpcStream(
    jwt: string,
    userId: string,
    companionAppId: string,
    handlers: StreamHandlers,
    timers: Timers,
    host = GRPC_HOST,
): StreamHandle {
    const client = new grpc.Client(host, grpc.credentials.createSsl(), CHANNEL_OPTIONS);
    const md = new grpc.Metadata();
    md.set('authorization', `Bearer ${jwt}`);
    md.set('x-request-id', randomUUID());
    let finished = false;
    const finish = (err?: Error & { code?: number }): void => {
        if (finished) {
            return;
        }
        finished = true;
        client.close();
        handlers.onEnd(err);
    };
    const call = client.makeServerStreamRequest<Buffer, Buffer>(
        METHOD_LOGIN_DEVICE_STATUS,
        (b: Buffer) => b,
        (b: Buffer) => b,
        encodeInOutRequest(userId, companionAppId),
        md,
    );
    let opened = false;
    const open = (): void => {
        if (!opened && !finished) {
            opened = true;
            handlers.onOpen?.();
        }
    };
    call.on('metadata', open);
    // The server sends headers only with the first message, which never comes while the
    // appliance is switched off. Channel ready + no error status within a few seconds
    // (token errors arrive at once) counts as connected.
    client.waitForReady(Date.now() + 30_000, err => {
        if (!err && !finished) {
            timers.start(open, 3000);
        }
    });
    call.on('data', (raw: Buffer) => {
        let st: DeviceStatus;
        try {
            st = decodeDeviceStatus(raw);
        } catch (err) {
            finish(new Error(`undecodable message: ${(err as Error).message}`));
            call.cancel();
            return;
        }
        handlers.onData(st);
    });
    call.on('error', (err: grpc.ServiceError) => finish(err));
    call.on('status', (s: grpc.StatusObject) => {
        if (s.code === grpc.status.OK) {
            finish();
        } else {
            const e = new Error(`gRPC status ${s.code}: ${s.details}`) as Error & { code?: number };
            e.code = s.code;
            finish(e);
        }
    });
    call.on('end', () => {
        // 'status' follows with the final code; fall back if it does not come. After cancel()
        // nothing is left to do, and the adapter may already be shutting down (no new timers).
        if (!finished) {
            timers.start(() => finish(), 1000);
        }
    });
    return {
        cancel: () => {
            if (!finished) {
                finished = true;
                call.cancel();
                client.close();
            }
        },
    };
}

/** gRPC status codes meaning "token rejected". */
export function isAuthStatus(code: number | undefined): boolean {
    return code === grpc.status.UNAUTHENTICATED || code === grpc.status.PERMISSION_DENIED;
}
