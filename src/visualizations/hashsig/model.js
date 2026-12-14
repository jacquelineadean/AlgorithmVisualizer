// Hash-based signatures at toy size: a Winternitz one-time signature, an
// 8-leaf Merkle tree over 8 one-time keys, and the size arithmetic of
// SLH-DSA (FIPS 205). The only primitive is the repo's SHA-256. No UI imports.

import { H0, blocksOf, compress, hex, pad, toBytes } from '../sha256/model';

export const W = 16; // Winternitz parameter: each digit is one hex digit
export const HASH_BYTES = 4; // toy output length, 8 hex digits
export const LEN1 = 8; // message digits (32-bit digest, 4 bits per digit)
export const LEN2 = 2; // checksum digits (largest checksum is 8 × 15 = 120 = 0x78)
export const LEN = LEN1 + LEN2;
export const TREE_HEIGHT = 3;
export const LEAVES = 2 ** TREE_HEIGHT;

/* --- Hashing ---------------------------------------------------------------- */

// SHA-256 over a byte array, composed from the sha256 entry's exports.
export function sha256Bytes(bytes) {
    let state = [...H0];
    for (const block of blocksOf(pad(bytes))) {
        state = compress(state, block).next;
    }
    return state.map(hex).join('');
}

export const hexToBytes = (value) => {
    const bytes = [];
    for (let i = 0; i < value.length; i += 2) bytes.push(parseInt(value.slice(i, i + 2), 16));
    return bytes;
};

// The toy hash H: SHA-256 truncated to 4 bytes, written as 8 hex digits.
export const hash4 = (bytes) => sha256Bytes(bytes).slice(0, HASH_BYTES * 2);

// One step along a chain: H of the previous 4-byte value.
export const chainStep = (value) => hash4(hexToBytes(value));

export function iterate(value, steps) {
    let current = value;
    for (let i = 0; i < steps; i++) current = chainStep(current);
    return current;
}

/* --- Winternitz one-time signature ------------------------------------------ */

// The chain count for a message of `messageBits` bits and digits base w.
// len2 is the number of base-w digits of the largest checksum, len1 × (w − 1).
// Same rule as FIPS 205 section 5 and RFC 8391 section 3.1.
export function wotsLengths(messageBits, w = W) {
    const lgW = Math.log2(w);
    const len1 = Math.ceil(messageBits / lgW);
    let len2 = 0;
    for (let value = len1 * (w - 1); value > 0; value = Math.floor(value / w)) len2++;
    return { len1, len2, len: len1 + len2 };
}

export const checksumOf = (digits) => digits.reduce((sum, digit) => sum + (W - 1 - digit), 0);

// A checksum as LEN2 hex digits, high digit first.
export const checksumDigitsOf = (checksum) => [Math.floor(checksum / W), checksum % W];

export const withChecksum = (digits) => [...digits, ...checksumDigitsOf(checksumOf(digits))];

// Message → 8 hex digits of its SHA-256 digest, plus the 2 checksum digits.
export function messageDigits(message) {
    const digestHex = sha256Bytes(toBytes(message));
    const prefix = digestHex.slice(0, LEN1);
    const digits = prefix.split('').map((char) => parseInt(char, 16));
    const checksum = checksumOf(digits);
    const checksumDigits = checksumDigitsOf(checksum);
    return { digestHex, prefix, digits, checksum, checksumDigits, all: [...digits, ...checksumDigits] };
}

// Secret start of one chain, derived from the seed and the chain's position.
export const secretStart = (seed, leaf, chain) =>
    hash4(toBytes(`hashsig|sk|${seed}|${leaf}|${chain}`));

// All 16 positions of all 10 chains of one-time key `leaf`.
export function wotsChains(seed, leaf) {
    const chains = [];
    for (let chain = 0; chain < LEN; chain++) {
        const values = [secretStart(seed, leaf, chain)];
        for (let position = 1; position < W; position++) {
            values.push(chainStep(values[position - 1]));
        }
        chains.push(values);
    }
    return chains;
}

export const wotsPublic = (chains) => chains.map((values) => values[W - 1]);

// Signature value for digit d = the chain value at position d.
export const wotsSign = (chains, allDigits) => chains.map((values, j) => values[allDigits[j]]);

// The verifier's half: hash each signature value 15 − d more times.
export const wotsEndsFromSignature = (signatureValues, allDigits) =>
    signatureValues.map((value, j) => iterate(value, W - 1 - allDigits[j]));

/* --- Merkle tree ------------------------------------------------------------ */

export const leafHash = (ends) => hash4(ends.flatMap(hexToBytes));

export const nodeHash = (left, right) => hash4([...hexToBytes(left), ...hexToBytes(right)]);

let keyCache = null;

// The whole key: 8 one-time keys and the tree above them. levels[0] holds the
// 8 leaves and levels[3] holds the root. Cached per seed, since the page
// rebuilds its trace on every keystroke.
export function buildKey(seed) {
    if (keyCache && keyCache.seed === seed) return keyCache.key;
    const oneTimeKeys = [];
    for (let leaf = 0; leaf < LEAVES; leaf++) {
        const chains = wotsChains(seed, leaf);
        const ends = wotsPublic(chains);
        oneTimeKeys.push({ chains, ends, leafValue: leafHash(ends) });
    }
    const levels = [oneTimeKeys.map((key) => key.leafValue)];
    for (let level = 0; level < TREE_HEIGHT; level++) {
        const below = levels[level];
        const above = [];
        for (let i = 0; i < below.length; i += 2) above.push(nodeHash(below[i], below[i + 1]));
        levels.push(above);
    }
    const key = { seed, oneTimeKeys, levels, root: levels[TREE_HEIGHT][0] };
    keyCache = { seed, key };
    return key;
}

// The sibling of the leaf's ancestor at each level, bottom to top.
export function authPath(levels, leaf) {
    const path = [];
    let index = leaf;
    for (let level = 0; level < TREE_HEIGHT; level++) {
        const sibling = index ^ 1;
        path.push({
            level,
            index: sibling,
            value: levels[level][sibling],
            side: sibling < index ? 'left' : 'right',
        });
        index >>= 1;
    }
    return path;
}

// Recompute the root from a leaf value and its 3 siblings. `nodes` lists the
// leaf's ancestors, from the leaf itself up to the root.
export function rootFromPath(leafValue, leaf, pathValues) {
    const nodes = [{ level: 0, index: leaf, value: leafValue }];
    let index = leaf;
    let value = leafValue;
    pathValues.forEach((sibling, level) => {
        value = index % 2 === 0 ? nodeHash(value, sibling) : nodeHash(sibling, value);
        index >>= 1;
        nodes.push({ level: level + 1, index, value });
    });
    return { root: value, nodes };
}

/* --- The full toy scheme ---------------------------------------------------- */

export function sign({ message, leaf, seed }) {
    const key = buildKey(seed);
    const { all } = messageDigits(message);
    return {
        leaf,
        wots: wotsSign(key.oneTimeKeys[leaf].chains, all),
        path: authPath(key.levels, leaf).map((node) => node.value),
    };
}

const isValue = (value) => typeof value === 'string' && /^[0-9a-f]{8}$/.test(value);

// Verification uses the message, the signature and the root. Nothing else.
export function verify({ message, signature, root }) {
    const { leaf, wots, path } = signature ?? {};
    const wellFormed =
        Number.isInteger(leaf) &&
        leaf >= 0 &&
        leaf < LEAVES &&
        Array.isArray(wots) &&
        wots.length === LEN &&
        wots.every(isValue) &&
        Array.isArray(path) &&
        path.length === TREE_HEIGHT &&
        path.every(isValue);
    if (!wellFormed) return { ok: false };
    const { all } = messageDigits(message);
    const ends = wotsEndsFromSignature(wots, all);
    const leafValue = leafHash(ends);
    const { root: computedRoot, nodes } = rootFromPath(leafValue, leaf, path);
    return { ok: computedRoot === root, digits: all, ends, leafValue, computedRoot, nodes };
}

/* --- Why the checksum exists ------------------------------------------------ */

// A forger who holds one signature raises the first message digit below 15 by
// one. Inputs are public: the signed digits (8 message + 2 checksum), the 10
// signature values and the 10 chain ends. The forger hashes forward wherever
// a digit rises and is stuck wherever a digit must drop.
export function forgeRaiseDigit({ digits, signatureValues, publicEnds }) {
    const messagePart = digits.slice(0, LEN1);
    const index = messagePart.findIndex((digit) => digit < W - 1);
    if (index === -1) return { possible: false };

    const forgedMessage = [...messagePart];
    forgedMessage[index] += 1;
    const forgedDigits = withChecksum(forgedMessage);
    const checksumBefore = checksumOf(messagePart);
    const checksumAfter = checksumOf(forgedMessage);

    // Forward moves cost hashes. Backward moves need a preimage, so the
    // forger keeps the value already held.
    const forgedSignature = signatureValues.map((value, j) =>
        forgedDigits[j] > digits[j] ? iterate(value, forgedDigits[j] - digits[j]) : value
    );
    const recomputed = wotsEndsFromSignature(forgedSignature, forgedDigits);
    const chainOk = recomputed.map((end, j) => end === publicEnds[j]);

    const moves = [];
    for (let j = LEN1; j < LEN; j++) {
        if (forgedDigits[j] !== digits[j]) {
            moves.push({ chain: j, from: digits[j], to: forgedDigits[j] });
        }
    }
    const drop = moves.find((move) => move.to < move.from);
    const rise = moves.find((move) => move.to > move.from) ?? null;

    return {
        possible: true,
        index,
        from: digits[index],
        to: forgedDigits[index],
        forgedValue: forgedSignature[index],
        forgedDigits,
        forgedSignature,
        recomputed,
        chainOk,
        acceptedWithoutChecksum: chainOk.slice(0, LEN1).every(Boolean),
        acceptedWithChecksum: chainOk.every(Boolean),
        checksumBefore,
        checksumAfter,
        drop: { ...drop, held: signatureValues[drop.chain] },
        rise,
    };
}

/* --- Why a key signs once --------------------------------------------------- */

export const SECOND_MESSAGE = 'QUANTUM';
export const SECOND_MESSAGE_FALLBACK = 'LATTICE';

// The fixed second message the page signs with the same key.
export const secondMessageFor = (message) =>
    message === SECOND_MESSAGE ? SECOND_MESSAGE_FALLBACK : SECOND_MESSAGE;

// After several signatures an attacker holds, on each chain, the value at the
// lowest digit signed. Every position at or above it is one hash away.
export const exposedDepths = (...digitSets) =>
    digitSets[0].map((_, j) => Math.min(...digitSets.map((digits) => digits[j])));

// How many message-digit patterns can be signed from exposed depths `lows`
// (message chains first, then the 2 checksum chains)? A pattern is signable
// when every message digit and both checksum digits sit at or above the
// exposed depth. Counted by a sum-indexed table over the message digits.
export function signableCount(lows) {
    const len1 = lows.length - LEN2;
    const maxSum = len1 * (W - 1);
    let ways = new Array(maxSum + 1).fill(0);
    ways[0] = 1;
    for (let i = 0; i < len1; i++) {
        const next = new Array(maxSum + 1).fill(0);
        for (let sum = 0; sum <= maxSum; sum++) {
            if (ways[sum] === 0) continue;
            for (let digit = lows[i]; digit < W; digit++) next[sum + digit] += ways[sum];
        }
        ways = next;
    }
    let total = 0;
    for (let sum = 0; sum <= maxSum; sum++) {
        const [high, low] = checksumDigitsOf(maxSum - sum);
        if (high >= lows[len1] && low >= lows[len1 + 1]) total += ways[sum];
    }
    return total;
}

/* --- Stateless leaf choice -------------------------------------------------- */

// The toy version of SLH-DSA's rule: hash the message with a randomizer, then
// let digest bits pick the leaf. The 3 bits after the 8 digest digits decide.
export function randomizedLeaf({ message, seed }) {
    const randomizer = hash4(toBytes(`hashsig|prf|${seed}|${message}`));
    const digestHex = sha256Bytes([...hexToBytes(randomizer), ...toBytes(message)]);
    const leaf = parseInt(digestHex.slice(LEN1, LEN1 + 2), 16) >> (8 - TREE_HEIGHT);
    return { randomizer, digestHex, leaf };
}

// Probability that `count` uniform picks among `leaves` leaves repeat a leaf.
export function repeatProbability(leaves, count) {
    let distinct = 1;
    for (let i = 0; i < count; i++) distinct *= Math.max(leaves - i, 0) / leaves;
    return 1 - distinct;
}

/* --- SLH-DSA sizes (FIPS 205) ----------------------------------------------- */

// FIPS 205 Table 2. hPrime = h / d is the height of one XMSS tree. Each row
// covers the SHA2 and the SHAKE variant, which share sizes.
export const SLH_DSA_SETS = [
    { id: '128s', n: 16, h: 63, d: 7, hPrime: 9, a: 12, k: 14, w: 16, category: 1 },
    { id: '128f', n: 16, h: 66, d: 22, hPrime: 3, a: 6, k: 33, w: 16, category: 1 },
    { id: '192s', n: 24, h: 63, d: 7, hPrime: 9, a: 14, k: 17, w: 16, category: 3 },
    { id: '192f', n: 24, h: 66, d: 22, hPrime: 3, a: 8, k: 33, w: 16, category: 3 },
    { id: '256s', n: 32, h: 64, d: 8, hPrime: 8, a: 14, k: 22, w: 16, category: 5 },
    { id: '256f', n: 32, h: 68, d: 17, hPrime: 4, a: 9, k: 35, w: 16, category: 5 },
];

export const getSlhDsaSet = (id) => SLH_DSA_SETS.find((set) => set.id === id);

// Sizes in bytes, computed from the parameters.
//   signature = R (n) + FORS (k trees: 1 secret value + a path nodes, n each)
//             + hypertree (d layers: len WOTS+ values + h/d path nodes, n each)
//             = n × (1 + k × (a + 1) + h + d × len)
export function slhDsaSizes({ n, h, d, a, k, w }) {
    const { len1, len2, len } = wotsLengths(8 * n, w);
    const hPrime = h / d;
    const randomizerBytes = n;
    const forsBytes = n * k * (a + 1);
    const hypertreeBytes = n * (h + d * len);
    return {
        len1,
        len2,
        len,
        hPrime,
        randomizerBytes,
        forsBytes,
        hypertreeBytes,
        signatureBytes: randomizerBytes + forsBytes + hypertreeBytes,
        publicKeyBytes: 2 * n,
        privateKeyBytes: 4 * n,
        // Bits the message digest must supply, and its length m in bytes.
        forsBits: k * a,
        treeIndexBits: h - hPrime,
        leafIndexBits: hPrime,
        digestBytes: Math.ceil((k * a) / 8) + Math.ceil((h - hPrime) / 8) + Math.ceil(hPrime / 8),
    };
}
