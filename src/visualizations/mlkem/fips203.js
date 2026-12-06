// ML-KEM as FIPS 203 specifies it, all three parameter sets. Function names
// and algorithm numbers follow the standard. The tests exchange keys and
// ciphertexts with OpenSSL 3.5 in both directions.
//
// This module teaches. It is not constant time, so production code must
// use a vetted library.

import { sha3_256, sha3_512, shake128, shake256 } from './keccak';

export const Q = 3329;
export const N = 256;

// FIPS 203 Table 2.
export const PARAMETER_SETS = {
    'ML-KEM-512': { name: 'ML-KEM-512', k: 2, eta1: 3, eta2: 2, du: 10, dv: 4, category: 1 },
    'ML-KEM-768': { name: 'ML-KEM-768', k: 3, eta1: 2, eta2: 2, du: 10, dv: 4, category: 3 },
    'ML-KEM-1024': { name: 'ML-KEM-1024', k: 4, eta1: 2, eta2: 2, du: 11, dv: 5, category: 5 },
};

// Byte lengths follow from the encodings (FIPS 203 Table 3): 12 bits per
// coefficient of t and s, du and dv bits per ciphertext coefficient.
export function sizes({ k, du, dv }) {
    return {
        encapsulationKey: 384 * k + 32,
        decapsulationKey: 768 * k + 96,
        ciphertext: 32 * (du * k + dv),
        sharedSecret: 32,
    };
}

const mod = (x) => ((x % Q) + Q) % Q;

const bitRev7 = (i) => {
    let r = 0;
    for (let b = 0; b < 7; b++) r |= ((i >> b) & 1) << (6 - b);
    return r;
};
const powMod = (base, exp) => {
    let result = 1;
    for (let i = 0; i < exp; i++) result = (result * base) % Q;
    return result;
};
// 17 is a primitive 256th root of unity mod 3329 (FIPS 203 §4.3).
export const ZETAS = Array.from({ length: 128 }, (_, i) => powMod(17, bitRev7(i)));
const GAMMAS = Array.from({ length: 128 }, (_, i) => powMod(17, 2 * bitRev7(i) + 1));

// Algorithm 9.
export function ntt(f) {
    const a = [...f];
    let i = 1;
    for (let len = 128; len >= 2; len >>= 1) {
        for (let start = 0; start < N; start += 2 * len) {
            const zeta = ZETAS[i++];
            for (let j = start; j < start + len; j++) {
                const t = (zeta * a[j + len]) % Q;
                a[j + len] = mod(a[j] - t);
                a[j] = (a[j] + t) % Q;
            }
        }
    }
    return a;
}

// Algorithm 10.
export function nttInverse(f) {
    const a = [...f];
    let i = 127;
    for (let len = 2; len <= 128; len <<= 1) {
        for (let start = 0; start < N; start += 2 * len) {
            const zeta = ZETAS[i--];
            for (let j = start; j < start + len; j++) {
                const t = a[j];
                a[j] = (t + a[j + len]) % Q;
                a[j + len] = (zeta * mod(a[j + len] - t)) % Q;
            }
        }
    }
    return a.map((x) => (x * 3303) % Q);
}

// Algorithms 11 and 12: 128 products of degree-one polynomials.
export function multiplyNtts(f, g) {
    const h = new Array(N);
    for (let i = 0; i < 128; i++) {
        const [a0, a1, b0, b1] = [f[2 * i], f[2 * i + 1], g[2 * i], g[2 * i + 1]];
        h[2 * i] = (a0 * b0 + ((a1 * b1) % Q) * GAMMAS[i]) % Q;
        h[2 * i + 1] = (a0 * b1 + a1 * b0) % Q;
    }
    return h;
}

const addPoly = (a, b) => a.map((x, i) => (x + b[i]) % Q);
const subPoly = (a, b) => a.map((x, i) => mod(x - b[i]));

// Algorithm 7: rejection sampling from SHAKE128 gives uniform coefficients.
export function sampleNtt(seed34) {
    const squeeze = shake128(seed34);
    const a = [];
    while (a.length < N) {
        const [c0, c1, c2] = squeeze(3);
        const d1 = c0 + 256 * (c1 % 16);
        const d2 = (c1 >> 4) + 16 * c2;
        if (d1 < Q) a.push(d1);
        if (d2 < Q && a.length < N) a.push(d2);
    }
    return a;
}

// Algorithm 8: a coefficient is (eta coin flips) minus (eta coin flips).
export function samplePolyCbd(bytes, eta) {
    const bit = (i) => (bytes[i >> 3] >> (i & 7)) & 1;
    const f = new Array(N);
    for (let i = 0; i < N; i++) {
        let x = 0;
        let y = 0;
        for (let j = 0; j < eta; j++) {
            x += bit(2 * i * eta + j);
            y += bit(2 * i * eta + eta + j);
        }
        f[i] = mod(x - y);
    }
    return f;
}

const prf = (eta, seed, counter) => shake256([...seed, counter])(64 * eta);

// §4.2.1. Rounding is to nearest, ties up, in integer arithmetic.
export const compress = (x, d) => Math.floor((2 * x * (1 << d) + Q) / (2 * Q)) % (1 << d);
export const decompress = (y, d) => Math.floor((Q * y + (1 << (d - 1))) / (1 << d));

// Algorithms 5 and 6: d bits per coefficient, little-endian.
export function byteEncode(f, d) {
    const out = new Uint8Array((N * d) / 8);
    let position = 0;
    for (const coefficient of f) {
        for (let b = 0; b < d; b++, position++) {
            out[position >> 3] |= ((coefficient >> b) & 1) << (position & 7);
        }
    }
    return out;
}
export function byteDecode(bytes, d) {
    const f = new Array(N).fill(0);
    for (let position = 0; position < N * d; position++) {
        const bit = (bytes[position >> 3] >> (position & 7)) & 1;
        f[Math.floor(position / d)] |= bit << (position % d);
    }
    return d === 12 ? f.map((x) => x % Q) : f;
}

const concat = (...parts) => {
    const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
    let offset = 0;
    for (const part of parts) {
        out.set(part, offset);
        offset += part.length;
    }
    return out;
};

// The public matrix, already in the NTT domain (Algorithm 13 lines 3 to 7).
const expandMatrix = (rho, k) =>
    Array.from({ length: k }, (_, i) =>
        Array.from({ length: k }, (_, j) => sampleNtt([...rho, j, i]))
    );

const dot = (rowHat, vectorHat) =>
    rowHat.reduce((sum, poly, j) => addPoly(sum, multiplyNtts(poly, vectorHat[j])), new Array(N).fill(0));

// Algorithm 13.
export function pkeKeyGen(params, d) {
    const { k, eta1 } = params;
    const g = sha3_512([...d, k]);
    const rho = g.slice(0, 32);
    const sigma = g.slice(32);
    const aHat = expandMatrix(rho, k);
    let counter = 0;
    const s = Array.from({ length: k }, () => samplePolyCbd(prf(eta1, sigma, counter++), eta1));
    const e = Array.from({ length: k }, () => samplePolyCbd(prf(eta1, sigma, counter++), eta1));
    const sHat = s.map(ntt);
    const eHat = e.map(ntt);
    const tHat = aHat.map((row, i) => addPoly(dot(row, sHat), eHat[i]));
    return {
        ekPke: concat(...tHat.map((poly) => byteEncode(poly, 12)), rho),
        dkPke: concat(...sHat.map((poly) => byteEncode(poly, 12))),
    };
}

// Algorithm 14.
export function pkeEncrypt(params, ekPke, message, randomness) {
    const { k, eta1, eta2, du, dv } = params;
    const tHat = Array.from({ length: k }, (_, i) =>
        byteDecode(ekPke.slice(384 * i, 384 * (i + 1)), 12)
    );
    const rho = ekPke.slice(384 * k);
    const aHat = expandMatrix(rho, k);
    let counter = 0;
    const y = Array.from({ length: k }, () =>
        samplePolyCbd(prf(eta1, randomness, counter++), eta1)
    );
    const e1 = Array.from({ length: k }, () =>
        samplePolyCbd(prf(eta2, randomness, counter++), eta2)
    );
    const e2 = samplePolyCbd(prf(eta2, randomness, counter), eta2);
    const yHat = y.map(ntt);
    // u = Aᵀy + e1: column i of the matrix dotted with y.
    const u = Array.from({ length: k }, (_, i) =>
        addPoly(nttInverse(dot(aHat.map((row) => row[i]), yHat)), e1[i])
    );
    const mu = byteDecode(message, 1).map((bit) => decompress(bit, 1));
    const v = addPoly(addPoly(nttInverse(dot(tHat, yHat)), e2), mu);
    return concat(
        ...u.map((poly) => byteEncode(poly.map((x) => compress(x, du)), du)),
        byteEncode(v.map((x) => compress(x, dv)), dv)
    );
}

// Algorithm 15.
export function pkeDecrypt(params, dkPke, ciphertext) {
    const { k, du, dv } = params;
    const uBytes = 32 * du;
    const u = Array.from({ length: k }, (_, i) =>
        byteDecode(ciphertext.slice(uBytes * i, uBytes * (i + 1)), du).map((y) => decompress(y, du))
    );
    const v = byteDecode(ciphertext.slice(uBytes * k), dv).map((y) => decompress(y, dv));
    const sHat = Array.from({ length: k }, (_, i) =>
        byteDecode(dkPke.slice(384 * i, 384 * (i + 1)), 12)
    );
    const w = subPoly(v, nttInverse(dot(sHat, u.map(ntt))));
    return byteEncode(w.map((x) => compress(x, 1)), 1);
}

// Algorithm 16. d and z are 32 random bytes each.
export function keyGen(params, d, z) {
    const { ekPke, dkPke } = pkeKeyGen(params, d);
    return {
        encapsulationKey: ekPke,
        decapsulationKey: concat(dkPke, ekPke, sha3_256(ekPke), z),
    };
}

// Algorithm 17. m is 32 random bytes. The encryption randomness is derived
// from m, so the holder of the decapsulation key can redo the encryption.
export function encaps(params, encapsulationKey, m) {
    const g = sha3_512(concat(m, sha3_256(encapsulationKey)));
    const sharedSecret = g.slice(0, 32);
    const ciphertext = pkeEncrypt(params, encapsulationKey, m, g.slice(32));
    return { sharedSecret, ciphertext };
}

// Algorithm 18. A ciphertext that fails the re-encryption check returns a
// pseudorandom key derived from z (implicit rejection), never an error.
export function decaps(params, decapsulationKey, ciphertext) {
    const { k } = params;
    const dkPke = decapsulationKey.slice(0, 384 * k);
    const ekPke = decapsulationKey.slice(384 * k, 768 * k + 32);
    const h = decapsulationKey.slice(768 * k + 32, 768 * k + 64);
    const z = decapsulationKey.slice(768 * k + 64);
    const mPrime = pkeDecrypt(params, dkPke, ciphertext);
    const g = sha3_512(concat(mPrime, h));
    const rejectionKey = shake256(concat(z, ciphertext))(32);
    const reencrypted = pkeEncrypt(params, ekPke, mPrime, g.slice(32));
    const accepted = reencrypted.every((byte, i) => byte === ciphertext[i]);
    return { sharedSecret: accepted ? g.slice(0, 32) : rejectionKey, accepted };
}

// §7.2 input check: every 12-bit value in the key must already be below q.
export function encapsulationKeyIsValid(params, encapsulationKey) {
    if (encapsulationKey.length !== sizes(params).encapsulationKey) return false;
    for (let i = 0; i < params.k; i++) {
        const chunk = encapsulationKey.slice(384 * i, 384 * (i + 1));
        const reencoded = byteEncode(byteDecode(chunk, 12), 12);
        if (!reencoded.every((byte, j) => byte === chunk[j])) return false;
    }
    return true;
}
