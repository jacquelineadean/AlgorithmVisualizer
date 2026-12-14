// @vitest-environment node
import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { sha256, toBytes } from '../sha256/model';
import {
    LEAVES,
    LEN,
    LEN1,
    SLH_DSA_SETS,
    TREE_HEIGHT,
    W,
    authPath,
    buildKey,
    chainStep,
    checksumDigitsOf,
    checksumOf,
    exposedDepths,
    forgeRaiseDigit,
    getSlhDsaSet,
    hash4,
    hexToBytes,
    iterate,
    leafHash,
    messageDigits,
    nodeHash,
    randomizedLeaf,
    repeatProbability,
    rootFromPath,
    secondMessageFor,
    sha256Bytes,
    sign,
    signableCount,
    slhDsaSizes,
    verify,
    withChecksum,
    wotsEndsFromSignature,
    wotsLengths,
    wotsSign,
} from './model';

const SEED = 7;
const MESSAGES = ['PQC', 'QUANTUM', 'a', 'Hash-based signatures, FIPS 205'];
const nodeSha256 = (bytes) => crypto.createHash('sha256').update(Buffer.from(bytes)).digest('hex');

// A message whose checksum ends in hex digit 0, found by search. It makes the
// forger's checksum borrow from the high digit.
const findMessage = (accept) => {
    for (let i = 0; i < 5000; i++) {
        const message = `m${i}`;
        if (accept(messageDigits(message))) return message;
    }
    throw new Error('no message found');
};

describe('hashing', () => {
    it('sha256Bytes agrees with the repo SHA-256 and with Node', () => {
        expect(sha256Bytes(toBytes('abc'))).toBe(sha256('abc').digest);
        for (const length of [0, 1, 4, 8, 40, 55, 56, 64, 100]) {
            const bytes = Array.from({ length }, (_, i) => (i * 37 + 11) % 256);
            expect(sha256Bytes(bytes)).toBe(nodeSha256(bytes));
        }
    });

    it('the toy hash keeps the first 4 bytes', () => {
        const bytes = toBytes('PQC');
        expect(hash4(bytes)).toBe(nodeSha256(bytes).slice(0, 8));
        expect(chainStep('00ff10a0')).toBe(nodeSha256([0x00, 0xff, 0x10, 0xa0]).slice(0, 8));
        expect(hexToBytes('00ff10a0')).toEqual([0x00, 0xff, 0x10, 0xa0]);
    });
});

describe('Winternitz digits', () => {
    it('computes len1 and len2 for the toy and for SLH-DSA', () => {
        expect(wotsLengths(32, 16)).toEqual({ len1: LEN1, len2: 2, len: LEN });
        expect(wotsLengths(8 * 16, 16)).toEqual({ len1: 32, len2: 3, len: 35 });
        expect(wotsLengths(8 * 24, 16)).toEqual({ len1: 48, len2: 3, len: 51 });
        expect(wotsLengths(8 * 32, 16)).toEqual({ len1: 64, len2: 3, len: 67 });
    });

    it('turns "PQC" into 8 digest digits and a 2-digit checksum', () => {
        const { prefix, digits, checksum, checksumDigits, all } = messageDigits('PQC');
        expect(prefix).toBe(nodeSha256(toBytes('PQC')).slice(0, 8));
        expect(prefix).toBe('1e16ce79');
        expect(digits).toEqual([1, 14, 1, 6, 12, 14, 7, 9]);
        expect(checksum).toBe(56);
        expect(checksumDigits).toEqual([3, 8]);
        expect(all).toHaveLength(LEN);
    });

    it('the checksum falls whenever a digit rises', () => {
        const { digits } = messageDigits('PQC');
        for (let i = 0; i < LEN1; i++) {
            if (digits[i] === W - 1) continue;
            const raised = [...digits];
            raised[i] += 1;
            expect(checksumOf(raised)).toBe(checksumOf(digits) - 1);
        }
        expect(checksumDigitsOf(120)).toEqual([7, 8]);
        expect(withChecksum(new Array(LEN1).fill(15)).slice(LEN1)).toEqual([0, 0]);
    });
});

describe('hash chains', () => {
    const key = buildKey(SEED);

    it('every position is one hash after the previous one', () => {
        for (const { chains } of key.oneTimeKeys) {
            expect(chains).toHaveLength(LEN);
            for (const values of chains) {
                expect(values).toHaveLength(W);
                for (let p = 1; p < W; p++) expect(values[p]).toBe(chainStep(values[p - 1]));
            }
        }
    });

    it('H^(15 − d)(sig_d) equals the public value on every chain', () => {
        for (const message of MESSAGES) {
            const { all } = messageDigits(message);
            for (let leaf = 0; leaf < LEAVES; leaf++) {
                const { chains, ends } = key.oneTimeKeys[leaf];
                const signatureValues = wotsSign(chains, all);
                signatureValues.forEach((value, j) => {
                    expect(value).toBe(iterate(chains[j][0], all[j]));
                    expect(iterate(value, W - 1 - all[j])).toBe(ends[j]);
                });
                expect(wotsEndsFromSignature(signatureValues, all)).toEqual(ends);
            }
        }
    });
});

describe('Merkle tree', () => {
    const key = buildKey(SEED);

    it('has 8 leaves, 3 levels above them and one root', () => {
        expect(key.levels.map((level) => level.length)).toEqual([8, 4, 2, 1]);
        expect(key.levels[0]).toEqual(key.oneTimeKeys.map(({ ends }) => leafHash(ends)));
        expect(key.levels[1][0]).toBe(nodeHash(key.levels[0][0], key.levels[0][1]));
        expect(key.root).toBe(key.levels[TREE_HEIGHT][0]);
    });

    it("every leaf's authentication path leads to the same root", () => {
        for (let leaf = 0; leaf < LEAVES; leaf++) {
            const path = authPath(key.levels, leaf);
            expect(path).toHaveLength(TREE_HEIGHT);
            const { root, nodes } = rootFromPath(
                key.levels[0][leaf],
                leaf,
                path.map((node) => node.value)
            );
            expect(root).toBe(key.root);
            nodes.forEach((node) => expect(key.levels[node.level][node.index]).toBe(node.value));
        }
    });

    it('a different seed gives a different key', () => {
        expect(buildKey(8).root).not.toBe(key.root);
        expect(buildKey(SEED).root).toBe(key.root);
    });
});

describe('sign and verify', () => {
    const { root } = buildKey(SEED);

    it('accepts an honest signature from every leaf', () => {
        for (const message of MESSAGES) {
            for (let leaf = 0; leaf < LEAVES; leaf++) {
                const signature = sign({ message, leaf, seed: SEED });
                expect(signature.wots).toHaveLength(LEN);
                expect(signature.path).toHaveLength(TREE_HEIGHT);
                expect(verify({ message, signature, root }).ok).toBe(true);
            }
        }
    });

    it('rejects a changed message', () => {
        const signature = sign({ message: 'PQC', leaf: 5, seed: SEED });
        expect(verify({ message: 'PQD', signature, root }).ok).toBe(false);
        expect(verify({ message: 'pqc', signature, root }).ok).toBe(false);
    });

    it('rejects a change to any signature value', () => {
        const signature = sign({ message: 'PQC', leaf: 5, seed: SEED });
        for (let j = 0; j < LEN; j++) {
            const wots = [...signature.wots];
            wots[j] = chainStep(wots[j]);
            expect(verify({ message: 'PQC', signature: { ...signature, wots }, root }).ok).toBe(false);
        }
    });

    it('rejects a wrong authentication path, leaf index or root', () => {
        const signature = sign({ message: 'PQC', leaf: 5, seed: SEED });
        for (let level = 0; level < TREE_HEIGHT; level++) {
            const path = [...signature.path];
            path[level] = chainStep(path[level]);
            expect(verify({ message: 'PQC', signature: { ...signature, path }, root }).ok).toBe(false);
        }
        const otherLeaf = sign({ message: 'PQC', leaf: 2, seed: SEED });
        const mixed = { ...signature, path: otherLeaf.path };
        expect(verify({ message: 'PQC', signature: mixed, root }).ok).toBe(false);
        expect(verify({ message: 'PQC', signature: { ...signature, leaf: 4 }, root }).ok).toBe(false);
        expect(verify({ message: 'PQC', signature, root: buildKey(8).root }).ok).toBe(false);
    });

    it('rejects malformed signatures', () => {
        const signature = sign({ message: 'PQC', leaf: 5, seed: SEED });
        expect(verify({ message: 'PQC', signature: null, root }).ok).toBe(false);
        expect(verify({ message: 'PQC', signature: { ...signature, leaf: 8 }, root }).ok).toBe(false);
        expect(
            verify({ message: 'PQC', signature: { ...signature, wots: signature.wots.slice(1) }, root }).ok
        ).toBe(false);
        expect(
            verify({ message: 'PQC', signature: { ...signature, path: ['zz'] }, root }).ok
        ).toBe(false);
    });
});

describe('the forgery the checksum stops', () => {
    const key = buildKey(SEED);
    const forgeFor = (message, leaf = 5) => {
        const { chains, ends, leafValue } = key.oneTimeKeys[leaf];
        const { all } = messageDigits(message);
        const signatureValues = wotsSign(chains, all);
        const forgery = forgeRaiseDigit({ digits: all, signatureValues, publicEnds: ends });
        return { chains, ends, leafValue, all, signatureValues, forgery };
    };

    it('succeeds on the message digits and fails on the checksum', () => {
        for (const message of MESSAGES) {
            const { chains, ends, leafValue, all, signatureValues, forgery } = forgeFor(message);
            expect(forgery.possible).toBe(true);
            // The raised digit: one hash forward, and that chain still verifies.
            expect(forgery.to).toBe(forgery.from + 1);
            expect(forgery.forgedValue).toBe(chainStep(signatureValues[forgery.index]));
            expect(forgery.forgedValue).toBe(chains[forgery.index][forgery.to]);
            expect(forgery.chainOk.slice(0, LEN1)).toEqual(new Array(LEN1).fill(true));
            expect(forgery.acceptedWithoutChecksum).toBe(true);
            // The checksum: it falls by 1, and one checksum chain must go back.
            expect(forgery.checksumAfter).toBe(forgery.checksumBefore - 1);
            expect(forgery.drop.chain).toBeGreaterThanOrEqual(LEN1);
            expect(forgery.drop.to).toBe(forgery.drop.from - 1);
            expect(forgery.drop.held).toBe(signatureValues[forgery.drop.chain]);
            expect(forgery.chainOk[forgery.drop.chain]).toBe(false);
            expect(forgery.acceptedWithChecksum).toBe(false);
            // What the forger lacks is the signer's value one position back.
            const missing = chains[forgery.drop.chain][forgery.drop.to];
            expect(chainStep(missing)).toBe(forgery.drop.held);
            expect(forgery.forgedSignature).not.toContain(missing);
            // The forged values do not lead to the signed leaf.
            expect(leafHash(forgery.recomputed)).not.toBe(leafValue);
            expect(forgery.recomputed[forgery.drop.chain]).toBe(chainStep(ends[forgery.drop.chain]));
            expect(forgery.forgedDigits).toEqual(withChecksum(forgery.forgedDigits.slice(0, LEN1)));
            expect(all[forgery.index]).toBe(forgery.from);
        }
    });

    it('handles a borrow: the low checksum digit rises and the high one drops', () => {
        const message = findMessage(({ checksumDigits }) => checksumDigits[1] === 0);
        const { forgery } = forgeFor(message);
        expect(forgery.drop.chain).toBe(LEN1);
        expect(forgery.rise).toEqual({ chain: LEN1 + 1, from: 0, to: 15 });
        expect(forgery.chainOk[LEN1 + 1]).toBe(true);
        expect(forgery.acceptedWithChecksum).toBe(false);
    });

    it('drops the low checksum digit when no borrow is needed', () => {
        const { forgery, all } = forgeFor('PQC');
        expect(all.slice(LEN1)).toEqual([3, 8]);
        expect(forgery.index).toBe(0);
        expect(forgery.drop).toMatchObject({ chain: 9, from: 8, to: 7 });
        expect(forgery.rise).toBeNull();
    });

    it('reports when no digit can rise', () => {
        const { chains, ends } = key.oneTimeKeys[0];
        const digits = withChecksum(new Array(LEN1).fill(W - 1));
        const forgery = forgeRaiseDigit({
            digits,
            signatureValues: wotsSign(chains, digits),
            publicEnds: ends,
        });
        expect(forgery.possible).toBe(false);
    });
});

describe('why a key signs once', () => {
    it('picks a second message that differs from the first', () => {
        expect(secondMessageFor('PQC')).toBe('QUANTUM');
        expect(secondMessageFor('QUANTUM')).not.toBe('QUANTUM');
    });

    it('one signature allows exactly one digit pattern', () => {
        for (const message of MESSAGES) {
            expect(signableCount(messageDigits(message).all)).toBe(1);
        }
    });

    it('two signatures expose the lower position on each chain and allow more patterns', () => {
        const a = messageDigits('PQC').all;
        const b = messageDigits('QUANTUM').all;
        const lows = exposedDepths(a, b);
        lows.forEach((low, j) => expect(low).toBe(Math.min(a[j], b[j])));
        expect(lows).toEqual([1, 14, 1, 6, 12, 8, 3, 2, 2, 8]);
        expect(signableCount(lows)).toBe(7172693);
        expect(signableCount(lows)).toBeLessThan(W ** LEN1);
    });

    it('signableCount matches a brute-force count on 3 message digits', () => {
        const brute = (lows) => {
            let count = 0;
            for (let x = 0; x < W; x++) {
                for (let y = 0; y < W; y++) {
                    for (let z = 0; z < W; z++) {
                        const [high, low] = checksumDigitsOf(3 * (W - 1) - x - y - z);
                        const ok =
                            x >= lows[0] && y >= lows[1] && z >= lows[2] && high >= lows[3] && low >= lows[4];
                        if (ok) count++;
                    }
                }
            }
            return count;
        };
        for (const lows of [
            [0, 0, 0, 0, 0],
            [3, 9, 1, 1, 4],
            [5, 5, 5, 0, 15],
            [15, 15, 15, 0, 0],
            [2, 0, 7, 2, 0],
        ]) {
            expect(signableCount(lows)).toBe(brute(lows));
        }
        expect(signableCount([0, 0, 0, 0, 0])).toBe(W ** 3);
    });
});

describe('stateless leaf choice', () => {
    it('is deterministic and stays inside the tree', () => {
        for (const message of MESSAGES) {
            const pick = randomizedLeaf({ message, seed: SEED });
            expect(pick).toEqual(randomizedLeaf({ message, seed: SEED }));
            expect(pick.leaf).toBeGreaterThanOrEqual(0);
            expect(pick.leaf).toBeLessThan(LEAVES);
            expect(pick.randomizer).toMatch(/^[0-9a-f]{8}$/);
        }
        expect(randomizedLeaf({ message: 'PQC', seed: SEED }).leaf).toBe(3);
    });

    it('repeat probability follows the birthday product', () => {
        expect(repeatProbability(8, 1)).toBe(0);
        expect(repeatProbability(8, 4)).toBeCloseTo(1 - (8 * 7 * 6 * 5) / 8 ** 4, 12);
        expect(repeatProbability(8, 9)).toBe(1);
    });
});

describe('SLH-DSA sizes (FIPS 205 Table 2)', () => {
    const EXPECTED = {
        '128s': { signature: 7856, publicKey: 32, privateKey: 64, digest: 30, len: 35 },
        '128f': { signature: 17088, publicKey: 32, privateKey: 64, digest: 34, len: 35 },
        '192s': { signature: 16224, publicKey: 48, privateKey: 96, digest: 39, len: 51 },
        '192f': { signature: 35664, publicKey: 48, privateKey: 96, digest: 42, len: 51 },
        '256s': { signature: 29792, publicKey: 64, privateKey: 128, digest: 47, len: 67 },
        '256f': { signature: 49856, publicKey: 64, privateKey: 128, digest: 49, len: 67 },
    };

    it('lists the six parameter sets', () => {
        expect(SLH_DSA_SETS.map((set) => set.id)).toEqual(Object.keys(EXPECTED));
        for (const set of SLH_DSA_SETS) expect(set.h).toBe(set.d * set.hPrime);
    });

    it('the formula reproduces all six signature sizes', () => {
        const sizes = SLH_DSA_SETS.map((set) => slhDsaSizes(set).signatureBytes);
        expect(sizes).toEqual([7856, 17088, 16224, 35664, 29792, 49856]);
    });

    it('reproduces key sizes, digest lengths and chain counts', () => {
        for (const set of SLH_DSA_SETS) {
            const sizes = slhDsaSizes(set);
            const expected = EXPECTED[set.id];
            expect(sizes.publicKeyBytes).toBe(expected.publicKey);
            expect(sizes.privateKeyBytes).toBe(expected.privateKey);
            expect(sizes.digestBytes).toBe(expected.digest);
            expect(sizes.len).toBe(expected.len);
            expect(sizes.len1).toBe(2 * set.n);
            expect(sizes.len2).toBe(3);
            expect(sizes.hPrime).toBe(set.hPrime);
            expect(sizes.signatureBytes).toBe(
                set.n * (1 + set.k * (set.a + 1) + set.h + set.d * sizes.len)
            );
            expect(sizes.randomizerBytes + sizes.forsBytes + sizes.hypertreeBytes).toBe(
                expected.signature
            );
        }
    });

    it("agrees with Node's SLH-DSA-SHA2-128f implementation", () => {
        const { publicKey, privateKey } = crypto.generateKeyPairSync('slh-dsa-sha2-128f');
        const message = Buffer.from('PQC');
        const signature = crypto.sign(null, message, privateKey);
        expect(signature.length).toBe(17088);
        expect(signature.length).toBe(slhDsaSizes(getSlhDsaSet('128f')).signatureBytes);
        expect(crypto.verify(null, message, publicKey, signature)).toBe(true);
    });
});
