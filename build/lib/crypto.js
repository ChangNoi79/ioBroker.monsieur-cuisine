"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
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
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var crypto_exports = {};
__export(crypto_exports, {
  decryptLoginResponse: () => decryptLoginResponse,
  encryptLoginPayload: () => encryptLoginPayload
});
module.exports = __toCommonJS(crypto_exports);
var import_node_crypto = require("node:crypto");
function encryptLoginPayload(plaintext, publicKeyB64) {
  const key = (0, import_node_crypto.randomBytes)(32);
  const iv = (0, import_node_crypto.randomBytes)(16);
  const cipher = (0, import_node_crypto.createCipheriv)("aes-256-cbc", key, iv);
  const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const encryptedKey = (0, import_node_crypto.publicEncrypt)(
    {
      key: (0, import_node_crypto.createPublicKey)({ key: Buffer.from(publicKeyB64, "base64"), format: "der", type: "spki" }),
      padding: import_node_crypto.constants.RSA_PKCS1_PADDING
    },
    key
  );
  return {
    payload: ct.toString("base64"),
    iv: iv.toString("base64"),
    xAppAes: encryptedKey.toString("base64"),
    key
  };
}
function decryptLoginResponse(payloadB64, ivB64, key) {
  const decipher = (0, import_node_crypto.createDecipheriv)("aes-256-cbc", key, Buffer.from(ivB64, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(payloadB64, "base64")), decipher.final()]);
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  decryptLoginResponse,
  encryptLoginPayload
});
//# sourceMappingURL=crypto.js.map
