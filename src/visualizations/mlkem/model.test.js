import { describe, expect, it } from 'vitest';
import {
    DU,
    DV,
    ETAS,
    MODULI,
    N,
    centered,
    compress,
    decaps,
    decompress,
    dot,
    failureRate,
    half,
    keyGen,
    matVec,
    parameterTable,
    polyAdd,
    polyMul,
    runReal,
    runToy,
    transpose,
} from './model';

const seeds = Array.from({ length: 60 }, (_, i) => i + 1);

describe('toy ring arithmetic', () => {
    it('wraps x^n to −1', () => {
        const x = [0, 1, 0, 0, 0, 0, 0, 0];
        const top = [0, 0, 0, 0, 0, 0, 0, 1]; // x^7
        expect(polyMul(x, top, 3329)).toEqual([3328, 0, 0, 0, 0, 0, 0, 0]);
    });

    it('multiplies commutatively and distributes over addition', () => {
        const q = 3329;
        const { A, s, e } = keyGen({ q, eta: 2, seed: 5 });
        const [a, b] = A[0];
        expect(polyMul(a, b, q)).toEqual(polyMul(b, a, q));
        expect(polyMul(a, polyAdd(s[0], e[0], q), q)).toEqual(
            polyAdd(polyMul(a, s[0], q), polyMul(a, e[0], q), q)
        );
    });

    it('encodes a 1 bit as 1665 when q = 3329', () => {
        expect(half(3329)).toBe(1665);
        expect(compress(1665, 1, 3329)).toBe(1);
        expect(compress(0, 1, 3329)).toBe(0);
    });

    it('keeps the secrets inside ±eta and the public key t = As + e', () => {
        for (const q of MODULI) {
            for (const eta of ETAS) {
                const { A, s, e, t } = keyGen({ q, eta, seed: 11 });
                for (const poly of [...s, ...e]) {
                    for (const x of poly) expect(Math.abs(centered(x, q))).toBeLessThanOrEqual(eta);
                }
                expect(t).toEqual(matVec(A, s, q).map((poly, i) => polyAdd(poly, e[i], q)));
            }
        }
    });
});

describe('toy ML-KEM', () => {
    it('gives both sides the same key at standard-like parameters, for every seed', () => {
        for (const seed of seeds) {
            const run = runToy({ q: 3329, eta: 2, seed, tamper: false });
            expect(run.wrongBits).toBe(0);
            expect(run.dec.accepted).toBe(true);
            expect(run.keysMatch).toBe(true);
        }
    });

    it('decomposes the decryption noise exactly', () => {
        for (const q of MODULI) {
            for (const seed of seeds.slice(0, 20)) {
                const run = runToy({ q, eta: 3, seed, tamper: false });
                const expected = run.messageBits.map((bit, i) =>
                    centered(run.dec.w[i] - bit * half(q), q)
                );
                expect(run.noise.total).toEqual(expected);
            }
        }
    });

    it('decodes correctly whenever every noise coefficient is inside q/4', () => {
        for (const q of MODULI) {
            for (const eta of ETAS) {
                for (const seed of seeds.slice(0, 25)) {
                    const run = runToy({ q, eta, seed, tamper: false });
                    if (run.maxNoise < q / 4 - 1) expect(run.wrongBits).toBe(0);
                    if (run.wrongBits > 0) expect(run.maxNoise).toBeGreaterThanOrEqual(q / 4 - 1);
                }
            }
        }
    });

    it('fails visibly when the noise is large for the modulus, and never at q = 3329', () => {
        expect(failureRate({ q: 3329, eta: 2 })).toBe(0);
        expect(failureRate({ q: 97, eta: 6 })).toBeGreaterThan(0.2);
        expect(failureRate({ q: 97, eta: 1 })).toBeLessThan(failureRate({ q: 97, eta: 6 }));
    });

    it('turns a failed decryption into mismatched keys, never an error', () => {
        const failing = seeds
            .map((seed) => runToy({ q: 97, eta: 6, seed, tamper: false }))
            .find((run) => run.wrongBits > 0);
        expect(failing).toBeDefined();
        expect(failing.dec.accepted).toBe(false);
        expect(failing.keysMatch).toBe(false);
        expect(failing.dec.key).toHaveLength(32);
    });

    it('catches a one-step change to the ciphertext that decryption alone would miss', () => {
        for (const seed of seeds.slice(0, 20)) {
            const run = runToy({ q: 3329, eta: 2, seed, tamper: true });
            // The message still decrypts: one step of v is q/16, inside the budget.
            expect(run.wrongBits).toBe(0);
            // The re-encryption check is what notices.
            expect(run.dec.accepted).toBe(false);
            expect(run.keysMatch).toBe(false);
        }
    });

    it('rejects deterministically', () => {
        const run = runToy({ q: 3329, eta: 2, seed: 3, tamper: true });
        const params = { q: 3329, eta: 2 };
        expect(decaps(params, run.keys, run.enc.cu, run.cvSent).key).toBe(run.dec.key);
    });

    it('compresses u nearly losslessly and v to 4 bits', () => {
        const run = runToy({ q: 3329, eta: 2, seed: 8, tamper: false });
        expect(Math.max(...run.enc.cu.flat())).toBeLessThan(2 ** DU);
        expect(Math.max(...run.enc.cv)).toBeLessThan(2 ** DV);
        for (let x = 0; x < 3329; x++) {
            const error = Math.abs(centered(decompress(compress(x, DV, 3329), DV, 3329) - x, 3329));
            expect(error).toBeLessThanOrEqual(104); // round(q / 32)
        }
    });

    it('needs the transpose for u', () => {
        const q = 3329;
        const run = runToy({ q, eta: 2, seed: 2, tamper: false });
        const { A } = run.keys;
        const viaTranspose = matVec(transpose(A), run.enc.r, q);
        const column0 = dot([A[0][0], A[1][0]], run.enc.r, q);
        expect(viaTranspose[0]).toEqual(column0);
        expect(run.messageBits).toHaveLength(N);
    });
});

describe('full-size ML-KEM-768 run', () => {
    const real = runReal(42);

    it('produces the standard byte lengths', () => {
        expect(real.encapsulationKeyBytes).toBe(1184);
        expect(real.decapsulationKeyBytes).toBe(2400);
        expect(real.ciphertextBytes).toBe(1088);
        expect(real.bobKeyHex).toHaveLength(64);
    });

    it('agrees on the key and rejects a flipped bit implicitly', () => {
        expect(real.keysMatch).toBe(true);
        expect(real.tamperedAccepted).toBe(false);
        expect(real.tamperedKeyHex).not.toBe(real.bobKeyHex);
    });

    it('is reproducible from the seed', () => {
        expect(runReal(42).bobKeyHex).toBe(real.bobKeyHex);
        expect(runReal(43).bobKeyHex).not.toBe(real.bobKeyHex);
    });

    it('computes FIPS 203 Table 3 from k, du and dv', () => {
        expect(
            parameterTable().map((row) => [row.name, row.encapsulationKey, row.decapsulationKey, row.ciphertext])
        ).toEqual([
            ['ML-KEM-512', 800, 1632, 768],
            ['ML-KEM-768', 1184, 2400, 1088],
            ['ML-KEM-1024', 1568, 3168, 1568],
        ]);
    });
});
