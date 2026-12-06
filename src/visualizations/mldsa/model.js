// A toy ML-DSA (FIPS 204) small enough to print: the ring Z_q[x]/(x^8 + 1)
// with q = 3329, a 2×2 module, and a challenge with two nonzero terms. The
// structure follows the standard: Fiat-Shamir with aborts over module
// lattices, with Decompose as FIPS 204 Algorithm 36 defines it. The toy
// keeps all of t in the public key, so it needs no hint. No UI imports.

import { H0, blocksOf, compress, pad, toBytes } from '../sha256/model';
import { mulberry32 } from '../mathlib/random';

/* --- Toy parameters -------------------------------------------------------- */

export const TOY = {
    n: 8, // coefficients per polynomial
    q: 3329, // modulus
    k: 2, // rows of A, length of s2 and t
    l: 2, // columns of A, length of s1, y and z
    eta: 2, // secret coefficients lie in [−η, η]
    tau: 2, // nonzero coefficients of the challenge
    beta: 4, // τ·η, the largest coefficient of c·s1 or c·s2
    gamma1: 64, // mask coefficients lie in (−γ1, γ1]
    gamma2: 208, // 2·γ2 = 416 divides q − 1 = 3328
};

const { n: N, q: Q, k: K, l: L, eta: ETA, tau: TAU, beta: BETA } = TOY;
const { gamma1: GAMMA1, gamma2: GAMMA2 } = TOY;

export const Z_BOUND = GAMMA1 - BETA; // check 1 rejects when ‖z‖∞ ≥ 60
export const LOW_BOUND = GAMMA2 - BETA; // check 2 rejects when ‖r0‖∞ ≥ 204
export const HIGH_VALUES = (Q - 1) / (2 * GAMMA2); // HighBits takes 8 values

/* --- Ring arithmetic in Z_q[x]/(x^n + 1) ----------------------------------- */

export const mod = (a, m = Q) => ((a % m) + m) % m;

// The representative of a mod q in (−q/2, q/2], used for every norm.
export const centered = (a) => {
    const r = mod(a);
    return r > (Q - 1) / 2 ? r - Q : r;
};

export const polyAdd = (a, b) => a.map((value, i) => mod(value + b[i]));
export const polySub = (a, b) => a.map((value, i) => mod(value - b[i]));

// Schoolbook multiplication. x^n = −1, so a product term that wraps past
// degree n − 1 comes back with its sign flipped.
export function polyMul(a, b) {
    const out = new Array(N).fill(0);
    for (let i = 0; i < N; i++) {
        for (let j = 0; j < N; j++) {
            const term = mod(a[i]) * mod(b[j]);
            const index = (i + j) % N;
            out[index] = mod(out[index] + (i + j >= N ? -term : term));
        }
    }
    return out;
}

export const vecAdd = (a, b) => a.map((poly, i) => polyAdd(poly, b[i]));
export const vecSub = (a, b) => a.map((poly, i) => polySub(poly, b[i]));
export const scaleVec = (c, v) => v.map((poly) => polyMul(c, poly));

// Matrix times vector: row i of the result is Σ_j A[i][j]·v[j].
export const matVec = (A, v) =>
    A.map((row) =>
        row.reduce((sum, poly, j) => polyAdd(sum, polyMul(poly, v[j])), new Array(N).fill(0))
    );

export const centeredVec = (v) => v.map((poly) => poly.map(centered));

// ‖v‖∞: the largest absolute centered coefficient in a vector of polynomials.
export const infNorm = (v) => Math.max(...v.flat().map((value) => Math.abs(centered(value))));

/* --- Decompose, HighBits, LowBits (FIPS 204 Algorithms 36, 37, 38) --------- */

// Splits r into r1·(2γ2) + r0 with r0 in (−γ2, γ2]. The top bucket would
// give r1 = (q − 1)/(2γ2), so the standard folds it into r1 = 0 and lowers
// r0 by one.
export function decompose(r) {
    const alpha = 2 * GAMMA2;
    const rPlus = mod(r);
    let r0 = rPlus % alpha;
    if (r0 > GAMMA2) r0 -= alpha;
    if (rPlus - r0 === Q - 1) return { r1: 0, r0: r0 - 1 };
    return { r1: (rPlus - r0) / alpha, r0 };
}

export const highBits = (r) => decompose(r).r1;
export const lowBits = (r) => decompose(r).r0;
export const highBitsVec = (v) => v.map((poly) => poly.map(highBits));
export const lowBitsVec = (v) => v.map((poly) => poly.map(lowBits));

/* --- Hashing: SHA-256 stands in for SHAKE256 ------------------------------- */

export function sha256Bytes(bytes) {
    let state = [...H0];
    for (const block of blocksOf(pad(bytes))) state = compress(state, block).next;
    return state.flatMap((word) => [word >>> 24, (word >>> 16) & 255, (word >>> 8) & 255, word & 255]);
}

export const toHex = (bytes) => bytes.map((byte) => byte.toString(16).padStart(2, '0')).join('');

// μ, the message representative. The toy hashes the message alone.
export const messageDigest = (message) => sha256Bytes(toBytes(message));

// c̃ = SHA-256(μ ‖ w1), one byte per coefficient of w1.
export const challengeHash = (mu, w1) => sha256Bytes([...mu, ...w1.flat()]);

// SampleInBall with the structure of FIPS 204 Algorithm 29: byte 0 holds the
// sign bits, later bytes propose positions, and a proposal above i is
// skipped. The result has exactly τ coefficients equal to ±1.
export function sampleInBall(seed) {
    const c = new Array(N).fill(0);
    let cursor = 1;
    for (let i = N - TAU; i < N; i++) {
        let j = i; // used only if all 31 proposals are skipped
        while (cursor < seed.length) {
            const proposal = seed[cursor++] & (N - 1);
            if (proposal <= i) {
                j = proposal;
                break;
            }
        }
        c[i] = c[j];
        c[j] = (seed[0] >> (i - (N - TAU))) & 1 ? -1 : 1;
    }
    return c;
}

/* --- Key generation -------------------------------------------------------- */

const uniformPoly = (rand) => Array.from({ length: N }, () => Math.floor(rand() * Q));
const smallPoly = (rand) =>
    Array.from({ length: N }, () => mod(Math.floor(rand() * (2 * ETA + 1)) - ETA));

// One mask coefficient, uniform in (−γ1, γ1].
const maskCoefficient = (rand) => Math.floor(rand() * 2 * GAMMA1) - GAMMA1 + 1;

export function keyGen(seed) {
    const rand = mulberry32(seed);
    const A = Array.from({ length: K }, () => Array.from({ length: L }, () => uniformPoly(rand)));
    const s1 = Array.from({ length: L }, () => smallPoly(rand));
    const s2 = Array.from({ length: K }, () => smallPoly(rand));
    const t = vecAdd(matVec(A, s1), s2);
    return { A, s1, s2, t };
}

/* --- Signing --------------------------------------------------------------- */

// One pass through the loop body for a given mask y. Both checks are always
// evaluated, so the page can show each norm for every attempt.
export function signAttempt({ A, s1, s2 }, mu, y) {
    const w = matVec(A, y);
    const w1 = highBitsVec(w);
    const cTilde = challengeHash(mu, w1);
    const c = sampleInBall(cTilde);
    const cs1 = scaleVec(c, s1);
    const cs2 = scaleVec(c, s2);
    const z = vecAdd(y, cs1);
    const r = vecSub(w, cs2);
    const r0 = lowBitsVec(r);
    const zNorm = infNorm(z);
    const lowNorm = Math.max(...r0.flat().map(Math.abs));
    const zOk = zNorm < Z_BOUND;
    const lowOk = lowNorm < LOW_BOUND;
    return {
        y,
        w,
        w1,
        cTilde,
        c,
        cs1,
        cs2,
        z,
        r,
        r0,
        zNorm,
        lowNorm,
        zOk,
        lowOk,
        accepted: zOk && lowOk,
        failed: zOk && lowOk ? null : !zOk && !lowOk ? 'both' : !zOk ? 'z' : 'low',
    };
}

// The mask stream depends on the signing seed and on μ, so two messages
// never share a mask under one seed.
export function maskStream(mu, seed) {
    const mixed = sha256Bytes([...mu, ...toBytes(String(seed))]);
    return mulberry32(((mixed[0] << 24) | (mixed[1] << 16) | (mixed[2] << 8) | mixed[3]) >>> 0);
}

export const sampleMask = (rand) =>
    Array.from({ length: L }, () =>
        Array.from({ length: N }, () => mod(maskCoefficient(rand)))
    );

const MAX_ATTEMPTS = 1000;

// Fiat-Shamir with aborts. Every attempt is recorded. With skipRejection the
// signer releases attempt 1 whatever the checks say (the leak experiment).
export function sign(key, message, seed, { skipRejection = false } = {}) {
    const mu = messageDigest(message);
    const rand = maskStream(mu, seed);
    const attempts = [];
    for (let kappa = 1; kappa <= MAX_ATTEMPTS; kappa++) {
        const attempt = { kappa, ...signAttempt(key, mu, sampleMask(rand)) };
        attempts.push(attempt);
        if (attempt.accepted || skipRejection) {
            return { mu, attempts, released: attempt, signature: { cTilde: attempt.cTilde, z: attempt.z } };
        }
    }
    throw new Error(`Signing did not finish within ${MAX_ATTEMPTS} attempts.`);
}

/* --- Verification ---------------------------------------------------------- */

// The verifier holds A, t, the message and (c̃, z). It rebuilds
// A·z − c·t, which equals w − c·s2, and compares the challenge hash.
export function verify({ A, t }, message, { cTilde, z }) {
    const mu = messageDigest(message);
    const c = sampleInBall(cTilde);
    const wApprox = vecSub(matVec(A, z), scaleVec(c, t));
    const w1 = highBitsVec(wApprox);
    const cTildeCheck = challengeHash(mu, w1);
    const zNorm = infNorm(z);
    const zOk = zNorm < Z_BOUND;
    const hashOk = toHex(cTildeCheck) === toHex(cTilde);
    return { ok: zOk && hashOk, zOk, hashOk, zNorm, c, wApprox, w1, cTilde: cTildeCheck };
}

/* --- Acceptance probability ------------------------------------------------ */

// Residues r in [0, q) whose LowBits pass check 2. Each of the (q − 1)/(2γ2)
// buckets holds 2(γ2 − β) − 1 passing residues.
export const passingLowResidues = ({ q, gamma2, beta }) =>
    ((q - 1) / (2 * gamma2)) * (2 * (gamma2 - beta) - 1);

// Check 1 is exact: z = y + v with y uniform, and every shift |v| ≤ β keeps
// the same 2(γ1 − β) − 1 passing masks. Check 2 assumes the coefficients of
// w − c·s2 are uniform mod q, the standard heuristic.
export function acceptanceProbability(params = TOY) {
    const { n, q, k, l, beta, gamma1, gamma2 } = params;
    const perZ = (2 * (gamma1 - beta) - 1) / (2 * gamma1);
    const perLow = passingLowResidues({ q, gamma2, beta }) / q;
    const pZ = perZ ** (n * l);
    const pLow = perLow ** (n * k);
    return { perZ, perLow, pZ, pLow, p: pZ * pLow, expectedAttempts: 1 / (pZ * pLow) };
}

// Masks y in (−γ1, γ1] for which y + shift passes check 1.
export function passingMasks(shift) {
    let count = 0;
    for (let y = -GAMMA1 + 1; y <= GAMMA1; y++) {
        if (Math.abs(y + shift) < Z_BOUND) count++;
    }
    return count;
}

/* --- The leak experiment --------------------------------------------------- */

// One coefficient of z = y + shift, sampled many times. Without rejection the
// values fill [−γ1 + 1 + shift, γ1 + shift], so the two edges give the shift.
// With rejection every kept value lies in [−(γ1 − β) + 1, γ1 − β − 1].
export function leakExperiment({ shift, seed, samples = 4000 }) {
    const lo = -(GAMMA1 + BETA);
    const hi = GAMMA1 + BETA;
    const tally = () => ({ counts: new Array(hi - lo + 1).fill(0), min: Infinity, max: -Infinity, total: 0 });
    const unrejected = tally();
    const accepted = tally();
    const record = (target, z) => {
        target.counts[z - lo]++;
        target.min = Math.min(target.min, z);
        target.max = Math.max(target.max, z);
        target.total++;
    };
    const rand = mulberry32(seed);
    for (let i = 0; i < samples; i++) {
        const z = maskCoefficient(rand) + shift;
        record(unrejected, z);
        if (Math.abs(z) < Z_BOUND) record(accepted, z);
    }
    return {
        shift,
        samples,
        lo,
        hi,
        unrejected,
        accepted,
        // min + max = 1 + 2·shift on the full support.
        recoveredShift: (unrejected.min + unrejected.max - 1) / 2,
    };
}

// The coefficient of c·s1 with the largest absolute value: the shift the
// leak experiment tries to hide.
export function largestShift(cs1) {
    let best = { poly: 0, index: 0, shift: 0 };
    cs1.forEach((poly, j) =>
        poly.forEach((value, i) => {
            const shift = centered(value);
            if (Math.abs(shift) > Math.abs(best.shift)) best = { poly: j, index: i, shift };
        })
    );
    return best;
}

/* --- FIPS 204 at full size ------------------------------------------------- */

export const FULL = { q: 8380417, n: 256, d: 13 };

// FIPS 204 Table 1. gamma2Divisor d2 means γ2 = (q − 1)/d2. The repetitions
// column is quoted from the same table.
export const PARAMETER_SETS = [
    { name: 'ML-DSA-44', k: 4, l: 4, eta: 2, tau: 39, gamma1Bits: 17, gamma2Divisor: 88, omega: 80, lambda: 128, repetitions: 4.25 },
    { name: 'ML-DSA-65', k: 6, l: 5, eta: 4, tau: 49, gamma1Bits: 19, gamma2Divisor: 32, omega: 55, lambda: 192, repetitions: 5.1 },
    { name: 'ML-DSA-87', k: 8, l: 7, eta: 2, tau: 60, gamma1Bits: 19, gamma2Divisor: 32, omega: 75, lambda: 256, repetitions: 3.85 },
];

export const bitlen = (x) => (x === 0 ? 0 : Math.floor(Math.log2(x)) + 1);

// Encoded sizes in bytes, from the packing rules of FIPS 204:
//   public key   ρ (32) + t1, 10 bits per coefficient
//   signature    c̃ (λ/4) + z, 1 + gamma1Bits bits per coefficient + hint (ω + k)
//   private key  ρ, K, tr (128) + s1, s2 at bitlen(2η) bits + t0 at 13 bits
export function mlDsaSizes({ k, l, eta, gamma1Bits, omega, lambda }) {
    const { n, q, d } = FULL;
    const coefficientBytes = n / 8; // 32 bytes per bit of width
    return {
        publicKey: 32 + coefficientBytes * k * (bitlen(q - 1) - d),
        signature: lambda / 4 + coefficientBytes * l * (1 + gamma1Bits) + omega + k,
        privateKey: 128 + coefficientBytes * ((k + l) * bitlen(2 * eta) + d * k),
    };
}

// log2 of the number of challenges: C(n, τ) positions times 2^τ signs.
export function challengeBits(n, tau) {
    let bits = tau;
    for (let i = 0; i < tau; i++) bits += Math.log2((n - i) / (i + 1));
    return bits;
}

// The two-check acceptance model applied to a full-size parameter set.
export function fullSizeAcceptance({ k, l, eta, tau, gamma1Bits, gamma2Divisor }) {
    return acceptanceProbability({
        n: FULL.n,
        q: FULL.q,
        k,
        l,
        beta: tau * eta,
        gamma1: 2 ** gamma1Bits,
        gamma2: (FULL.q - 1) / gamma2Divisor,
    });
}
