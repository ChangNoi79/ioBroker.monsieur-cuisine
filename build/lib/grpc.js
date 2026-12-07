"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var grpc_exports = {};
__export(grpc_exports, {
  CHANNEL_OPTIONS: () => CHANNEL_OPTIONS,
  COMPANION_APP_MODEL: () => COMPANION_APP_MODEL,
  COMPANION_APP_NAME: () => COMPANION_APP_NAME,
  GRPC_HOST: () => GRPC_HOST,
  METHOD_LOGIN_DEVICE_STATUS: () => METHOD_LOGIN_DEVICE_STATUS,
  decodeDeviceStatus: () => decodeDeviceStatus,
  emptyDeviceStatus: () => emptyDeviceStatus,
  encodeInOutRequest: () => encodeInOutRequest,
  isAuthStatus: () => isAuthStatus,
  isConnected: () => isConnected,
  openGrpcStream: () => openGrpcStream,
  readVarint: () => readVarint,
  varint: () => varint
});
module.exports = __toCommonJS(grpc_exports);
var import_node_crypto = require("node:crypto");
var grpc = __toESM(require("@grpc/grpc-js"));
const GRPC_HOST = "mc-grpc.tecpal.com:443";
const METHOD_LOGIN_DEVICE_STATUS = "/com.tecpal.grpc.status.server.StatusService/loginDeviceStatus";
const COMPANION_APP_MODEL = "ioBroker";
const COMPANION_APP_NAME = "iobroker.monsieur-cuisine";
const CHANNEL_OPTIONS = {
  "grpc.keepalive_time_ms": 6e4,
  "grpc.keepalive_timeout_ms": 2e4,
  "grpc.keepalive_permit_without_calls": 1,
  "grpc.http2.max_pings_without_data": 0
};
function varint(value) {
  let v = BigInt(value);
  if (v < 0n) {
    v += 1n << 64n;
  }
  const out = [];
  for (; ; ) {
    const byte = Number(v & 0x7fn);
    v >>= 7n;
    if (v) {
      out.push(byte | 128);
    } else {
      out.push(byte);
      return Buffer.from(out);
    }
  }
}
function readVarint(buf, i) {
  let shift = 0n;
  let value = 0n;
  while (i < buf.length) {
    const byte = buf[i++];
    value |= BigInt(byte & 127) << shift;
    if (!(byte & 128)) {
      return [value, i];
    }
    shift += 7n;
    if (shift > 63n) {
      break;
    }
  }
  throw new Error("truncated varint");
}
function tag(field, wire) {
  return varint(field << 3 | wire);
}
function stringField(field, text) {
  const raw = Buffer.from(text, "utf8");
  return Buffer.concat([tag(field, 2), varint(raw.length), raw]);
}
function int64Field(field, value) {
  return Buffer.concat([tag(field, 0), varint(value)]);
}
function encodeInOutRequest(userId, companionAppId, appModel = COMPANION_APP_MODEL, appName = COMPANION_APP_NAME) {
  return Buffer.concat([
    int64Field(1, BigInt(userId)),
    stringField(2, companionAppId || ""),
    stringField(3, appModel),
    stringField(4, appName)
  ]);
}
function emptyDeviceStatus() {
  return {
    userId: "0",
    deviceId: "",
    hexCommand: "",
    eventTimestamp: 0,
    iotConnectionStatus: "",
    appConnectingId: "",
    extraInfo: "",
    deviceCustomName: "",
    deviceModel: "",
    deviceType: 0
  };
}
const FIELDS = {
  1: ["userId", "bigstr"],
  2: ["deviceId", "string"],
  3: ["hexCommand", "string"],
  4: ["eventTimestamp", "number"],
  5: ["iotConnectionStatus", "string"],
  6: ["appConnectingId", "string"],
  7: ["extraInfo", "string"],
  8: ["deviceCustomName", "string"],
  9: ["deviceModel", "string"],
  10: ["deviceType", "number"]
};
function decodeDeviceStatus(raw) {
  const st = emptyDeviceStatus();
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
      if (def && def[1] === "bigstr") {
        st[def[0]] = value.toString();
      } else if (def && def[1] === "number") {
        st[def[0]] = Number(value);
      }
    } else if (wire === 2) {
      const [len, n2] = readVarint(raw, i);
      const end = n2 + Number(len);
      if (end > raw.length) {
        throw new Error("truncated length-delimited field");
      }
      if (def && def[1] === "string") {
        st[def[0]] = raw.subarray(n2, end).toString("utf8");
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
  return st;
}
function isConnected(st) {
  return st.iotConnectionStatus.toUpperCase() === "CONNECT";
}
function openGrpcStream(jwt, userId, companionAppId, handlers, timers, host = GRPC_HOST) {
  const client = new grpc.Client(host, grpc.credentials.createSsl(), CHANNEL_OPTIONS);
  const md = new grpc.Metadata();
  md.set("authorization", `Bearer ${jwt}`);
  md.set("x-request-id", (0, import_node_crypto.randomUUID)());
  let finished = false;
  const finish = (err) => {
    if (finished) {
      return;
    }
    finished = true;
    client.close();
    handlers.onEnd(err);
  };
  const call = client.makeServerStreamRequest(
    METHOD_LOGIN_DEVICE_STATUS,
    (b) => b,
    (b) => b,
    encodeInOutRequest(userId, companionAppId),
    md
  );
  let opened = false;
  const open = () => {
    var _a;
    if (!opened && !finished) {
      opened = true;
      (_a = handlers.onOpen) == null ? void 0 : _a.call(handlers);
    }
  };
  call.on("metadata", open);
  client.waitForReady(Date.now() + 3e4, (err) => {
    if (!err && !finished) {
      timers.start(open, 3e3);
    }
  });
  call.on("data", (raw) => {
    let st;
    try {
      st = decodeDeviceStatus(raw);
    } catch (err) {
      finish(new Error(`undecodable message: ${err.message}`));
      call.cancel();
      return;
    }
    handlers.onData(st);
  });
  call.on("error", (err) => finish(err));
  call.on("status", (s) => {
    if (s.code === grpc.status.OK) {
      finish();
    } else {
      const e = new Error(`gRPC status ${s.code}: ${s.details}`);
      e.code = s.code;
      finish(e);
    }
  });
  call.on("end", () => {
    if (!finished) {
      timers.start(() => finish(), 1e3);
    }
  });
  return {
    cancel: () => {
      if (!finished) {
        finished = true;
        call.cancel();
        client.close();
      }
    }
  };
}
function isAuthStatus(code) {
  return code === grpc.status.UNAUTHENTICATED || code === grpc.status.PERMISSION_DENIED;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  CHANNEL_OPTIONS,
  COMPANION_APP_MODEL,
  COMPANION_APP_NAME,
  GRPC_HOST,
  METHOD_LOGIN_DEVICE_STATUS,
  decodeDeviceStatus,
  emptyDeviceStatus,
  encodeInOutRequest,
  isAuthStatus,
  isConnected,
  openGrpcStream,
  readVarint,
  varint
});
//# sourceMappingURL=grpc.js.map
