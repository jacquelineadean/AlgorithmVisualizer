// @vitest-environment node
import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { sha3_256, sha3_512, shake128, shake256, toHex } from './keccak';
import {
    PARAMETER_SETS,
    Q,
    ZETAS,
    compress,
    decaps,
    decompress,
    encaps,
    encapsulationKeyIsValid,
    keyGen,
    multiplyNtts,
    ntt,
    nttInverse,
    sizes,
} from './fips203';

const bytes = (length, seed) => Uint8Array.from({ length }, (_, i) => (i * 31 + seed * 17 + 7) & 0xff);
const nodeName = (name) => name.toLowerCase();

describe('Keccak against OpenSSL', () => {
    const inputs = [new Uint8Array(0), bytes(1, 1), bytes(135, 2), bytes(136, 3), bytes(500, 4)];

    it('SHA3-256 and SHA3-512 match', () => {
        for (const input of inputs) {
            expect(toHex(sha3_256(input))).toBe(
                crypto.createHash('sha3-256').update(input).digest('hex')
            );
            expect(toHex(sha3_512(input))).toBe(
                crypto.createHash('sha3-512').update(input).digest('hex')
            );
        }
    });

    it('SHAKE128 and SHAKE256 match across several output blocks', () => {
        for (const input of inputs) {
            expect(toHex(shake128(input)(400))).toBe(
                crypto.createHash('shake128', { outputLength: 400 }).update(input).digest('hex')
            );
            expect(toHex(shake256(input)(300))).toBe(
                crypto.createHash('shake256', { outputLength: 300 }).update(input).digest('hex')
            );
        }
    });

    it('squeezing in pieces equals squeezing at once', () => {
        const squeeze = shake128(bytes(40, 9));
        const pieces = [...squeeze(3), ...squeeze(200), ...squeeze(97)];
        expect(toHex(pieces)).toBe(toHex(shake128(bytes(40, 9))(300)));
    });
});

describe('ML-KEM arithmetic', () => {
    it('uses 17 as a primitive 256th root of unity', () => {
        expect(ZETAS[1]).toBe(1729); // 17^64 mod 3329, FIPS 203 Appendix A
        let power = 1;
        for (let i = 0; i < 128; i++) power = (power * 17) % Q;
        expect(power).toBe(Q - 1);
    });

    it('inverts the NTT', () => {
        const f = Array.from({ length: 256 }, (_, i) => (i * 911 + 5) % Q);
        expect(nttInverse(ntt(f))).toEqual(f);
    });

    it('multiplies in the NTT domain like schoolbook multiplication mod x^256 + 1', () => {
        const f = Array.from({ length: 256 }, (_, i) => (i * 37 + 1) % Q);
        const g = Array.from({ length: 256 }, (_, i) => (i * i + 3) % Q);
        const schoolbook = new Array(256).fill(0);
        for (let i = 0; i < 256; i++) {
            for (let j = 0; j < 256; j++) {
                const sign = i + j >= 256 ? -1 : 1;
                const index = (i + j) % 256;
                schoolbook[index] = (((schoolbook[index] + sign * f[i] * g[j]) % Q) + Q) % Q;
            }
        }
        expect(nttInverse(multiplyNtts(ntt(f), ntt(g)))).toEqual(schoolbook);
    });

    it('bounds the compression error by q / 2^(d+1), rounded', () => {
        for (const d of [1, 4, 5, 10, 11]) {
            const bound = Math.round(Q / 2 ** (d + 1));
            for (let x = 0; x < Q; x++) {
                const back = decompress(compress(x, d), d);
                const error = Math.min((x - back + Q) % Q, (back - x + Q) % Q);
                expect(error).toBeLessThanOrEqual(bound);
            }
        }
    });
});

describe('ML-KEM against OpenSSL 3.5', () => {
    for (const params of Object.values(PARAMETER_SETS)) {
        const expected = sizes(params);

        it(`${params.name}: byte lengths match the standard and OpenSSL`, () => {
            const table = {
                'ML-KEM-512': [800, 1632, 768],
                'ML-KEM-768': [1184, 2400, 1088],
                'ML-KEM-1024': [1568, 3168, 1568],
            }[params.name];
            expect([expected.encapsulationKey, expected.decapsulationKey, expected.ciphertext]).toEqual(table);

            const { encapsulationKey, decapsulationKey } = keyGen(params, bytes(32, 1), bytes(32, 2));
            expect(encapsulationKey.length).toBe(expected.encapsulationKey);
            expect(decapsulationKey.length).toBe(expected.decapsulationKey);

            const pair = crypto.generateKeyPairSync(nodeName(params.name));
            const theirs = crypto.encapsulate(pair.publicKey);
            expect(theirs.ciphertext.length).toBe(expected.ciphertext);
            expect(theirs.sharedKey.length).toBe(expected.sharedSecret);
        });

        it(`${params.name}: OpenSSL decapsulates this module's ciphertext`, () => {
            const pair = crypto.generateKeyPairSync(nodeName(params.name));
            const spki = pair.publicKey.export({ format: 'der', type: 'spki' });
            const encapsulationKey = new Uint8Array(spki.subarray(spki.length - expected.encapsulationKey));
            expect(encapsulationKeyIsValid(params, encapsulationKey)).toBe(true);

            const ours = encaps(params, encapsulationKey, bytes(32, 3));
            const theirs = crypto.decapsulate(pair.privateKey, ours.ciphertext);
            expect(toHex(theirs)).toBe(toHex(ours.sharedSecret));
        });

        it(`${params.name}: this module decapsulates OpenSSL's ciphertext`, () => {
            const pair = crypto.generateKeyPairSync(nodeName(params.name));
            const pkcs8 = pair.privateKey.export({ format: 'der', type: 'pkcs8' });
            // OpenSSL writes the expanded decapsulation key last.
            const decapsulationKey = new Uint8Array(pkcs8.subarray(pkcs8.length - expected.decapsulationKey));
            const theirs = crypto.encapsulate(pair.publicKey);
            const ours = decaps(params, decapsulationKey, new Uint8Array(theirs.ciphertext));
            expect(ours.accepted).toBe(true);
            expect(toHex(ours.sharedSecret)).toBe(toHex(theirs.sharedKey));
        });

        it(`${params.name}: a changed ciphertext yields a different key, never an error`, () => {
            const { encapsulationKey, decapsulationKey } = keyGen(params, bytes(32, 4), bytes(32, 5));
            const { sharedSecret, ciphertext } = encaps(params, encapsulationKey, bytes(32, 6));
            const honest = decaps(params, decapsulationKey, ciphertext);
            expect(honest.accepted).toBe(true);
            expect(toHex(honest.sharedSecret)).toBe(toHex(sharedSecret));

            const tampered = Uint8Array.from(ciphertext);
            tampered[10] ^= 1;
            const rejected = decaps(params, decapsulationKey, tampered);
            expect(rejected.accepted).toBe(false);
            expect(rejected.sharedSecret.length).toBe(32);
            expect(toHex(rejected.sharedSecret)).not.toBe(toHex(sharedSecret));
            // Implicit rejection is deterministic: the same bad input gives the same key.
            expect(toHex(decaps(params, decapsulationKey, tampered).sharedSecret)).toBe(
                toHex(rejected.sharedSecret)
            );
        });
    }

    it('rejects an encapsulation key with a coefficient of q or more', () => {
        const params = PARAMETER_SETS['ML-KEM-768'];
        const { encapsulationKey } = keyGen(params, bytes(32, 7), bytes(32, 8));
        expect(encapsulationKeyIsValid(params, encapsulationKey)).toBe(true);
        const bad = Uint8Array.from(encapsulationKey);
        bad[0] = 0xff;
        bad[1] |= 0x0f; // first coefficient becomes 4095
        expect(encapsulationKeyIsValid(params, bad)).toBe(false);
    });
});
