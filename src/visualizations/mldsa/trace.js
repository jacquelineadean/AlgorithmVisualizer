// Builds the ML-DSA trace: key generation, one signature with every aborted
// attempt recorded, verification, the leak experiment that motivates the
// aborts, and the FIPS 204 parameter table. The UI renders the trace and
// never computes the scheme itself.

import {
    FULL,
    HIGH_VALUES,
    LOW_BOUND,
    PARAMETER_SETS,
    TOY,
    Z_BOUND,
    acceptanceProbability,
    centered,
    centeredVec,
    challengeBits,
    decompose,
    fullSizeAcceptance,
    keyGen,
    largestShift,
    leakExperiment,
    mlDsaSizes,
    passingLowResidues,
    passingMasks,
    sign,
    toHex,
    verify,
} from './model';

export const ACTS = [
    { id: 'keys', name: 'Act I: Keys', actor: 'Signer' },
    { id: 'sign', name: 'Act II: Sign', actor: 'Signer' },
    { id: 'verify', name: 'Act III: Verify', actor: 'Verifier' },
    { id: 'leak', name: 'Act IV: Why abort', actor: 'Attacker' },
    { id: 'full', name: 'Act V: FIPS 204 at full size' },
];

export const DEFAULTS = { message: 'PQC', keySeed: 3, signSeed: 22, skipRejection: false };
export const SEED_MAX = 9999;
export const MESSAGE_PATTERN = /^[\x20-\x7E]{1,32}$/;
export const LEAK_SAMPLES = 4000;

const { n: N, q: Q, k: K, l: L, eta: ETA, tau: TAU, beta: BETA, gamma1: GAMMA1, gamma2: GAMMA2 } = TOY;
const ALPHA = 2 * GAMMA2;
const COEFFICIENTS = N * L;

/* --- Formatting ------------------------------------------------------------ */

const signed = (value) => (value < 0 ? `−${-value}` : String(value));
const tuple = (coeffs) => `(${coeffs.map(signed).join(', ')})`;
const grouped = (value) => value.toLocaleString('en-US');
const shortHex = (bytes) => `${toHex(bytes).slice(0, 16)}…`;

// The challenge as a polynomial, for example "x^2 − x^5".
function challengeText(c) {
    const terms = c
        .map((coefficient, degree) => ({ coefficient, degree }))
        .filter((term) => term.coefficient !== 0)
        .map(({ coefficient, degree }, position) => {
            const power = degree === 0 ? '1' : degree === 1 ? 'x' : `x^${degree}`;
            if (position === 0) return coefficient < 0 ? `−${power}` : power;
            return coefficient < 0 ? `− ${power}` : `+ ${power}`;
        });
    return terms.join(' ');
}

// "1873 = 4·416 + 209". In the top bucket the split holds mod q only.
function splitText(value) {
    const { r1, r0 } = decompose(value);
    const exact = r1 * ALPHA + r0 === value;
    return `${value} ${exact ? '=' : '≡'} ${r1}·${ALPHA} + (${signed(r0)})${exact ? '' : ` (mod ${Q})`}`;
}

const checkLabel = { z: 'check 1', low: 'check 2', both: 'both checks' };

const outcomeText = (attempt) =>
    attempt.accepted ? 'passed both checks' : `failed ${checkLabel[attempt.failed]}`;

function failureSummary(failed) {
    if (failed.length === 0) return '';
    if (failed.length === 1) {
        return `The signer discarded attempt ${failed[0].kappa}, which failed ${checkLabel[failed[0].failed]}.`;
    }
    const parts = Object.entries(checkLabel)
        .map(([id, label]) => ({ label, total: failed.filter((attempt) => attempt.failed === id).length }))
        .filter((part) => part.total > 0);
    if (parts.length === 1) {
        return `The signer discarded ${failed.length} attempts, and all ${failed.length} failed ${parts[0].label}.`;
    }
    const phrases = parts.map((part) => `${part.total} failed ${part.label}`);
    return `The signer discarded ${failed.length} attempts: ${phrases.slice(0, -1).join(', ')} and ${phrases.at(-1)}.`;
}

/* --- Validation ------------------------------------------------------------ */

function checkInputs({ message, keySeed, signSeed }) {
    if (typeof message !== 'string' || message.length === 0) {
        throw new Error('Type a message to sign.');
    }
    if (message.length > 32) throw new Error('Keep the message to 32 characters.');
    if (!MESSAGE_PATTERN.test(message)) {
        throw new Error('Use printable ASCII characters only: letters, digits, punctuation and spaces.');
    }
    for (const [label, seed] of [['key seed', keySeed], ['signing seed', signSeed]]) {
        if (!Number.isInteger(seed) || seed < 1 || seed > SEED_MAX) {
            throw new Error(`The ${label} must be a whole number from 1 to ${SEED_MAX}.`);
        }
    }
}

/* --- The trace ------------------------------------------------------------- */

// inputs: { message: string, keySeed: int, signSeed: int, skipRejection: bool }
export function buildMldsaTrace({ message, keySeed, signSeed, skipRejection = false }) {
    checkInputs({ message, keySeed, signSeed });

    const key = keyGen(keySeed);
    const { A, s1, s2, t } = key;
    const signing = sign(key, message, signSeed, { skipRejection });
    const { mu, attempts, released, signature } = signing;
    const first = attempts[0];
    const failed = attempts.filter((attempt) => !attempt.accepted && attempt !== released);
    const check = verify(key, message, signature);
    const acceptance = acceptanceProbability();

    const firstY = centeredVec(first.y);
    const firstZ = centeredVec(first.z);
    const firstCs1 = centeredVec(first.cs1);
    const firstShift = largestShift(first.cs1);
    const zTooLarge = firstZ.flat().filter((value) => Math.abs(value) >= Z_BOUND).length;
    const lowTooLarge = first.r0.flat().filter((value) => Math.abs(value) >= LOW_BOUND).length;

    // The coefficient of the released attempt that the HighBits lemma is
    // shown on: one where the high parts differ if any does, otherwise the
    // one whose low part sits closest to the bucket edge.
    const tight = { poly: 0, index: 0 };
    let highMismatches = 0;
    released.r0.forEach((poly, j) =>
        poly.forEach((value, i) => {
            const differs = decompose(released.r[j][i]).r1 !== released.w1[j][i];
            if (differs) highMismatches++;
            const closer = Math.abs(value) > Math.abs(released.r0[tight.poly][tight.index]);
            if ((differs && highMismatches === 1) || (highMismatches === 0 && closer)) {
                tight.poly = j;
                tight.index = i;
            }
        })
    );
    const tightR = released.r[tight.poly][tight.index];
    const tightW = released.w[tight.poly][tight.index];
    const tightLow = Math.abs(released.r0[tight.poly][tight.index]);
    const tightShift = centered(released.cs2[tight.poly][tight.index]);

    // The leak experiment follows the coefficient of the released signature
    // where c·s1 is largest.
    const target = largestShift(released.cs1);
    const leak = leakExperiment({
        shift: target.shift,
        seed: keySeed * 10007 + signSeed,
        samples: LEAK_SAMPLES,
    });
    const rejectedSamples = leak.samples - leak.accepted.total;
    const otherShift = target.shift === 0 ? BETA : 0; // a second shift to compare against

    const fullSize = PARAMETER_SETS.map((set) => ({
        ...set,
        beta: set.tau * set.eta,
        gamma2: (FULL.q - 1) / set.gamma2Divisor,
        challengeBits: Math.floor(challengeBits(FULL.n, set.tau)),
        sizes: mlDsaSizes(set),
        modelAttempts: fullSizeAcceptance(set).expectedAttempts,
    }));
    const toyChallenges = Math.round(2 ** challengeBits(N, TAU));

    const probabilityText =
        `P(accept) = (${2 * Z_BOUND - 1}/${2 * GAMMA1})^${COEFFICIENTS} · ` +
        `(${passingLowResidues(TOY)}/${Q})^${N * K} = ${acceptance.pZ.toFixed(3)} · ` +
        `${acceptance.pLow.toFixed(3)} = ${acceptance.p.toFixed(3)}`;

    const quoted = `"${message}"`;

    const steps = [
        {
            id: 'ring-parameters',
            act: 'keys',
            title: 'The ring and the parameters',
            provenance: 'pedagogical',
            sourceRefs: [{ key: 'FIPS204', detail: 'Table 1' }, { key: 'DKLLSS18' }],
            explanation:
                'ML-DSA computes with polynomials whose coefficients are integers mod q. ' +
                `The toy uses ${N} coefficients per polynomial and q = ${Q}. ` +
                `Multiplication wraps with x^${N} = −1, so every product keeps ${N} coefficients. ` +
                `The matrix A is ${K} by ${L}, so each vector holds ${COEFFICIENTS} coefficients. ` +
                `Secret coefficients lie in [−${ETA}, ${ETA}], and a challenge has ${TAU} nonzero terms. ` +
                `A challenge times a secret therefore has coefficients of at most β = ${TAU}·${ETA} = ${BETA}.`,
            caveat: {
                provenance: 'modern',
                text:
                    `Every ML-DSA parameter set uses n = ${FULL.n} and q = ${FULL.q}, and multiplies with ` +
                    `the number-theoretic transform. A ring of ${N} coefficients gives no security.`,
                sourceRefs: [{ key: 'FIPS204', detail: 'Table 1' }],
            },
            kind: 'values',
            data: {
                values: [
                    { label: 'ring', value: `Z_${Q}[x]/(x^${N} + 1)` },
                    { label: 'matrix A', value: `${K} × ${L}` },
                    { label: 'secret bound η', value: ETA },
                    { label: 'challenge weight τ', value: TAU },
                    { label: 'β = τ·η', value: BETA },
                    { label: 'mask bound γ1', value: GAMMA1 },
                    { label: 'bucket half-width γ2', value: GAMMA2 },
                    { label: 'HighBits values', value: HIGH_VALUES },
                ],
            },
        },
        {
            id: 'sample-key',
            act: 'keys',
            title: 'Sample A, s1 and s2',
            provenance: 'pedagogical',
            sourceRefs: [{ key: 'DKLLSS18' }, { key: 'FIPS204', detail: 'Algorithm 6' }],
            explanation:
                `Key seed ${keySeed} drives a PRNG that draws three objects. ` +
                `The matrix A holds ${K * L} polynomials with coefficients uniform in [0, ${Q - 1}]. ` +
                `The vectors s1 and s2 each hold ${L} polynomials with coefficients in [−${ETA}, ${ETA}]. ` +
                'The signer will publish A and keep s1 and s2 as the private key.',
            caveat: {
                provenance: 'modern',
                text:
                    'ML-DSA expands A, s1 and s2 from one 32-byte seed with SHAKE. ' +
                    'The public key stores a 32-byte seed in place of the matrix A.',
                sourceRefs: [{ key: 'FIPS204', detail: 'Algorithms 6, 32, 33' }],
            },
            kind: 'formula',
            data: {
                caption: `Coefficients listed from x^0 to x^${N - 1}:`,
                lines: [
                    ...A.flatMap((row, i) => row.map((poly, j) => `A[${i}][${j}] = ${tuple(poly)}`)),
                    ...centeredVec(s1).map((poly, j) => `s1[${j}] = ${tuple(poly)}`),
                    ...centeredVec(s2).map((poly, i) => `s2[${i}] = ${tuple(poly)}`),
                ],
            },
        },
        {
            id: 'public-key',
            act: 'keys',
            title: 'Publish t = A·s1 + s2',
            provenance: 'pedagogical',
            sourceRefs: [{ key: 'DKLLSS18' }, { key: 'FIPS204', detail: 'Algorithm 6' }],
            explanation:
                'The signer computes t = A·s1 + s2 and publishes the pair (A, t). ' +
                `The first coefficient of t is ${t[0][0]}, and all ${N * K} look uniform mod ${Q}. ` +
                'Recovering s1 from (A, t) means solving A·s1 ≈ t with an unknown small error s2. ' +
                'That is the Module Learning With Errors problem, and it keeps the private key hidden.',
            caveat: {
                provenance: 'modern',
                text:
                    'The toy publishes all of t, while ML-DSA publishes only the high 10 bits of each ' +
                    `coefficient. The low ${FULL.d} bits stay in the private key. Each signature then carries ` +
                    'a hint that repairs the missing bits during verification.',
                sourceRefs: [{ key: 'FIPS204', detail: 'Algorithms 6, 35, 39' }],
            },
            kind: 'formula',
            data: {
                caption: `t = A·s1 + s2 mod ${Q}:`,
                lines: t.map((poly, i) => `t[${i}] = ${tuple(poly)}`),
                result: `public key (A, t), private key (s1, s2)`,
            },
        },
        {
            id: 'mask',
            act: 'sign',
            title: 'Draw a mask y',
            provenance: 'pedagogical',
            sourceRefs: [{ key: 'LYU09' }, { key: 'FIPS204', detail: 'Algorithm 7' }],
            explanation:
                `Attempt 1 starts with a fresh mask y of ${COEFFICIENTS} coefficients, each uniform in ` +
                `(−${GAMMA1}, ${GAMMA1}]. The response will add y to a term that depends on s1, and y ` +
                `must hide that term. The ${COEFFICIENTS} values of this mask run from ` +
                `${signed(Math.min(...firstY.flat()))} to ${signed(Math.max(...firstY.flat()))}. ` +
                `The toy seeds its PRNG with signing seed ` +
                `${signSeed} and the message hash.`,
            caveat: {
                provenance: 'modern',
                text:
                    'ML-DSA derives y by hashing a private seed, the message representative and 32 bytes of ' +
                    'fresh randomness. FIPS 204 calls this hedged signing and makes it the default. ' +
                    'A deterministic variant replaces the fresh randomness with 32 zero bytes.',
                sourceRefs: [{ key: 'FIPS204', detail: 'Algorithms 2, 7' }],
            },
            kind: 'formula',
            data: {
                caption: 'Attempt 1, mask:',
                lines: firstY.map((poly, j) => `y[${j}] = ${tuple(poly)}`),
            },
        },
        {
            id: 'commit',
            act: 'sign',
            title: 'Commit to the high bits of A·y',
            provenance: 'paper',
            sourceRefs: [
                { key: 'BG14' },
                { key: 'DKLLSS18' },
                { key: 'FIPS204', detail: 'Algorithms 36, 37' },
            ],
            explanation:
                `The signer computes w = A·y, which gives ${N * K} coefficients spread across 0 to ${Q - 1}. ` +
                `HighBits splits each coefficient as w = w1·${ALPHA} + w0 with w0 in (−${GAMMA2}, ${GAMMA2}]. ` +
                `Only w1, a value from 0 to ${HIGH_VALUES - 1}, enters the hash. ` +
                `The first coefficient splits as ${splitText(first.w[0][0])}. ` +
                'Dropping w0 leaves room for a small term that verification cannot remove.',
            kind: 'formula',
            data: {
                caption: 'Attempt 1, commitment:',
                lines: [
                    ...first.w.map((poly, i) => `w[${i}]  = ${tuple(poly)}`),
                    ...first.w1.map((poly, i) => `w1[${i}] = ${tuple(poly)}`),
                ],
            },
        },
        {
            id: 'challenge',
            act: 'sign',
            title: 'Hash the commitment into a challenge',
            provenance: 'pedagogical',
            sourceRefs: [
                { key: 'FS86' },
                { key: 'FIPS1804' },
                { key: 'FIPS204', detail: 'Algorithm 29' },
            ],
            explanation:
                'In an interactive proof, a verifier would now send a random challenge. ' +
                'Fiat and Shamir replace that verifier with a hash of the message and the commitment. ' +
                `The toy computes μ = SHA-256(${quoted}) and then c̃ = SHA-256(μ ‖ w1). ` +
                `SampleInBall expands c̃ into a polynomial with ${TAU} coefficients equal to ±1: ` +
                `c = ${challengeText(first.c)}. ` +
                'The signer cannot adjust w1 after seeing c, because c is computed from w1.',
            caveat: {
                provenance: 'modern',
                text:
                    'ML-DSA uses SHAKE256 for every hash, where the toy uses SHA-256. It builds μ from a ' +
                    'hash of the public key, a context string and the message. HashML-DSA is a second ' +
                    'mode that signs a digest of the message. An ML-DSA-44 challenge has ' +
                    `${PARAMETER_SETS[0].tau} nonzero terms and more than 2^${fullSize[0].challengeBits} ` +
                    `possible values, against ${toyChallenges} here.`,
                sourceRefs: [{ key: 'FIPS204', detail: 'Algorithms 2, 4, 7, 29' }],
            },
            kind: 'values',
            data: {
                values: [
                    { label: 'μ = SHA-256(message)', value: shortHex(mu) },
                    { label: 'c̃ = SHA-256(μ ‖ w1)', value: shortHex(first.cTilde) },
                    { label: 'challenge c', value: challengeText(first.c) },
                    { label: 'possible challenges', value: toyChallenges },
                ],
            },
        },
        {
            id: 'response',
            act: 'sign',
            title: 'Respond with z = y + c·s1',
            provenance: 'paper',
            sourceRefs: [{ key: 'LYU09' }, { key: 'DKLLSS18' }, { key: 'FIPS204', detail: 'Algorithm 7' }],
            explanation:
                'The signer computes the response z = y + c·s1. ' +
                `Each coefficient of c·s1 is a signed sum of ${TAU} secret coefficients, so it lies in ` +
                `[−${BETA}, ${BETA}]. In attempt 1 the largest such term is ${signed(firstShift.shift)}, at ` +
                `coefficient ${firstShift.index} of polynomial ${firstShift.poly}. ` +
                `Every coefficient of z therefore sits within ${BETA} of the matching coefficient of y.`,
            kind: 'formula',
            data: {
                caption: 'Attempt 1, response:',
                lines: [
                    ...firstCs1.map((poly, j) => `c·s1[${j}] = ${tuple(poly)}`),
                    ...firstZ.map((poly, j) => `z[${j}]    = ${tuple(poly)}`),
                ],
            },
        },
        {
            id: 'check-z',
            act: 'sign',
            title: 'Check 1: is z small enough?',
            provenance: 'paper',
            sourceRefs: [{ key: 'LYU09' }, { key: 'DKLLSS18' }, { key: 'FIPS204', detail: 'Algorithm 7' }],
            explanation:
                `The signer releases z only if every coefficient satisfies |z| < γ1 − β = ${Z_BOUND}. ` +
                `A mask spans −${GAMMA1 - 1} to ${GAMMA1}, so some values with |z| ≥ ${Z_BOUND} can occur only ` +
                'for certain secrets. Seeing such a value would tell an attacker something about s1. ' +
                `In attempt 1 the largest |z| is ${first.zNorm}. ` +
                (first.zOk
                    ? `Attempt 1 passes check 1, because ${first.zNorm} is below ${Z_BOUND}.`
                    : `Attempt 1 fails check 1, because ${first.zNorm} is at or above ${Z_BOUND}.`),
            kind: 'values',
            data: {
                values: [
                    { label: 'bound γ1 − β', value: Z_BOUND },
                    { label: 'largest |z|, attempt 1', value: first.zNorm },
                    { label: `coefficients at ${Z_BOUND} or more`, value: zTooLarge },
                    { label: 'check 1', value: first.zOk ? 'pass' : 'fail' },
                ],
            },
        },
        {
            id: 'check-low',
            act: 'sign',
            title: 'Check 2: are the low bits clear of the edge?',
            provenance: 'paper',
            sourceRefs: [
                { key: 'BG14' },
                { key: 'DKLLSS18' },
                { key: 'FIPS204', detail: 'Algorithms 7, 38' },
            ],
            explanation:
                'The verifier will rebuild w − c·s2, because it cannot compute w itself. ' +
                `The signer therefore computes r0 = LowBits(w − c·s2) and requires every |r0| < γ2 − β = ` +
                `${LOW_BOUND}. Inside that margin, adding c·s2 back cannot move a coefficient into the ` +
                `next bucket of ${ALPHA}. In attempt 1 the largest |r0| is ${first.lowNorm}. ` +
                (first.lowOk
                    ? `Attempt 1 passes check 2, because ${first.lowNorm} is below ${LOW_BOUND}.`
                    : `Attempt 1 fails check 2, because ${first.lowNorm} is at or above ${LOW_BOUND}.`),
            kind: 'values',
            data: {
                values: [
                    { label: 'bound γ2 − β', value: LOW_BOUND },
                    { label: 'largest |r0|, attempt 1', value: first.lowNorm },
                    { label: `coefficients at ${LOW_BOUND} or more`, value: lowTooLarge },
                    { label: 'check 2', value: first.lowOk ? 'pass' : 'fail' },
                ],
            },
        },
        {
            id: 'abort-loop',
            act: 'sign',
            title: skipRejection ? 'Rejection skipped: attempt 1 goes out' : 'Restart until both checks pass',
            provenance: 'paper',
            sourceRefs: [{ key: 'LYU09' }, { key: 'DKLLSS18' }, { key: 'FIPS204', detail: 'Table 1' }],
            explanation: skipRejection
                ? 'The rejection step is off, so the signer releases attempt 1 whatever the checks say. ' +
                  `Attempt 1 ${outcomeText(first)}, and its (c̃, z) becomes the signature. ` +
                  'Act IV shows what an attacker learns from signatures made this way. ' +
                  `With the step on, an attempt passes with probability ${acceptance.p.toFixed(3)}.`
                : (attempts.length === 1
                      ? `Attempt 1 passed both checks, so the loop ran once for ${quoted} with signing seed ${signSeed}. ` +
                        'The signature is (c̃, z) from that single attempt. '
                      : 'A failed check sends the signer back to draw a fresh mask y. ' +
                        `For ${quoted} with signing seed ${signSeed}, the loop ran ${attempts.length} times. ` +
                        `${failureSummary(failed)} ` +
                        `The signature is (c̃, z) from attempt ${released.kappa}, the first to pass both checks. `) +
                  `An attempt passes with probability ${acceptance.p.toFixed(3)}, so the toy expects ` +
                  `${acceptance.expectedAttempts.toFixed(2)} attempts per signature. ` +
                  `FIPS 204 lists ${PARAMETER_SETS[0].repetitions} expected attempts for ML-DSA-44.`,
            caveat: {
                provenance: 'modern',
                text:
                    'Real implementations must keep every arithmetic step free of secret-dependent timing. ' +
                    'The number of restarts may vary in the open, because a rejected attempt reveals ' +
                    'nothing about the secret.',
                sourceRefs: [{ key: 'FIPS204' }, { key: 'DKLLSS18' }],
            },
            kind: 'table',
            data: {
                caption: `Every attempt for ${quoted}, signing seed ${signSeed}:`,
                columns: ['attempt κ', `largest |z| (< ${Z_BOUND})`, `largest |r0| (< ${LOW_BOUND})`, 'outcome'],
                rows: attempts.map((attempt) => ({
                    tone: attempt.accepted ? 'pass' : 'fail',
                    cells: [
                        attempt.kappa,
                        attempt.zNorm,
                        attempt.lowNorm,
                        attempt.accepted
                            ? 'accepted'
                            : attempt === released
                              ? `released, ${outcomeText(attempt)}`
                              : `discarded, ${outcomeText(attempt)}`,
                    ],
                })),
                notes: [
                    probabilityText,
                    `expected attempts = 1/${acceptance.p.toFixed(3)} = ${acceptance.expectedAttempts.toFixed(2)}`,
                ],
            },
        },
        {
            id: 'verify-recompute',
            act: 'verify',
            title: 'Rebuild the commitment from public values',
            provenance: 'theorem',
            sourceRefs: [{ key: 'DKLLSS18' }, { key: 'FIPS204', detail: 'Algorithm 8' }],
            explanation:
                'The verifier holds A, t, the message and the signature (c̃, z). ' +
                `It expands c̃ into c = ${challengeText(check.c)} and computes A·z − c·t. ` +
                'Substituting z and t cancels both s1 terms and leaves w − c·s2. ' +
                `The result differs from the signer's w by at most ${BETA} in every coefficient. ` +
                'The verifier never sees w, y, s1 or s2.',
            kind: 'formula',
            data: {
                caption: `Signature from attempt ${released.kappa}:`,
                lines: [
                    'A·z − c·t = A·(y + c·s1) − c·(A·s1 + s2)',
                    '          = A·y − c·s2 = w − c·s2',
                    ...check.wApprox.map((poly, i) => `(A·z − c·t)[${i}] = ${tuple(poly)}`),
                    ...released.r.map((poly, i) => `(w − c·s2)[${i}]  = ${tuple(poly)}`),
                ],
                result: `equal in all ${N * K} coefficients`,
            },
        },
        {
            id: 'highbits-lemma',
            act: 'verify',
            title: highMismatches === 0 ? 'Why the high bits match' : 'Where the high bits break',
            provenance: 'theorem',
            sourceRefs: [{ key: 'DKLLSS18' }, { key: 'BG14' }],
            explanation: released.lowOk
                ? `Check 2 holds for this signature: every low part of w − c·s2 has absolute value below ${LOW_BOUND}. ` +
                  `Adding c·s2 changes a coefficient by at most ${BETA}, so the low part stays inside ` +
                  `(−${GAMMA2}, ${GAMMA2}]. The bucket index cannot change, so HighBits(w − c·s2) equals ` +
                  `HighBits(w) = w1. The tightest coefficient of this signature has |r0| = ${released.lowNorm}.`
                : `This signature skipped check 2, and its largest |r0| is ${released.lowNorm}, at or above ` +
                  `${LOW_BOUND}. The guarantee that adding c·s2 stays inside one bucket is gone. ` +
                  (highMismatches === 0
                      ? `In this run all ${N * K} high parts still match, by luck.`
                      : `In this run ${highMismatches} of ${N * K} high parts ` +
                        `${highMismatches === 1 ? 'differs' : 'differ'}, so the verifier hashes a different w1.`),
            kind: 'formula',
            data: {
                caption:
                    `Coefficient ${tight.index} of polynomial ${tight.poly}, ` +
                    (highMismatches === 0 ? 'the closest to a bucket edge:' : 'where the high parts differ:'),
                lines: [
                    `(w − c·s2) = ${splitText(tightR)}`,
                    `c·s2       = ${signed(tightShift)}`,
                    `w          = ${splitText(tightW)}`,
                    released.lowOk
                        ? `|r0| + β = ${tightLow} + ${BETA} = ${tightLow + BETA} ≤ ${GAMMA2}`
                        : `|r0| + β = ${tightLow} + ${BETA} = ${tightLow + BETA} > ${GAMMA2 - 1}`,
                ],
                result:
                    highMismatches === 0
                        ? `HighBits(w − c·s2) = HighBits(w) in all ${N * K} coefficients`
                        : `HighBits differs in ${highMismatches} of ${N * K} coefficients`,
            },
        },
        {
            id: 'verdict',
            act: 'verify',
            title: check.ok ? 'Accept the signature' : 'Reject the signature',
            provenance: 'paper',
            sourceRefs: [{ key: 'FIPS204', detail: 'Algorithm 8' }, { key: 'DKLLSS18' }],
            explanation:
                'The verifier runs two tests and accepts only if both pass. ' +
                (check.zOk
                    ? `The first test passes, because the largest |z| is ${check.zNorm}, below ${Z_BOUND}. `
                    : `The first test fails, because the largest |z| is ${check.zNorm} and the limit is ${Z_BOUND - 1}. `) +
                (check.hashOk
                    ? 'The second test passes, because hashing μ with the rebuilt high bits reproduces c̃. '
                    : 'The second test fails, because hashing μ with the rebuilt high bits gives a different c̃. ') +
                (check.ok
                    ? `The verifier therefore accepts the signature on ${quoted}. ` +
                      'A change to one character of the message changes μ, and the second test then fails.'
                    : `The verifier therefore rejects the signature on ${quoted}. ` +
                      'A signer that skips the rejection step often produces signatures that fail here.'),
            caveat: {
                provenance: 'modern',
                text:
                    'The ML-DSA verifier holds only the high bits of t. It computes A·z − c·t1·2^13 and ' +
                    'corrects the result with the hint from the signature before hashing.',
                sourceRefs: [{ key: 'FIPS204', detail: 'Algorithms 8, 40' }],
            },
            kind: 'values',
            data: {
                values: [
                    { label: `largest |z| (< ${Z_BOUND})`, value: `${check.zNorm}, ${check.zOk ? 'pass' : 'fail'}` },
                    { label: 'c̃ in the signature', value: shortHex(signature.cTilde) },
                    { label: 'c̃ recomputed', value: shortHex(check.cTilde) },
                    { label: 'hash test', value: check.hashOk ? 'pass' : 'fail' },
                    { label: 'verdict', value: check.ok ? 'accept' : 'reject' },
                ],
            },
        },
        {
            id: 'leak-without',
            act: 'leak',
            title: 'Without rejection, z drifts with the secret',
            provenance: 'pedagogical',
            sourceRefs: [{ key: 'LYU09' }, { key: 'LYU12' }],
            explanation:
                target.shift === 0
                    ? 'For this challenge every coefficient of c·s1 is 0, so this run shows no drift. ' +
                      `The experiment still draws ${grouped(leak.samples)} masks for one coefficient of z. ` +
                      `The values fill [${signed(leak.unrejected.min)}, ${leak.unrejected.max}], the plain mask range. ` +
                      'Change the key seed or the message to see a nonzero shift.'
                    : `Take coefficient ${target.index} of z[${target.poly}], where c·s1 contributes ` +
                      `${signed(target.shift)}. The experiment keeps c fixed and draws ` +
                      `${grouped(leak.samples)} fresh masks for that coefficient. ` +
                      `Every sample equals y + (${signed(target.shift)}), so the observed values run from ` +
                      `${signed(leak.unrejected.min)} to ${leak.unrejected.max}. ` +
                      `A mask alone would run from −${GAMMA1 - 1} to ${GAMMA1}. ` +
                      `The attacker computes (min + max − 1)/2 = ${signed(leak.recoveredShift)}, the ` +
                      'secret-dependent term. ' +
                      `Each such term is a signed sum of ${TAU} coefficients of s1, and enough of them ` +
                      'determine s1.',
            kind: 'values',
            data: {
                values: [
                    { label: 'true shift (c·s1)', value: signed(target.shift) },
                    { label: 'samples', value: grouped(leak.samples) },
                    { label: 'observed minimum', value: signed(leak.unrejected.min) },
                    { label: 'observed maximum', value: signed(leak.unrejected.max) },
                    { label: '(min + max − 1)/2', value: signed(leak.recoveredShift) },
                ],
            },
        },
        {
            id: 'leak-with',
            act: 'leak',
            title: 'With rejection, z has one fixed range',
            provenance: 'theorem',
            sourceRefs: [{ key: 'LYU09' }, { key: 'LYU12' }, { key: 'DKLLSS18' }],
            explanation:
                `Check 1 keeps a sample only if |z| < ${Z_BOUND}. ` +
                `Of the ${grouped(leak.samples)} samples, ${grouped(leak.accepted.total)} pass, and they run from ` +
                `${signed(leak.accepted.min)} to ${leak.accepted.max}. ` +
                `That range is the same for every shift from −${BETA} to ${BETA}. ` +
                `Each value in it appears with probability 1/${2 * GAMMA1}, whatever the shift is. ` +
                'The accepted values therefore carry no information about s1. ' +
                `The price is the ${grouped(rejectedSamples)} samples that the signer threw away.`,
            kind: 'values',
            data: {
                values: [
                    { label: 'accepted samples', value: grouped(leak.accepted.total) },
                    { label: 'accepted range', value: `[${signed(leak.accepted.min)}, ${leak.accepted.max}]` },
                    {
                        label: `passing masks, shift ${signed(target.shift)}`,
                        value: `${passingMasks(target.shift)} of ${2 * GAMMA1}`,
                    },
                    {
                        label: `passing masks, shift ${signed(otherShift)}`,
                        value: `${passingMasks(otherShift)} of ${2 * GAMMA1}`,
                    },
                    { label: 'rejected samples', value: grouped(rejectedSamples) },
                ],
            },
        },
        {
            id: 'fips-sizes',
            act: 'full',
            title: 'ML-DSA at full size',
            provenance: 'modern',
            sourceRefs: [{ key: 'FIPS204', detail: 'Tables 1, 2' }],
            explanation:
                `FIPS 204 fixes n = ${FULL.n} and q = ${FULL.q} and defines three parameter sets. ` +
                'Each size below follows from the packing rules of the standard. ' +
                `A public key spends 10 bits on each coefficient of t, after dropping the low ${FULL.d}. ` +
                'A signature holds c̃, then 18 or 20 bits for each coefficient of z, then a hint. ' +
                `An ML-DSA-44 public key takes ${grouped(fullSize[0].sizes.publicKey)} bytes and a signature ` +
                `takes ${grouped(fullSize[0].sizes.signature)} bytes. ` +
                'The test suite checks all three signature lengths against the ML-DSA built into Node. ' +
                'The last row applies the two-check model of this page to the full-size parameters.',
            kind: 'table',
            data: {
                caption: `Computed from the parameters, with n = ${FULL.n} and q = ${FULL.q}:`,
                columns: ['', ...fullSize.map((set) => set.name)],
                rows: [
                    ['matrix k × l', (set) => `${set.k} × ${set.l}`],
                    ['secret bound η', (set) => set.eta],
                    ['challenge weight τ', (set) => set.tau],
                    ['β = τ·η', (set) => set.beta],
                    ['mask bound γ1', (set) => `2^${set.gamma1Bits}`],
                    ['bucket half-width γ2', (set) => grouped(set.gamma2)],
                    ['challenge space, bits', (set) => set.challengeBits],
                    ['public key, bytes', (set) => grouped(set.sizes.publicKey)],
                    ['signature, bytes', (set) => grouped(set.sizes.signature)],
                    ['private key, bytes', (set) => grouped(set.sizes.privateKey)],
                    ['expected attempts, FIPS 204 Table 1', (set) => set.repetitions],
                    ['expected attempts, two-check model', (set) => set.modelAttempts.toFixed(2)],
                ].map(([label, cell]) => ({ cells: [label, ...fullSize.map(cell)] })),
                notes: [],
            },
        },
    ];

    return {
        steps,
        artifacts: {
            params: { ...TOY, zBound: Z_BOUND, lowBound: LOW_BOUND },
            inputs: { message, keySeed, signSeed, skipRejection },
            key: {
                A: A.map((row) => centeredVec(row)),
                s1: centeredVec(s1),
                s2: centeredVec(s2),
                t: centeredVec(t),
            },
            mu: toHex(mu),
            attempts: attempts.map((attempt) => ({
                kappa: attempt.kappa,
                y: centeredVec(attempt.y),
                w1: attempt.w1,
                cTilde: toHex(attempt.cTilde),
                c: attempt.c,
                z: centeredVec(attempt.z),
                r0: attempt.r0,
                zNorm: attempt.zNorm,
                lowNorm: attempt.lowNorm,
                zOk: attempt.zOk,
                lowOk: attempt.lowOk,
                failed: attempt.failed,
                accepted: attempt.accepted,
            })),
            releasedKappa: released.kappa,
            signature: { cTilde: toHex(signature.cTilde), z: centeredVec(signature.z) },
            verification: {
                ok: check.ok,
                zOk: check.zOk,
                hashOk: check.hashOk,
                zNorm: check.zNorm,
                w1: check.w1,
                highMismatches,
            },
            acceptance,
            leak: { ...leak, poly: target.poly, index: target.index },
            fullSize: fullSize.map(({ name, sizes, repetitions, modelAttempts }) => ({
                name,
                ...sizes,
                repetitions,
                modelAttempts,
            })),
        },
    };
}
