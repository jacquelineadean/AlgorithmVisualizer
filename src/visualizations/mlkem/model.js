// A small ML-KEM whose every number fits on screen. The structure is FIPS
// 203's: module rank k, ring Z_q[x]/(x^n + 1), centered-binomial noise,
// ciphertext compression, and the Fujisaki-Okamoto re-encryption check.
// Three things are smaller: n = 8 (the standard uses 256), k = 2, and the
// hashes are the repo's SHA-256 (the standard uses SHA-3 and SHAKE).
// The full-size standard lives in fips203.js and runs in the last act.

import { sha256 } from '../sha256/model';
import { mulberry32 } from '../mathlib/random';
import { shake256, toHex } from './keccak';
import { PARAMETER_SETS, decaps as realDecaps, encaps as realEncaps, keyGen as realKeyGen, sizes } from './fips203';

export const N = 8;
export const K = 2;
export const DU = 10;
export const DV = 4;
export const MODULI = [3329, 257, 97];
export const ETAS = [1, 2, 3, 4, 6];

export const mod = (x, q) => ((x % q) + q) % q;
// Representative in (−q/2, q/2], the form in which "small" is visible.
export const centered = (x, q) => {
    const r = mod(x, q);
    return r > q / 2 ? r - q : r;
};

export const polyAdd = (a, b, q) => a.map((x, i) => mod(x + b[i], q));
export const polySub = (a, b, q) => a.map((x, i) => mod(x - b[i], q));

// Schoolbook product reduced by x^n = −1: a term that passes degree n wraps
// to the front with its sign flipped.
export function polyMul(a, b, q) {
    const out = new Array(N).fill(0);
    for (let i = 0; i < N; i++) {
        for (let j = 0; j < N; j++) {
            const index = (i + j) % N;
            const sign = i + j >= N ? -1 : 1;
            out[index] = mod(out[index] + sign * a[i] * b[j], q);
        }
    }
    return out;
}

const zero = () => new Array(N).fill(0);
export const dot = (a, b, q) => a.reduce((sum, poly, i) => polyAdd(sum, polyMul(poly, b[i], q), q), zero());
export const matVec = (matrix, vector, q) => matrix.map((row) => dot(row, vector, q));
export const transpose = (matrix) => matrix[0].map((_, j) => matrix.map((row) => row[j]));

// FIPS 203 §4.2.1, for any odd q.
export const compress = (x, d, q) => Math.floor((2 * x * 2 ** d + q) / (2 * q)) % 2 ** d;
export const decompress = (y, d, q) => Math.floor((q * y + 2 ** (d - 1)) / 2 ** d);
// The value that encodes a 1 bit: q/2 rounded, 1665 when q = 3329.
export const half = (q) => decompress(1, 1, q);

const rngFrom = (label) => mulberry32(sha256(label).state[0]);
const uniformPoly = (label, q) => {
    const rand = rngFrom(label);
    return Array.from({ length: N }, () => Math.floor(rand() * q));
};
// Centered binomial: eta coin flips minus eta coin flips (Algorithm 8).
const cbdPoly = (label, eta, q) => {
    const rand = rngFrom(label);
    const flips = () => {
        let total = 0;
        for (let i = 0; i < eta; i++) total += rand() < 0.5 ? 1 : 0;
        return total;
    };
    return Array.from({ length: N }, () => mod(flips() - flips(), q));
};

export function keyGen({ q, eta, seed }) {
    const A = Array.from({ length: K }, (_, i) =>
        Array.from({ length: K }, (_, j) => uniformPoly(`A|${seed}|${i}|${j}`, q))
    );
    const s = Array.from({ length: K }, (_, i) => cbdPoly(`s|${seed}|${i}`, eta, q));
    const e = Array.from({ length: K }, (_, i) => cbdPoly(`e|${seed}|${i}`, eta, q));
    const t = matVec(A, s, q).map((poly, i) => polyAdd(poly, e[i], q));
    return {
        A,
        s,
        e,
        t,
        ekHash: sha256(`H|${JSON.stringify([A, t])}`).digest,
        z: sha256(`z|${seed}`).digest,
    };
}

// K-PKE.Encrypt (Algorithm 14). All randomness comes from rSeed.
export function pkeEncrypt({ q, eta }, { A, t }, messageBits, rSeed) {
    const r = Array.from({ length: K }, (_, i) => cbdPoly(`r|${rSeed}|${i}`, eta, q));
    const e1 = Array.from({ length: K }, (_, i) => cbdPoly(`e1|${rSeed}|${i}`, eta, q));
    const e2 = cbdPoly(`e2|${rSeed}`, eta, q);
    const u = matVec(transpose(A), r, q).map((poly, i) => polyAdd(poly, e1[i], q));
    const encoded = messageBits.map((bit) => bit * half(q));
    const v = polyAdd(polyAdd(dot(t, r, q), e2, q), encoded, q);
    return {
        r,
        e1,
        e2,
        u,
        v,
        cu: u.map((poly) => poly.map((x) => compress(x, DU, q))),
        cv: v.map((x) => compress(x, DV, q)),
    };
}

// K-PKE.Decrypt (Algorithm 15).
export function pkeDecrypt({ q }, s, cu, cv) {
    const uPrime = cu.map((poly) => poly.map((y) => decompress(y, DU, q)));
    const vPrime = cv.map((y) => decompress(y, DV, q));
    const w = polySub(vPrime, dot(s, uPrime, q), q);
    return { uPrime, vPrime, w, messageBits: w.map((x) => compress(x, 1, q)) };
}

// G(m ‖ H(ek)) gives the shared key and the encryption randomness.
const G = (messageBits, ekHash) => {
    const { digest } = sha256(`G|${messageBits.join('')}|${ekHash}`);
    return { key: digest.slice(0, 32), rSeed: digest.slice(32) };
};
const ciphertextId = (cu, cv) => JSON.stringify([cu, cv]);

export function encaps(params, keys, messageBits) {
    const { key, rSeed } = G(messageBits, keys.ekHash);
    return { key, rSeed, ...pkeEncrypt(params, keys, messageBits, rSeed) };
}

// ML-KEM.Decaps (Algorithm 18): decrypt, redo the encryption, compare.
export function decaps(params, keys, cu, cv) {
    const decrypted = pkeDecrypt(params, keys.s, cu, cv);
    const { key, rSeed } = G(decrypted.messageBits, keys.ekHash);
    const again = pkeEncrypt(params, keys, decrypted.messageBits, rSeed);
    const accepted = ciphertextId(again.cu, again.cv) === ciphertextId(cu, cv);
    const rejectionKey = sha256(`J|${keys.z}|${ciphertextId(cu, cv)}`).digest.slice(0, 32);
    return { ...decrypted, accepted, key: accepted ? key : rejectionKey, rejectionKey };
}

// The decryption noise, term by term:
//   v' − sᵀu' = ⌈q/2⌋·m + eᵀr − sᵀe1 + e2 + Δv − sᵀΔu
// where Δu and Δv are the rounding errors compression introduced.
export function noiseTerms({ q }, { s, e }, enc, uPrime, vPrime) {
    const c = (poly) => poly.map((x) => centered(x, q));
    const er = dot(e, enc.r, q);
    const se1 = dot(s, enc.e1, q);
    const deltaU = uPrime.map((poly, i) => polySub(poly, enc.u[i], q));
    const deltaV = polySub(vPrime, enc.v, q);
    const sDeltaU = dot(s, deltaU, q);
    const total = polySub(
        polyAdd(polySub(polyAdd(er, enc.e2, q), se1, q), deltaV, q),
        sDeltaU,
        q
    );
    return {
        er: c(er),
        se1: c(se1),
        e2: c(enc.e2),
        deltaV: c(deltaV),
        sDeltaU: c(sDeltaU),
        total: c(total),
    };
}

export const messageFromSeed = (seed) => {
    const word = sha256(`m|${seed}`).state[0];
    return Array.from({ length: N }, (_, i) => (word >>> i) & 1);
};

// One full exchange on the toy ring. `tamper` adds one step to the first
// compressed coefficient of v while the ciphertext is in transit.
export function runToy({ q, eta, seed, tamper }) {
    const params = { q, eta };
    const keys = keyGen({ q, eta, seed });
    const messageBits = messageFromSeed(seed);
    const enc = encaps(params, keys, messageBits);
    const cvSent = tamper ? enc.cv.map((y, i) => (i === 0 ? (y + 1) % 2 ** DV : y)) : enc.cv;
    const dec = decaps(params, keys, enc.cu, cvSent);
    const noise = noiseTerms(params, keys, enc, dec.uPrime, dec.vPrime);
    const wCentered = dec.w.map((x) => centered(x, q));
    const wrongBits = dec.messageBits.reduce((count, bit, i) => count + (bit !== messageBits[i] ? 1 : 0), 0);
    return {
        params: { q, eta, n: N, k: K, du: DU, dv: DV, half: half(q), threshold: q / 4 },
        keys,
        messageBits,
        enc,
        cvSent,
        dec,
        noise,
        wCentered,
        maxNoise: Math.max(...noise.total.map(Math.abs)),
        wrongBits,
        keysMatch: dec.key === enc.key,
    };
}

// How often decryption fails for a parameter choice, measured over seeds.
export function failureRate({ q, eta }, trials = 400) {
    let failures = 0;
    for (let seed = 1; seed <= trials; seed++) {
        if (runToy({ q, eta, seed: 100000 + seed, tamper: false }).wrongBits > 0) failures++;
    }
    return failures / trials;
}

// The last act: the real ML-KEM-768, seeded so a shared link reproduces it.
export function runReal(seed) {
    const params = PARAMETER_SETS['ML-KEM-768'];
    const random = shake256(new TextEncoder().encode(`atlas-mlkem|${seed}`));
    const d = random(32);
    const z = random(32);
    const m = random(32);
    const { encapsulationKey, decapsulationKey } = realKeyGen(params, d, z);
    const bob = realEncaps(params, encapsulationKey, m);
    const alice = realDecaps(params, decapsulationKey, bob.ciphertext);
    const tampered = Uint8Array.from(bob.ciphertext);
    tampered[0] ^= 1;
    const rejected = realDecaps(params, decapsulationKey, tampered);
    return {
        name: params.name,
        sizes: sizes(params),
        encapsulationKeyBytes: encapsulationKey.length,
        decapsulationKeyBytes: decapsulationKey.length,
        ciphertextBytes: bob.ciphertext.length,
        encapsulationKeyHex: toHex(encapsulationKey.slice(0, 12)),
        ciphertextHex: toHex(bob.ciphertext.slice(0, 12)),
        bobKeyHex: toHex(bob.sharedSecret),
        aliceKeyHex: toHex(alice.sharedSecret),
        keysMatch: toHex(bob.sharedSecret) === toHex(alice.sharedSecret),
        tamperedAccepted: rejected.accepted,
        tamperedKeyHex: toHex(rejected.sharedSecret),
    };
}

// FIPS 203 Table 2 and Table 3, with the byte counts computed from k, du, dv.
export const parameterTable = () =>
    Object.values(PARAMETER_SETS).map((params) => ({ ...params, ...sizes(params) }));
