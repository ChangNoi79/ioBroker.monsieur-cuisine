/**
 * Encryption for the Monsieur Cuisine app login.
 *
 * Ported from ha-monsieur-cuisine (mcbridge/crypto.py), MIT License,
 * Copyright (c) 2026 MrVain74.
 *
 * The login body is encrypted with AES-256-CBC (PKCS7 padding) using a random
 * key and IV. The AES key itself is encrypted with the server's RSA public key
 * (PKCS#1 v1.5). Everything travels Base64 encoded.
 */
import { constants, createCipheriv, createDecipheriv, createPublicKey, publicEncrypt, randomBytes } from 'node:crypto';

export interface EncryptedLoginPayload {
    /** AES-encrypted body, Base64 */
    payload: string;
    /** AES IV, Base64 */
    iv: string;
    /** RSA-encrypted AES key, Base64 (header `x-app-aes`) */
    xAppAes: string;
    /** The plain AES key, needed to decrypt the response */
    key: Buffer;
}

/**
 * Encrypts the login body for `POST /api/v2/users/login`.
 *
 * @param plaintext JSON body as bytes
 * @param publicKeyB64 server public key (Base64 encoded DER / SPKI)
 */
export function encryptLoginPayload(plaintext: Buffer, publicKeyB64: string): EncryptedLoginPayload {
    const key = randomBytes(32);
    const iv = randomBytes(16);
    const cipher = createCipheriv('aes-256-cbc', key, iv);
    const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const encryptedKey = publicEncrypt(
        {
            key: createPublicKey({ key: Buffer.from(publicKeyB64, 'base64'), format: 'der', type: 'spki' }),
            padding: constants.RSA_PKCS1_PADDING,
        },
        key,
    );
    return {
        payload: ct.toString('base64'),
        iv: iv.toString('base64'),
        xAppAes: encryptedKey.toString('base64'),
        key,
    };
}

/**
 * Decrypts the `data.payload` of the login response with the same AES key.
 *
 * @param payloadB64 encrypted payload, Base64
 * @param ivB64 IV, Base64
 * @param key AES key used for the request
 */
export function decryptLoginResponse(payloadB64: string, ivB64: string, key: Buffer): Buffer {
    const decipher = createDecipheriv('aes-256-cbc', key, Buffer.from(ivB64, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(payloadB64, 'base64')), decipher.final()]);
}
