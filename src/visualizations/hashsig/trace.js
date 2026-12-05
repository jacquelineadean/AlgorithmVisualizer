// Builds the hash-based signature trace: a Winternitz one-time signature, a
// Merkle tree over 8 one-time keys, then the SLH-DSA structure and its sizes.
// The UI renders the trace and computes nothing.

import {
    LEAVES,
    LEN,
    LEN1,
    SLH_DSA_SETS,
    W,
    authPath,
    buildKey,
    exposedDepths,
    forgeRaiseDigit,
    getSlhDsaSet,
    messageDigits,
    randomizedLeaf,
    repeatProbability,
    rootFromPath,
    secondMessageFor,
    signableCount,
    slhDsaSizes,
    verify,
    wotsEndsFromSignature,
    wotsSign,
} from './model';

export const ACTS = [
    { id: 'ots', name: 'One-time signature', actor: 'Winternitz chains' },
    { id: 'tree', name: 'Many signatures', actor: 'Merkle tree' },
    { id: 'slh', name: 'Stateless: SLH-DSA', actor: 'FIPS 205' },
];

export const DEFAULTS = { message: 'PQC', leaf: 5, seed: 7, forge: false, set: '128s' };

export const MAX_SEED = 9999;

const num = (value) => value.toLocaleString('en-US');
const hexDigit = (digit) => digit.toString(16);
const role = (chain) => (chain < LEN1 ? 'message' : 'checksum');
const mark = (chain) => (chain < LEN1 ? undefined : 'checksum');

// inputs: { message: string, leaf: 0..7, seed: 0..9999, forge?: boolean, set?: id }
export function buildHashsigTrace({
    message,
    leaf,
    seed,
    forge = DEFAULTS.forge,
    set = DEFAULTS.set,
}) {
    if (typeof message !== 'string' || !/^[\x20-\x7E]{1,32}$/.test(message)) {
        throw new Error('Type a message of 1 to 32 printable ASCII characters.');
    }
    if (!Number.isInteger(leaf) || leaf < 0 || leaf >= LEAVES) {
        throw new Error(`Leaf index must be a whole number from 0 to ${LEAVES - 1}.`);
    }
    if (!Number.isInteger(seed) || seed < 0 || seed > MAX_SEED) {
        throw new Error(`Seed must be a whole number from 0 to ${MAX_SEED}.`);
    }
    const params = getSlhDsaSet(set);
    if (!params) {
        const known = SLH_DSA_SETS.map((entry) => entry.id).join(', ');
        throw new Error(`Unknown parameter set "${set}". Choose one of ${known}.`);
    }

    /* --- One-time signature ------------------------------------------------ */

    const key = buildKey(seed);
    const { chains, ends, leafValue } = key.oneTimeKeys[leaf];
    const { prefix, digits, checksum, checksumDigits, all } = messageDigits(message);
    const signatureValues = wotsSign(chains, all);
    const verifyEnds = wotsEndsFromSignature(signatureValues, all);
    const chainsMatch = verifyEnds.every((end, j) => end === ends[j]);
    const chainHashes = all.reduce((sum, digit) => sum + (W - 1 - digit), 0);
    const checksumHex = checksumDigits.map(hexDigit).join('');

    const forgery = forge
        ? forgeRaiseDigit({ digits: all, signatureValues, publicEnds: ends })
        : null;
    // The value the forger lacks sits one position below the held one. The
    // page knows it because the page also plays the signer.
    const missing = forgery?.possible ? chains[forgery.drop.chain][forgery.drop.to] : null;

    const secondMessage = secondMessageFor(message);
    const second = messageDigits(secondMessage);
    const lows = exposedDepths(all, second.all);
    const signable = signableCount(lows);
    const patterns = W ** LEN1;
    const drops = all.map((digit, j) => digit - lows[j]);
    const biggestDrop = Math.max(...drops);
    const dropChain = drops.indexOf(biggestDrop);

    /* --- Merkle tree -------------------------------------------------------- */

    const path = authPath(key.levels, leaf);
    const signature = { leaf, wots: signatureValues, path: path.map((node) => node.value) };
    const climb = rootFromPath(leafValue, leaf, signature.path);
    const verification = verify({ message, signature, root: key.root });
    const keygenHashes = LEAVES * LEN * (W - 1);

    /* --- SLH-DSA ------------------------------------------------------------ */

    const sizes = slhDsaSizes(params);
    const sets = SLH_DSA_SETS.map((entry) => ({ ...entry, sizes: slhDsaSizes(entry) }));
    const smallN = slhDsaSizes(SLH_DSA_SETS[0]);
    const largeN = slhDsaSizes(SLH_DSA_SETS[SLH_DSA_SETS.length - 1]);
    const stateless = randomizedLeaf({ message, seed });
    const toyPicks = 4;
    const toyRepeat = repeatProbability(LEAVES, toyPicks);
    const toyRepeatPercent = (toyRepeat * 100).toFixed(1);
    const name = `SLH-DSA-${params.id}`;

    const checksumExplanation = !forge
        ? `Hashing a signature value forward gives a valid value for a higher digit. ` +
          `With chains 0 to 7 alone, a forger could raise any message digit of "${message}". ` +
          `Raising a digit lowers the checksum ${checksum}, and a lower checksum digit sits ` +
          `earlier on its chain. Turn on "Forger raises one digit" to see the exact values.`
        : !forgery.possible
          ? `Every message digit of "${message}" already sits at position 15, so the forger ` +
            'has no digit to raise. Change the message to see the attack on another digest.'
          : `A forger hashes the chain ${forgery.index} signature value once and reaches ` +
            `position ${forgery.to}. Chains 0 to 7 then verify for digit ${forgery.to} in place ` +
            `of ${forgery.from}. The checksum falls from ${forgery.checksumBefore} to ` +
            `${forgery.checksumAfter}, so chain ${forgery.drop.chain} must move from position ` +
            `${forgery.drop.from} back to ${forgery.drop.to}. ` +
            (forgery.rise
                ? `Chain ${forgery.rise.chain} moves forward from ${forgery.rise.from} to ` +
                  `${forgery.rise.to}, which the forger can hash. `
                : '') +
            `The forger holds ${forgery.drop.held} and needs ${missing}, a preimage that only ` +
            'the signer knows.';

    const checksumData = !forgery?.possible
        ? {
              kind: 'values',
              data: {
                  values: [
                      { label: 'checksum', value: `${checksum} = 0x${checksumHex}` },
                      { label: 'chain 8 position', value: checksumDigits[0] },
                      { label: 'chain 9 position', value: checksumDigits[1] },
                      {
                          label: 'message digits below 15',
                          value: digits.filter((digit) => digit < W - 1).length,
                      },
                  ],
              },
          }
        : {
              kind: 'formula',
              data: {
                  caption: `Forged from the signature on "${message}":`,
                  lines: [
                      `chain ${forgery.index}: digit ${forgery.from} → ${forgery.to}, ` +
                          `H(${signatureValues[forgery.index]}) = ${forgery.forgedValue}`,
                      `chain ${forgery.index} check: ${W - 1 - forgery.to} more hashes reach ` +
                          `${forgery.recomputed[forgery.index]} = public key`,
                      `checksum: ${forgery.checksumBefore} → ${forgery.checksumAfter} ` +
                          `(hex ${checksumHex} → ` +
                          `${forgery.forgedDigits.slice(LEN1).map(hexDigit).join('')})`,
                      ...(forgery.rise
                          ? [
                                `chain ${forgery.rise.chain}: position ${forgery.rise.from} → ` +
                                    `${forgery.rise.to}, forger hashes forward ` +
                                    `${forgery.rise.to - forgery.rise.from} times`,
                            ]
                          : []),
                      `chain ${forgery.drop.chain}: position ${forgery.drop.from} → ` +
                          `${forgery.drop.to}, forger holds ${forgery.drop.held}`,
                      `needed: ${missing}, because H(${missing}) = ${forgery.drop.held}`,
                  ],
                  result:
                      `Verifier rejects: chain ${forgery.drop.chain} ends at ` +
                      `${forgery.recomputed[forgery.drop.chain]}, public key says ` +
                      `${ends[forgery.drop.chain]}`,
              },
          };

    const steps = [
        {
            id: 'hash-chain',
            act: 'ots',
            title: 'A hash chain runs one way',
            provenance: 'pedagogical',
            sourceRefs: [{ key: 'LAMPORT79' }, { key: 'FIPS1804', detail: '§6.2' }],
            explanation:
                `Hashing the secret value ${chains[0][0]} gives ${chains[0][1]}, and hashing that ` +
                `gives ${chains[0][2]}. After 15 hashes the chain ends at ${chains[0][W - 1]}, ` +
                'which is public. Anyone can compute a later position from an earlier one. ' +
                'Computing an earlier position means inverting SHA-256, and no practical method ' +
                'exists.',
            caveat: {
                provenance: 'modern',
                text:
                    'This page keeps 4 bytes of each SHA-256 output so values fit on screen. ' +
                    'A 4-byte value falls to about 2^32 guesses. SLH-DSA keeps n = 16, 24 or 32 ' +
                    'bytes. It also feeds a public seed and an address into every chain and ' +
                    'tree hash.',
                sourceRefs: [{ key: 'FIPS205', detail: '§4' }],
            },
            kind: 'formula',
            data: {
                caption: `Chain 0 of one-time key ${leaf}. Each arrow is one hash.`,
                lines: [0, 4, 8, 12].map((start) =>
                    chains[0]
                        .slice(start, start + 4)
                        .map((value, i) => `${start + i}: ${value}`)
                        .join(' → ')
                ),
                result: `position 15 = ${chains[0][W - 1]} (public)`,
            },
        },
        {
            id: 'keygen',
            act: 'ots',
            title: 'Key generation builds 10 chains',
            provenance: 'pedagogical',
            sourceRefs: [{ key: 'HULSING13' }, { key: 'RFC8391', detail: '§3.1' }],
            explanation:
                `The signer derives 10 secret values from seed ${seed}, leaf ${leaf} and the ` +
                `chain number. Hashing each one 15 times costs ${LEN * (W - 1)} hashes and gives ` +
                '10 chain ends. Those 10 ends are the one-time public key. Chains 0 to 7 will ' +
                'carry the message, and chains 8 and 9 will carry the checksum.',
            caveat: {
                provenance: 'modern',
                text:
                    'SLH-DSA derives each secret value from SK.seed with a PRF and the chain ' +
                    `address. A WOTS+ key has ${smallN.len} chains for n = 16 and ${largeN.len} ` +
                    'chains for n = 32.',
                sourceRefs: [{ key: 'FIPS205', detail: '§5' }],
            },
            kind: 'table',
            data: {
                caption: `One-time key ${leaf}: position 0 is secret, position 15 is public.`,
                columns: ['chain', 'carries', 'secret start', 'public end'],
                rows: chains.map((values, j) => ({
                    cells: [j, role(j), values[0], values[W - 1]],
                    mark: mark(j),
                })),
            },
        },
        {
            id: 'digits',
            act: 'ots',
            title: 'The message becomes 8 digits and a checksum',
            provenance: 'pedagogical',
            sourceRefs: [{ key: 'HULSING13' }, { key: 'FIPS1804', detail: '§6.2' }],
            explanation:
                `The SHA-256 digest of "${message}" starts with the 8 hex digits ${prefix}. ` +
                `Each digit picks a position on one chain, here ${digits.join(', ')}. The ` +
                `checksum adds 15 minus each digit and totals ${checksum}. That is ` +
                `${checksumHex} in hex, so chains 8 and 9 get positions ${checksumDigits[0]} ` +
                `and ${checksumDigits[1]}.`,
            caveat: {
                provenance: 'modern',
                text:
                    'WOTS+ inside SLH-DSA signs a value of n bytes. For n = 16 that is ' +
                    `${smallN.len1} message digits and ${smallN.len2} checksum digits.`,
                sourceRefs: [{ key: 'FIPS205', detail: '§5' }],
            },
            kind: 'table',
            data: {
                caption: `Digits of "${message}" with w = 16:`,
                columns: ['chain', 'carries', 'hex digit', 'position', '15 − digit'],
                rows: all.map((digit, j) => ({
                    cells: [j, role(j), hexDigit(digit), digit, j < LEN1 ? W - 1 - digit : ''],
                    mark: mark(j),
                })),
                result:
                    `checksum = ${digits.map((digit) => W - 1 - digit).join(' + ')} = ` +
                    `${checksum} = 0x${checksumHex}`,
            },
        },
        {
            id: 'sign',
            act: 'ots',
            title: 'Signing reveals one value per chain',
            provenance: 'paper',
            sourceRefs: [{ key: 'HULSING13' }, { key: 'RFC8391', detail: '§3.1' }],
            explanation:
                "For each chain the signer publishes the value at the digit's position. " +
                `Chain 0 has digit ${all[0]}, so its signature value is ${signatureValues[0]}. ` +
                `The 10 values take ${LEN * 4} bytes at this toy size. Every position below a ` +
                'digit stays secret with the signer.',
            kind: 'table',
            data: {
                caption: `One-time signature on "${message}" under key ${leaf}:`,
                columns: ['chain', 'position', 'signature value'],
                rows: all.map((digit, j) => ({
                    cells: [j, digit, signatureValues[j]],
                    mark: mark(j),
                })),
            },
        },
        {
            id: 'verify-ots',
            act: 'ots',
            title: 'Verification finishes each chain',
            provenance: 'theorem',
            sourceRefs: [{ key: 'HULSING13' }, { key: 'RFC8391', detail: '§3.1' }],
            explanation:
                'The verifier recomputes the 10 digits from the message. Each signature value ' +
                'is then hashed 15 minus digit more times. Chain 0 takes ' +
                `${W - 1 - all[0]} more hashes and lands on ${verifyEnds[0]}. ` +
                (chainsMatch
                    ? `All 10 results equal the public key after ${chainHashes} hashes, so the ` +
                      'signature is valid.'
                    : 'At least one result differs from the public key, so the signature is ' +
                      'invalid.'),
            kind: 'table',
            data: {
                caption: 'H applied (15 − d) times to each signature value:',
                columns: ['chain', 'position d', 'hashes left', 'chain end', 'public key'],
                rows: all.map((digit, j) => ({
                    cells: [
                        j,
                        digit,
                        W - 1 - digit,
                        verifyEnds[j],
                        verifyEnds[j] === ends[j] ? 'match ✓' : 'differs',
                    ],
                    mark: mark(j),
                })),
                result: `${chainHashes} hashes, 10 of 10 chains match`,
            },
        },
        {
            id: 'checksum',
            act: 'ots',
            title: 'Why the checksum exists',
            provenance: 'paper',
            sourceRefs: [{ key: 'MERKLE89' }, { key: 'HULSING13' }],
            explanation: checksumExplanation,
            ...checksumData,
        },
        {
            id: 'one-time',
            act: 'ots',
            title: 'Why a key signs once',
            provenance: 'paper',
            sourceRefs: [{ key: 'LAMPORT79' }, { key: 'MERKLE89' }],
            explanation:
                `Suppose one-time key ${leaf} also signs the message "${secondMessage}". On every ` +
                'chain the attacker keeps the value at the lower of the two positions. ' +
                (biggestDrop > 0
                    ? `Chain ${dropChain} now exposes position ${lows[dropChain]}, where ` +
                      `"${message}" alone exposed ${all[dropChain]}. `
                    : 'Here both digests give the same 10 positions, so nothing new leaks. ') +
                `One signature allows 1 digit pattern, and both together allow ${num(signable)} ` +
                `of ${num(patterns)}. A forger tests about ${num(Math.round(patterns / signable))} ` +
                'messages to find a digest inside that set.',
            kind: 'table',
            data: {
                caption: `Positions revealed by key ${leaf} after two signatures:`,
                columns: ['chain', `"${message}"`, `"${secondMessage}"`, 'lowest exposed'],
                rows: all.map((digit, j) => ({
                    cells: [j, digit, second.all[j], lows[j]],
                    mark: mark(j),
                })),
                result: `signable digit patterns: 1 → ${num(signable)}`,
            },
        },
        {
            id: 'merkle-tree',
            act: 'tree',
            title: 'A Merkle tree joins 8 one-time keys',
            provenance: 'pedagogical',
            sourceRefs: [{ key: 'MERKLE89' }, { key: 'RFC8391', detail: '§4.1' }],
            explanation:
                `The signer builds 8 one-time keys from seed ${seed}, which costs ` +
                `${num(keygenHashes)} chain hashes. Each leaf is the hash of one key's 10 chain ` +
                'ends. Each parent is the hash of its 2 children. After 3 levels the root ' +
                `${key.root} stands for all 8 keys and is the only public key.`,
            caveat: {
                provenance: 'modern',
                text:
                    `The tree on this page has height 3 and 8 leaves. Each XMSS tree in ${name} ` +
                    `has height ${sizes.hPrime} and ${num(2 ** sizes.hPrime)} leaves, and it hashes every ` +
                    'node together with its address.',
                sourceRefs: [{ key: 'FIPS205', detail: '§6' }],
            },
            kind: 'formula',
            data: {
                caption: 'Every value is 4 bytes of SHA-256 over the level below:',
                lines: [
                    `leaves 0 to 7: ${key.levels[0].join(' ')}`,
                    `level 1: ${key.levels[1].join(' ')}`,
                    `level 2: ${key.levels[2].join(' ')}`,
                ],
                result: `root = ${key.root} (public key)`,
            },
        },
        {
            id: 'auth-path',
            act: 'tree',
            title: `The authentication path for leaf ${leaf}`,
            provenance: 'paper',
            sourceRefs: [{ key: 'MERKLE89' }, { key: 'RFC8391', detail: '§4.1' }],
            explanation:
                `A signature from leaf ${leaf} holds the leaf index, 10 chain values and 3 ` +
                `sibling hashes. The siblings are ${path[0].value}, ${path[1].value} and ` +
                `${path[2].value}, one from each level. Together that is 13 values, or ` +
                `${(LEN + path.length) * 4} bytes, plus the index. The verifier gets nothing ` +
                'else from inside the tree.',
            kind: 'table',
            data: {
                caption: `Siblings of the nodes between leaf ${leaf} and the root:`,
                columns: ['level', 'sibling node', 'value', 'side'],
                rows: path.map((node) => ({
                    cells: [node.level, node.index, node.value, node.side],
                })),
            },
        },
        {
            id: 'verify-root',
            act: 'tree',
            title: 'Verification recomputes the root',
            provenance: 'theorem',
            sourceRefs: [{ key: 'MERKLE89' }, { key: 'RFC8391', detail: '§4.1' }],
            explanation:
                'The verifier finishes the 10 chains and hashes the ends into leaf value ' +
                `${verification.leafValue}. Hashing with each sibling in turn gives ` +
                `${climb.nodes[1].value}, ${climb.nodes[2].value} and ${climb.nodes[3].value}. ` +
                (verification.ok
                    ? `The last value equals the public key ${key.root}, so the signature is valid. `
                    : `The last value differs from the public key ${key.root}, so the signature is invalid. `) +
                `The work was ${chainHashes} chain hashes and 4 tree hashes.`,
            kind: 'formula',
            data: {
                caption: 'Left child first, then right child, at every level:',
                lines: [
                    `leaf ${leaf} = H(10 chain ends) = ${verification.leafValue}`,
                    ...path.map((node, level) => {
                        const own = climb.nodes[level].value;
                        const [left, right] =
                            node.side === 'left' ? [node.value, own] : [own, node.value];
                        return (
                            `level ${level + 1}, node ${climb.nodes[level + 1].index} = ` +
                            `H(${left} ‖ ${right}) = ${climb.nodes[level + 1].value}`
                        );
                    }),
                ],
                result: verification.ok
                    ? `root ${verification.computedRoot} = public key ✓`
                    : `root ${verification.computedRoot} ≠ public key ${key.root}`,
            },
        },
        {
            id: 'state',
            act: 'tree',
            title: 'A reused leaf index breaks security',
            provenance: 'modern',
            sourceRefs: [{ key: 'SP800208' }, { key: 'RFC8554' }, { key: 'RFC8391' }],
            explanation:
                `The signer must record that leaf ${leaf} is spent. A second message under leaf ` +
                `${leaf} repeats the two-signature failure from the first act. LMS and XMSS ` +
                'therefore store a counter of used leaves. A restored backup or a cloned machine ' +
                'would replay old counter values. NIST SP 800-208 requires hardware modules that ' +
                'never export the private key. Firmware signing suits these limits, because one ' +
                'guarded signer issues few signatures.',
            kind: 'values',
            data: {
                values: [
                    { label: 'leaf index in this signature', value: leaf },
                    {
                        label: 'next index a stateful signer may use',
                        value: leaf < LEAVES - 1 ? leaf + 1 : 'none, key exhausted',
                    },
                    { label: 'signatures this key can make', value: LEAVES },
                    {
                        label: `signable patterns if leaf ${leaf} signs twice`,
                        value: num(signable),
                    },
                ],
            },
        },
        {
            id: 'fors',
            act: 'slh',
            title: 'FORS signs the message digest',
            provenance: 'modern',
            sourceRefs: [{ key: 'FIPS205', detail: '§8' }, { key: 'SPHINCSPLUS19' }],
            explanation:
                'SLH-DSA signs the message digest with FORS, a few-time signature. ' +
                `${name} uses ${params.k} trees with ${num(2 ** params.a)} secret leaves each. ` +
                `The digest supplies ${params.k} indices of ${params.a} bits, and each index ` +
                `opens one leaf with its ${params.a}-node path. That part of the signature ` +
                `takes ${params.k} × ${params.a + 1} × ${params.n} = ${num(sizes.forsBytes)} bytes.`,
            kind: 'values',
            data: {
                values: [
                    { label: 'FORS trees k', value: params.k },
                    { label: 'tree height a', value: params.a },
                    { label: 'leaves per tree', value: num(2 ** params.a) },
                    { label: 'digest bits used, k × a', value: sizes.forsBits },
                    { label: 'FORS bytes, k × (a + 1) × n', value: num(sizes.forsBytes) },
                ],
            },
        },
        {
            id: 'hypertree',
            act: 'slh',
            title: 'A hypertree certifies the FORS key',
            provenance: 'modern',
            sourceRefs: [{ key: 'FIPS205', detail: '§7' }, { key: 'SPHINCS15' }],
            explanation:
                'A WOTS+ key at the bottom of the hypertree signs the FORS public key. ' +
                `${name} stacks ${params.d} layers of XMSS trees, each of height ${sizes.hPrime}. ` +
                'Every higher layer signs the root of the tree below it, and the top root is the ' +
                `public key. Each layer adds ${sizes.len} chain values and ${sizes.hPrime} path ` +
                `nodes, ${num(sizes.hypertreeBytes)} bytes in total.`,
            kind: 'values',
            data: {
                values: [
                    { label: 'layers d', value: params.d },
                    { label: "height per tree h' = h / d", value: sizes.hPrime },
                    { label: 'total height h', value: params.h },
                    { label: 'WOTS+ chains per layer, len', value: sizes.len },
                    { label: 'FORS keys under the root', value: `2^${params.h}` },
                    {
                        label: 'hypertree bytes, (h + d × len) × n',
                        value: num(sizes.hypertreeBytes),
                    },
                ],
            },
        },
        {
            id: 'randomized-leaf',
            act: 'slh',
            title: 'A randomized hash picks the leaf',
            provenance: 'modern',
            sourceRefs: [{ key: 'FIPS205', detail: '§9' }, { key: 'SPHINCS15' }],
            explanation:
                'SLH-DSA stores no counter between one signature and the next. The signer ' +
                `hashes the message with a randomizer R. Then ${params.h} bits of the digest ` +
                `select the tree and the leaf. The same rule at toy size sends "${message}" to ` +
                `leaf ${stateless.leaf}. Among 8 leaves, ${toyPicks} random picks repeat one ` +
                `with probability ${toyRepeatPercent}%. Among 2^${params.h} leaves a repeat is ` +
                'rare, and FORS stays safe for a few signatures per key.',
            caveat: {
                provenance: 'pedagogical',
                text:
                    'The toy randomizer is a 4-byte hash of the seed and the message. SLH-DSA ' +
                    'computes R with PRF_msg from SK.prf, optional fresh randomness and the ' +
                    'message. It then hashes R, the public key and the message with H_msg.',
                sourceRefs: [{ key: 'FIPS205', detail: '§9' }],
            },
            kind: 'formula',
            data: {
                caption: `Toy leaf choice for "${message}" with seed ${seed}:`,
                lines: [
                    `R = H(seed ${seed}, "${message}") = ${stateless.randomizer}`,
                    `digest = SHA-256(R ‖ message), first 5 bytes ${stateless.digestHex.slice(0, 10)}`,
                    `leaf = top 3 bits of byte 5 (0x${stateless.digestHex.slice(8, 10)}) = ${stateless.leaf}`,
                    `${name} digest: ${sizes.forsBits} bits for FORS, ${sizes.treeIndexBits} for ` +
                        `the tree, ${sizes.leafIndexBits} for the leaf, m = ${sizes.digestBytes} bytes`,
                ],
                result: `repeat among ${LEAVES} leaves after ${toyPicks} picks: ${toyRepeatPercent}%`,
            },
        },
        {
            id: 'parameters',
            act: 'slh',
            title: 'FIPS 205 parameter sets and sizes',
            provenance: 'modern',
            sourceRefs: [{ key: 'FIPS205', detail: '§11, Table 2' }],
            explanation:
                `An ${name} signature takes ${num(sizes.signatureBytes)} bytes: ` +
                `${sizes.randomizerBytes} for R, ${num(sizes.forsBytes)} for FORS and ` +
                `${num(sizes.hypertreeBytes)} for the hypertree. The public key takes ` +
                `${sizes.publicKeyBytes} bytes and the private key ${sizes.privateKeyBytes}. ` +
                'The "s" sets stack fewer, taller trees, which shrinks signatures and slows ' +
                'signing. The "f" sets stack more, shorter trees, which signs faster and grows ' +
                'signatures.',
            kind: 'table',
            data: {
                caption:
                    'Bytes computed as n × (1 + k × (a + 1) + h + d × len), with w = 16 in every set:',
                columns: ['set', 'n', 'h', 'd', "h'", 'a', 'k', 'len', 'signature', 'public key', 'private key'],
                rows: sets.map((entry) => ({
                    cells: [
                        entry.id,
                        entry.n,
                        entry.h,
                        entry.d,
                        entry.sizes.hPrime,
                        entry.a,
                        entry.k,
                        entry.sizes.len,
                        num(entry.sizes.signatureBytes),
                        entry.sizes.publicKeyBytes,
                        entry.sizes.privateKeyBytes,
                    ],
                    mark: entry.id === params.id ? 'selected' : undefined,
                })),
                result: `${name}: ${num(sizes.signatureBytes)} signature bytes`,
            },
        },
    ];

    return {
        steps,
        artifacts: {
            message,
            leaf,
            seed,
            forge,
            w: W,
            len1: LEN1,
            len: LEN,
            prefix,
            digits,
            checksum,
            checksumDigits,
            allDigits: all,
            chains,
            publicEnds: ends,
            signatureValues,
            verifyEnds,
            chainsMatch,
            forgery,
            missing,
            second: { message: secondMessage, allDigits: second.all, lows, signable, patterns },
            tree: { levels: key.levels, root: key.root },
            path,
            climb: climb.nodes,
            signature,
            verification,
            stateless,
            slh: { set: params, sizes, sets },
        },
    };
}
