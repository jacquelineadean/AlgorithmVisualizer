// Keccak-f[1600] and the four SHA-3 functions ML-KEM calls, after FIPS 202.
// Lanes are 64-bit BigInts so each step reads like the standard's own
// pseudocode. The tests compare every function with Node's OpenSSL build.

const MASK = (1n << 64n) - 1n;
const rol = (x, n) => ((x << BigInt(n)) | (x >> BigInt(64 - n))) & MASK;

// Round constants come from the standard's LFSR (FIPS 202 Algorithm 5).
// Generating them removes 24 hand-typed 64-bit literals.
const ROUND_CONSTANTS = (() => {
    const out = [];
    let lfsr = 1;
    for (let round = 0; round < 24; round++) {
        let rc = 0n;
        for (let j = 0; j < 7; j++) {
            lfsr = ((lfsr << 1) ^ ((lfsr >> 7) * 0x71)) & 0xff;
            if (lfsr & 2) rc ^= 1n << ((1n << BigInt(j)) - 1n);
        }
        out.push(rc);
    }
    return out;
})();

// One permutation of 25 lanes, indexed x + 5y.
export function keccakF(lanes) {
    const a = lanes;
    for (let round = 0; round < 24; round++) {
        // θ: mix each column's parity into its two neighbours.
        const c = [0, 1, 2, 3, 4].map((x) => a[x] ^ a[x + 5] ^ a[x + 10] ^ a[x + 15] ^ a[x + 20]);
        for (let x = 0; x < 5; x++) {
            const d = c[(x + 4) % 5] ^ rol(c[(x + 1) % 5], 1);
            for (let y = 0; y < 25; y += 5) a[x + y] ^= d;
        }
        // ρ and π: rotate each lane, then move it to a new position.
        let x = 1;
        let y = 0;
        let current = a[1];
        for (let t = 0; t < 24; t++) {
            [x, y] = [y, (2 * x + 3 * y) % 5];
            const next = a[x + 5 * y];
            a[x + 5 * y] = rol(current, (((t + 1) * (t + 2)) / 2) % 64);
            current = next;
        }
        // χ: the only non-linear step.
        for (let row = 0; row < 25; row += 5) {
            const t = [a[row], a[row + 1], a[row + 2], a[row + 3], a[row + 4]];
            for (let i = 0; i < 5; i++) {
                a[row + i] = t[i] ^ (~t[(i + 1) % 5] & MASK & t[(i + 2) % 5]);
            }
        }
        // ι: break the symmetry between rounds.
        a[0] ^= ROUND_CONSTANTS[round];
    }
    return a;
}

// Sponge over byte arrays. `rate` is in bytes, `suffix` is the domain byte
// (0x06 for SHA-3, 0x1f for SHAKE). Returns a squeeze function, so SHAKE
// callers can keep reading output.
function sponge(rate, suffix, input) {
    const lanes = new Array(25).fill(0n);
    const xorByte = (index, byte) => {
        lanes[index >> 3] ^= BigInt(byte) << BigInt((index & 7) * 8);
    };
    let offset = 0;
    for (const byte of input) {
        xorByte(offset++, byte);
        if (offset === rate) {
            keccakF(lanes);
            offset = 0;
        }
    }
    xorByte(offset, suffix);
    xorByte(rate - 1, 0x80);
    keccakF(lanes);

    let position = 0;
    return (count) => {
        const out = new Uint8Array(count);
        for (let i = 0; i < count; i++) {
            if (position === rate) {
                keccakF(lanes);
                position = 0;
            }
            out[i] = Number((lanes[position >> 3] >> BigInt((position & 7) * 8)) & 0xffn);
            position++;
        }
        return out;
    };
}

export const sha3_256 = (input) => sponge(136, 0x06, input)(32);
export const sha3_512 = (input) => sponge(72, 0x06, input)(64);
export const shake128 = (input) => sponge(168, 0x1f, input);
export const shake256 = (input) => sponge(136, 0x1f, input);

export const toHex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
