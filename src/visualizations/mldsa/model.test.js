// @vitest-environment node
import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
    FULL,
    HIGH_VALUES,
    LOW_BOUND,
    PARAMETER_SETS,
    TOY,
    Z_BOUND,
    acceptanceProbability,
    centered,
    challengeBits,
    decompose,
    fullSizeAcceptance,
    highBits,
    highBitsVec,
    infNorm,
    keyGen,
    largestShift,
    leakExperiment,
    lowBits,
    maskStream,
    matVec,
    messageDigest,
    mlDsaSizes,
    passingLowResidues,
    passingMasks,
    polyAdd,
    polyMul,
    sampleInBall,
    sampleMask,
    scaleVec,
    sha256Bytes,
    sign,
    signAttempt,
    toHex,
    vecAdd,
    vecSub,
    verify,
} from './model';
import { mulberry32 } from '../mathlib/random';

const { n: N, q: Q, eta: ETA, tau: TAU, beta: BETA, gamma1: GAMMA1, gamma2: GAMMA2 } = TOY;

const KEY_SEEDS = [1, 2, 3, 7, 11, 42];
const SIGN_SEEDS = [1, 5, 22, 300];
const MESSAGES = ['PQC', 'a', 'Fiat-Shamir with aborts', '32 printable ASCII characters ok'];

const eachCase = (visit) => {
    for (const keySeed of KEY_SEEDS) {
        const key = keyGen(keySeed);
        for (const signSeed of SIGN_SEEDS) {
            for (const message of MESSAGES) visit({ key, keySeed, signSeed, message });
        }
    }
};

const randomPoly = (rand) => Array.from({ length: N }, () => Math.floor(rand() * Q));

describe('ring arithmetic in Z_3329[x]/(x^8 + 1)', () => {
    it('wraps x^8 to −1', () => {
        const x = [0, 1, 0, 0, 0, 0, 0, 0];
        const x7 = [0, 0, 0, 0, 0, 0, 0, 1];
        expect(polyMul(x, x7)).toEqual([Q - 1, 0, 0, 0, 0, 0, 0, 0]);
    });

    it('multiplies commutatively and distributes over addition', () => {
        const rand = mulberry32(9);
        for (let i = 0; i < 20; i++) {
            const [a, b, c] = [randomPoly(rand), randomPoly(rand), randomPoly(rand)];
            expect(polyMul(a, b)).toEqual(polyMul(b, a));
            expect(polyMul(a, polyAdd(b, c))).toEqual(polyAdd(polyMul(a, b), polyMul(a, c)));
        }
    });

    it('centers residues into (−q/2, q/2]', () => {
        expect(centered(0)).toBe(0);
        expect(centered(1664)).toBe(1664);
        expect(centered(1665)).toBe(-1664);
        expect(centered(Q - 2)).toBe(-2);
        expect(infNorm([[3, Q - 5], [0, 4]])).toBe(5);
    });
});

describe('Decompose (FIPS 204 Algorithm 36)', () => {
    it('satisfies the toy parameter relation 2·γ2 | q − 1', () => {
        expect((Q - 1) % (2 * GAMMA2)).toBe(0);
        expect(HIGH_VALUES).toBe(8);
        expect(BETA).toBe(TAU * ETA);
    });

    it('rebuilds every residue from its high and low parts', () => {
        const highs = new Set();
        for (let r = 0; r < Q; r++) {
            const { r1, r0 } = decompose(r);
            expect((((r1 * 2 * GAMMA2 + r0) % Q) + Q) % Q).toBe(r);
            expect(r0).toBeGreaterThanOrEqual(-GAMMA2);
            expect(r0).toBeLessThanOrEqual(GAMMA2);
            highs.add(r1);
        }
        expect([...highs].sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    });

    it('folds the top bucket into r1 = 0 (the q − 1 corner case)', () => {
        expect(decompose(Q - 1)).toEqual({ r1: 0, r0: -1 });
        expect(decompose(Q - 30)).toEqual({ r1: 0, r0: -30 });
        expect(decompose(7 * 416 + 208)).toEqual({ r1: 7, r0: 208 });
        expect(decompose(7 * 416 + 209)).toEqual({ r1: 0, r0: -208 });
    });

    it('splits ordinary values around bucket centres', () => {
        expect(decompose(0)).toEqual({ r1: 0, r0: 0 });
        expect(decompose(208)).toEqual({ r1: 0, r0: 208 });
        expect(decompose(209)).toEqual({ r1: 1, r0: -207 });
        expect(highBits(1336)).toBe(3);
        expect(lowBits(1336)).toBe(88);
    });
});

describe('hashing', () => {
    it('matches the FIPS 180-4 digest of "abc"', () => {
        expect(toHex(sha256Bytes([0x61, 0x62, 0x63]))).toBe(
            'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
        );
    });

    it('matches Node SHA-256 on byte strings of many lengths', () => {
        const rand = mulberry32(4);
        for (const length of [0, 1, 48, 55, 56, 64, 119, 200]) {
            const bytes = Array.from({ length }, () => Math.floor(rand() * 256));
            const expected = crypto.createHash('sha256').update(Buffer.from(bytes)).digest('hex');
            expect(toHex(sha256Bytes(bytes))).toBe(expected);
        }
    });
});

describe('SampleInBall', () => {
    it('returns exactly τ coefficients equal to ±1', () => {
        const rand = mulberry32(12);
        const seen = new Set();
        for (let i = 0; i < 4000; i++) {
            const seed = Array.from({ length: 32 }, () => Math.floor(rand() * 256));
            const c = sampleInBall(seed);
            expect(c).toHaveLength(N);
            expect(c.filter((value) => value !== 0)).toHaveLength(TAU);
            expect(c.every((value) => [-1, 0, 1].includes(value))).toBe(true);
            expect(sampleInBall(seed)).toEqual(c);
            seen.add(c.join(','));
        }
        // C(8, 2) positions times 2^2 signs.
        expect(seen.size).toBe(112);
        expect(Math.round(2 ** challengeBits(N, TAU))).toBe(112);
    });

    it('still returns a valid challenge when every proposal is skipped', () => {
        const c = sampleInBall(new Array(32).fill(0xff));
        expect(c).toEqual([0, 0, 0, 0, 0, 0, -1, -1]);
    });
});

describe('key generation', () => {
    it('draws small secrets and sets t = A·s1 + s2', () => {
        for (const seed of KEY_SEEDS) {
            const { A, s1, s2, t } = keyGen(seed);
            expect(infNorm(s1)).toBeLessThanOrEqual(ETA);
            expect(infNorm(s2)).toBeLessThanOrEqual(ETA);
            expect(t).toEqual(vecAdd(matVec(A, s1), s2));
            expect(A.flat(2).every((value) => Number.isInteger(value) && value >= 0 && value < Q)).toBe(true);
        }
    });

    it('is deterministic in the seed', () => {
        expect(keyGen(3)).toEqual(keyGen(3));
        expect(keyGen(3).t).not.toEqual(keyGen(4).t);
    });
});

describe('sign and verify', () => {
    it('verifies honest signatures for several keys, seeds and messages', () => {
        eachCase(({ key, signSeed, message }) => {
            const { signature, released } = sign(key, message, signSeed);
            expect(released.accepted).toBe(true);
            expect(verify(key, message, signature).ok).toBe(true);
        });
    });

    it('rejects a changed message', () => {
        eachCase(({ key, signSeed, message }) => {
            const { signature } = sign(key, message, signSeed);
            const result = verify(key, `${message}!`, signature);
            expect(result.ok).toBe(false);
            expect(result.hashOk).toBe(false);
        });
    });

    it('rejects a changed z coefficient', () => {
        eachCase(({ key, signSeed, message }) => {
            const { signature } = sign(key, message, signSeed);
            for (const [poly, index] of [[0, 0], [1, 5]]) {
                const z = signature.z.map((coeffs) => [...coeffs]);
                z[poly][index] = (z[poly][index] + 1) % Q;
                expect(verify(key, message, { ...signature, z }).ok).toBe(false);
            }
        });
    });

    it('rejects a changed challenge hash c̃', () => {
        eachCase(({ key, signSeed, message }) => {
            const { signature } = sign(key, message, signSeed);
            for (const byte of [0, 1, 31]) {
                const cTilde = [...signature.cTilde];
                cTilde[byte] ^= 1;
                expect(verify(key, message, { ...signature, cTilde }).ok).toBe(false);
            }
        });
    });

    it('rejects a signature made for another key', () => {
        const { signature } = sign(keyGen(3), 'PQC', 22);
        expect(verify(keyGen(4), 'PQC', signature).ok).toBe(false);
    });

    it('keeps every accepted z below γ1 − β', () => {
        eachCase(({ key, signSeed, message }) => {
            const { attempts, released } = sign(key, message, signSeed);
            expect(infNorm(released.z)).toBeLessThan(Z_BOUND);
            expect(released.kappa).toBe(attempts.length);
            // Every earlier attempt failed at least one check.
            for (const attempt of attempts.slice(0, -1)) {
                expect(attempt.accepted).toBe(false);
                expect(attempt.zNorm >= Z_BOUND || attempt.lowNorm >= LOW_BOUND).toBe(true);
                expect(attempt.failed).not.toBeNull();
            }
        });
    });

    it('satisfies A·z − c·t = w − c·s2 exactly on every attempt', () => {
        eachCase(({ key, signSeed, message }) => {
            for (const attempt of sign(key, message, signSeed).attempts) {
                const lhs = vecSub(matVec(key.A, attempt.z), scaleVec(attempt.c, key.t));
                const rhs = vecSub(attempt.w, scaleVec(attempt.c, key.s2));
                expect(lhs).toEqual(rhs);
                expect(attempt.r).toEqual(rhs);
            }
        });
    });

    it('gives HighBits(w − c·s2) = HighBits(w) whenever check 2 passes', () => {
        let accepted = 0;
        eachCase(({ key, signSeed, message }) => {
            for (const attempt of sign(key, message, signSeed).attempts) {
                expect(infNorm(attempt.cs2)).toBeLessThanOrEqual(BETA);
                if (attempt.lowOk) expect(highBitsVec(attempt.r)).toEqual(attempt.w1);
                if (attempt.accepted) accepted++;
            }
        });
        expect(accepted).toBe(KEY_SEEDS.length * SIGN_SEEDS.length * MESSAGES.length);
    });

    it('draws different masks for different messages under one signing seed', () => {
        const key = keyGen(3);
        const a = sign(key, 'PQC', 22).attempts[0].y;
        const b = sign(key, 'PQD', 22).attempts[0].y;
        expect(a).not.toEqual(b);
        expect(sign(key, 'PQC', 22).attempts[0].y).toEqual(a);
    });

    it('releases attempt 1 unchecked when the rejection step is skipped', () => {
        const key = keyGen(3);
        const honest = sign(key, 'PQC', 22);
        const skipped = sign(key, 'PQC', 22, { skipRejection: true });
        expect(honest.attempts.map((attempt) => attempt.failed)).toEqual(['z', 'low', null]);
        expect(skipped.attempts).toHaveLength(1);
        expect(skipped.released.z).toEqual(honest.attempts[0].z);
        expect(skipped.released.zNorm).toBeGreaterThanOrEqual(Z_BOUND);
        // The verifier enforces the same bound on z, so the signature fails.
        const result = verify(key, 'PQC', skipped.signature);
        expect(result.zOk).toBe(false);
        expect(result.ok).toBe(false);
    });
});

describe('acceptance probability', () => {
    it('counts the residues that pass check 2 by brute force', () => {
        let passing = 0;
        for (let r = 0; r < Q; r++) {
            if (Math.abs(lowBits(r)) < LOW_BOUND) passing++;
        }
        expect(passing).toBe(3256);
        expect(passingLowResidues(TOY)).toBe(passing);
    });

    it('computes (119/128)^16 · (3256/3329)^16 for the toy', () => {
        const result = acceptanceProbability();
        expect(result.perZ).toBe(119 / 128);
        expect(result.perLow).toBeCloseTo(3256 / 3329, 12);
        expect(result.pZ).toBeCloseTo(0.31145, 4);
        expect(result.pLow).toBeCloseTo(0.70134, 4);
        expect(result.p).toBeCloseTo(0.21843, 4);
        expect(result.expectedAttempts).toBeCloseTo(4.578, 2);
    });

    it('passes the same 119 masks for every secret-dependent shift', () => {
        for (let shift = -BETA; shift <= BETA; shift++) {
            expect(passingMasks(shift)).toBe(2 * Z_BOUND - 1);
        }
        // One step past β the count drops to 118, so the bound γ1 − β is tight.
        expect(passingMasks(BETA + 1)).toBe(2 * Z_BOUND - 2);
    });

    it('matches the measured rate over 2,000 attempts within 0.03', () => {
        const key = keyGen(5);
        const mu = messageDigest('acceptance');
        const rand = maskStream(mu, 1);
        const total = 2000;
        let accepted = 0;
        for (let i = 0; i < total; i++) {
            if (signAttempt(key, mu, sampleMask(rand)).accepted) accepted++;
        }
        expect(Math.abs(accepted / total - acceptanceProbability().p)).toBeLessThan(0.03);
    });
});

describe('leak experiment', () => {
    const runs = [];
    for (let shift = -BETA; shift <= BETA; shift++) {
        runs.push(leakExperiment({ shift, seed: 100 + shift, samples: 4000 }));
    }
    const support = (tally, lo) =>
        tally.counts.flatMap((count, i) => (count > 0 ? [lo + i] : [])).join(',');

    it('gives accepted values one support for every secret', () => {
        const supports = new Set(runs.map((run) => support(run.accepted, run.lo)));
        expect(supports.size).toBe(1);
        for (const run of runs) {
            expect(run.accepted.min).toBe(-(Z_BOUND - 1));
            expect(run.accepted.max).toBe(Z_BOUND - 1);
            expect(run.accepted.total).toBeLessThan(run.samples);
        }
    });

    it('gives unrejected values a support that moves with the secret', () => {
        const supports = new Set(runs.map((run) => support(run.unrejected, run.lo)));
        expect(supports.size).toBe(runs.length);
        for (const run of runs) {
            expect(run.unrejected.min).toBe(-GAMMA1 + 1 + run.shift);
            expect(run.unrejected.max).toBe(GAMMA1 + run.shift);
            expect(run.unrejected.total).toBe(4000);
        }
    });

    it('recovers the shift from the two edges of the unrejected histogram', () => {
        for (const run of runs) expect(run.recoveredShift).toBe(run.shift);
    });

    it('picks the largest coefficient of c·s1 as the shift', () => {
        const key = keyGen(3);
        const { released } = sign(key, 'PQC', 22);
        const target = largestShift(released.cs1);
        expect(target.shift).toBe(centered(released.cs1[target.poly][target.index]));
        expect(Math.abs(target.shift)).toBe(infNorm(released.cs1));
        expect(target.shift).not.toBe(0);
    });
});

describe('FIPS 204 at full size', () => {
    const expected = {
        'ML-DSA-44': { publicKey: 1312, signature: 2420, privateKey: 2560 },
        'ML-DSA-65': { publicKey: 1952, signature: 3309, privateKey: 4032 },
        'ML-DSA-87': { publicKey: 2592, signature: 4627, privateKey: 4896 },
    };

    it('reproduces all nine sizes of FIPS 204 Table 2 from the parameters', () => {
        expect(FULL).toEqual({ q: 8380417, n: 256, d: 13 });
        for (const set of PARAMETER_SETS) {
            expect(mlDsaSizes(set), set.name).toEqual(expected[set.name]);
        }
    });

    it('agrees with the ML-DSA built into Node', () => {
        const message = Buffer.from('PQC');
        const spkiHeader = 22; // DER wrapper around the raw public key
        for (const set of PARAMETER_SETS) {
            const { publicKey, privateKey } = crypto.generateKeyPairSync(set.name.toLowerCase());
            const signature = crypto.sign(null, message, privateKey);
            expect(signature.length, set.name).toBe(mlDsaSizes(set).signature);
            expect(crypto.verify(null, message, publicKey, signature)).toBe(true);
            expect(publicKey.export({ type: 'spki', format: 'der' }).length - spkiHeader).toBe(
                mlDsaSizes(set).publicKey
            );
        }
    });

    it('computes the challenge space of each parameter set', () => {
        expect(PARAMETER_SETS.map((set) => Math.floor(challengeBits(FULL.n, set.tau)))).toEqual([192, 225, 257]);
    });

    it('lands within 0.05 of the Table 1 repetition counts with the two-check model', () => {
        for (const set of PARAMETER_SETS) {
            const model = fullSizeAcceptance(set).expectedAttempts;
            expect(Math.abs(model - set.repetitions), set.name).toBeLessThan(0.05);
        }
    });
});
