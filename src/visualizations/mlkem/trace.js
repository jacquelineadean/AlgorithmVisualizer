// Builds the ML-KEM trace: one key exchange on a toy ring, then the same
// exchange at full size. The UI renders this trace and computes nothing.

import {
    DU,
    DV,
    ETAS,
    K,
    MODULI,
    N,
    centered,
    failureRate,
    parameterTable,
    runReal,
    runToy,
} from './model';

export const ACTS = [
    { id: 'problem', name: 'Act I: Noisy equations', actor: 'Everyone' },
    { id: 'keygen', name: 'Act II: Key generation', actor: 'Alice' },
    { id: 'encaps', name: 'Act III: Encapsulation', actor: 'Bob' },
    { id: 'decaps', name: 'Act IV: Decapsulation', actor: 'Alice' },
    { id: 'standard', name: 'Act V: FIPS 203 at full size', actor: 'Everyone' },
];

// Quoted from FIPS 203 Table 1. Everything else in the table is computed.
const DECAPS_FAILURE = {
    'ML-KEM-512': '2^−138.8',
    'ML-KEM-768': '2^−164.8',
    'ML-KEM-1024': '2^−174.8',
};

const signed = (x) => (x < 0 ? `−${-x}` : String(x));
const list = (values) => `[${values.map(signed).join(', ')}]`;
const small = (poly, q) => list(poly.map((x) => centered(x, q)));
const plain = (poly) => `[${poly.join(', ')}]`;
const percent = (x) => `${(x * 100).toFixed(x > 0 && x < 0.1 ? 1 : 0)}%`;

// inputs: { q, eta, seed, tamper }
export function buildMlkemTrace({ q, eta, seed, tamper }) {
    if (!MODULI.includes(q)) throw new Error(`Modulus q must be one of ${MODULI.join(', ')}.`);
    if (!ETAS.includes(eta)) throw new Error(`Noise width η must be one of ${ETAS.join(', ')}.`);
    if (!Number.isInteger(seed) || seed < 1 || seed > 9999) {
        throw new Error('Seed must be a whole number from 1 to 9999.');
    }

    const run = runToy({ q, eta, seed, tamper });
    const { keys, enc, dec, noise, messageBits, params } = run;
    const { A, s, e, t } = keys;
    const limit = q / 4;
    const rate = failureRate({ q, eta }, 200);
    const real = runReal(seed);
    const table = parameterTable();
    const mBits = messageBits.join('');
    const mPrimeBits = dec.messageBits.join('');
    const withoutNoise = keys.t[0].map((x, i) => (x - e[0][i] + q) % q);
    const budgetUsed = run.maxNoise / limit;

    const steps = [
        {
            id: 'ring',
            act: 'problem',
            title: 'Numbers become short polynomials',
            provenance: 'pedagogical',
            sourceRefs: [{ key: 'FIPS203', detail: '§8, Table 2' }],
            explanation:
                `Every value here is a polynomial with ${N} coefficients, each taken mod q = ${q}. ` +
                `Multiplying two of them wraps around: x^${N} becomes −1. ` +
                `Vectors hold k = ${K} polynomials and the matrix A holds ${K * K}. ` +
                'A strip of cells in the stage is one polynomial.',
            caveat: {
                provenance: 'modern',
                text: 'FIPS 203 uses 256 coefficients, q = 3329, and k = 2, 3 or 4. It multiplies with the number-theoretic transform; this page multiplies term by term.',
                sourceRefs: [{ key: 'FIPS203', detail: '§4.3, §8 Table 2' }],
            },
            kind: 'values',
            data: {
                values: [
                    { label: 'modulus q', value: q },
                    { label: 'coefficients n', value: N },
                    { label: 'module rank k', value: K },
                    { label: 'noise width η', value: eta },
                    { label: 'bits kept, u and v', value: `${DU} and ${DV}` },
                ],
            },
        },
        {
            id: 'lwe',
            act: 'problem',
            title: 'Why noise makes algebra hard',
            provenance: 'paper',
            sourceRefs: [
                { key: 'REGEV05', detail: '§1' },
                { key: 'LS15' },
                { key: 'SHOR97' },
            ],
            explanation:
                'Publish t = A·s with a secret s, and Gaussian elimination recovers s at once. ' +
                'Publish t = A·s + e with a small random e, and elimination amplifies the error until nothing is left. ' +
                'Regev named this problem Learning With Errors and tied it to worst-case lattice problems. ' +
                'ML-KEM uses the module version, with polynomials as the unknowns. ' +
                'Shor’s algorithm breaks RSA and Diffie-Hellman by finding a hidden period. No known algorithm, classical or quantum, solves this problem at ML-KEM’s sizes.',
            caveat: {
                provenance: 'modern',
                text: 'In November 2026 Anthropic published a quantum algorithm for Module-LWE. The UK NCSC and NIST reviewed it and kept their advice: the attack needs resources far beyond any realistic computer, and ML-KEM stays recommended.',
                sourceRefs: [{ key: 'NCSC2026' }, { key: 'NIST2026' }],
            },
            kind: 'formula',
            data: {
                caption: 'First row of the key you are about to generate:',
                lines: [
                    `(A·s)[0]     = ${plain(withoutNoise)}`,
                    `e[0]         = ${small(e[0], q)}`,
                    `t[0] = sum   = ${plain(t[0])}`,
                ],
                result: 'Alice publishes only the last line.',
            },
        },
        {
            id: 'sample-a',
            act: 'keygen',
            title: 'Expand the public matrix A',
            provenance: 'paper',
            sourceRefs: [
                { key: 'KYBER18', detail: '§3' },
                { key: 'FIPS203', detail: 'Algorithm 13' },
            ],
            explanation:
                `Alice fills a ${K}×${K} matrix with uniformly random polynomials mod ${q}. ` +
                'A is public, so she sends a 32-byte seed and everyone regenerates the same matrix from it.',
            caveat: {
                provenance: 'pedagogical',
                text: 'The standard expands the seed with SHAKE128 and rejection sampling. This page uses a small seeded generator in its place.',
                sourceRefs: [{ key: 'FIPS203', detail: 'Algorithm 7' }, { key: 'FIPS202' }],
            },
            kind: 'formula',
            data: {
                lines: A.flatMap((row, i) => row.map((poly, j) => `A[${i}][${j}] = ${plain(poly)}`)),
            },
        },
        {
            id: 'sample-secret',
            act: 'keygen',
            title: 'Draw a small secret and small noise',
            provenance: 'paper',
            sourceRefs: [
                { key: 'KYBER18', detail: '§3' },
                { key: 'FIPS203', detail: 'Algorithm 8' },
            ],
            explanation:
                `Each coefficient of s and e is ${eta} coin flips minus ${eta} coin flips, so it lies between −${eta} and ${eta}. ` +
                'Small values are the whole design: they hide inside t, and later they cancel almost exactly.',
            kind: 'formula',
            data: {
                lines: [
                    ...s.map((poly, i) => `s[${i}] = ${small(poly, q)}`),
                    ...e.map((poly, i) => `e[${i}] = ${small(poly, q)}`),
                ],
            },
        },
        {
            id: 'compute-t',
            act: 'keygen',
            title: 'Publish t = A·s + e',
            provenance: 'paper',
            sourceRefs: [
                { key: 'KYBER18', detail: '§3' },
                { key: 'FIPS203', detail: 'Algorithm 13' },
            ],
            explanation:
                'The encapsulation key is (A, t) and anyone may read it. ' +
                'The decapsulation key is s. ' +
                `Recovering s from (A, t) is the Module-LWE problem in dimension ${K * N}; ML-KEM-768 uses dimension 768.`,
            kind: 'formula',
            data: {
                lines: t.map((poly, i) => `t[${i}] = ${plain(poly)}`),
                result: 'encapsulation key = (A, t)     decapsulation key = s',
            },
        },
        {
            id: 'message',
            act: 'encaps',
            title: 'Bob picks random bits and derives everything from them',
            provenance: 'paper',
            sourceRefs: [
                { key: 'FO99' },
                { key: 'HHK17' },
                { key: 'FIPS203', detail: 'Algorithm 17' },
            ],
            explanation:
                `Bob draws ${N} random bits, m = ${mBits}. ` +
                'He hashes m with the hash of Alice’s key and splits the output in two. ' +
                'One half is the shared key K. The other half seeds all the randomness of the encryption that follows. ' +
                'Encryption is therefore a fixed function of m, which lets Alice repeat it later and compare.',
            caveat: {
                provenance: 'modern',
                text: 'In FIPS 203, m is 32 fresh random bytes and the hash is SHA3-512. An encapsulation must never reuse m.',
                sourceRefs: [{ key: 'FIPS203', detail: '§3.3, Algorithm 17' }, { key: 'SP800227' }],
            },
            kind: 'values',
            data: {
                values: [
                    { label: 'random bits m', value: mBits },
                    { label: 'shared key K (Bob)', value: enc.key },
                    { label: 'encryption seed r', value: `${enc.rSeed.slice(0, 16)}…` },
                ],
            },
        },
        {
            id: 'encrypt-u',
            act: 'encaps',
            title: 'Bob makes his own noisy equations: u = Aᵀ·r + e₁',
            provenance: 'paper',
            sourceRefs: [
                { key: 'LPR10' },
                { key: 'FIPS203', detail: 'Algorithm 14' },
            ],
            explanation:
                'Bob draws his own small vector r and small noise e₁, then computes u from the same public A. ' +
                'u hides r exactly as t hides s. Both sides have now published one LWE sample.',
            kind: 'formula',
            data: {
                lines: [
                    ...enc.r.map((poly, i) => `r[${i}]  = ${small(poly, q)}`),
                    ...enc.e1.map((poly, i) => `e₁[${i}] = ${small(poly, q)}`),
                    ...enc.u.map((poly, i) => `u[${i}]  = ${plain(poly)}`),
                ],
            },
        },
        {
            id: 'encrypt-v',
            act: 'encaps',
            title: 'Bob hides the bits: v = tᵀ·r + e₂ + ⌈q/2⌋·m',
            provenance: 'paper',
            sourceRefs: [
                { key: 'LPR10' },
                { key: 'FIPS203', detail: 'Algorithm 14' },
            ],
            explanation:
                `A 0 bit adds nothing and a 1 bit adds ${params.half}, half of q. ` +
                'The mask tᵀ·r looks uniformly random to anyone without s. ' +
                'Alice can rebuild nearly the same mask from u, because tᵀ·r and sᵀ·u differ only by small terms.',
            kind: 'formula',
            data: {
                lines: [
                    `e₂        = ${small(enc.e2, q)}`,
                    `⌈q/2⌋·m   = ${plain(messageBits.map((bit) => bit * params.half))}`,
                    `v         = ${plain(enc.v)}`,
                ],
            },
        },
        {
            id: 'compress',
            act: 'encaps',
            title: 'Round the ciphertext to save bytes',
            provenance: 'paper',
            sourceRefs: [
                { key: 'KYBER18', detail: '§3' },
                { key: 'FIPS203', detail: '§4.2.1' },
            ],
            explanation:
                `Bob keeps ${DU} bits of each u coefficient and only ${DV} bits of each v coefficient. ` +
                `Rounding v to ${2 ** DV} levels moves each coefficient by up to ${Math.round(q / 2 ** (DV + 1))}. ` +
                'That rounding error is extra noise, and the design budgets for it. ' +
                (tamper
                    ? `In transit, an attacker changes the first value of v from ${enc.cv[0]} to ${run.cvSent[0]}.`
                    : 'The ciphertext crosses the network unchanged.'),
            kind: 'formula',
            data: {
                caption: `Ciphertext c = (u at ${DU} bits, v at ${DV} bits):`,
                lines: [
                    ...enc.cu.map((poly, i) => `c_u[${i}] = ${plain(poly)}`),
                    `c_v    = ${plain(enc.cv)}`,
                    ...(tamper ? [`received = ${plain(run.cvSent)}`] : []),
                ],
            },
        },
        {
            id: 'decrypt',
            act: 'decaps',
            title: 'Alice subtracts her mask: w = v − sᵀ·u',
            provenance: 'paper',
            sourceRefs: [
                { key: 'LPR10' },
                { key: 'FIPS203', detail: 'Algorithm 15' },
            ],
            explanation:
                `Each coefficient of w lands near 0 or near ±${params.half}. ` +
                `Alice reads a 1 when it is closer to ±${params.half} and a 0 otherwise. ` +
                `She decodes ${mPrimeBits}. Bob sent ${mBits}. ` +
                (run.wrongBits === 0
                    ? 'Every bit is correct.'
                    : `${run.wrongBits} of ${N} bits are wrong, because the noise crossed the decision line.`),
            kind: 'formula',
            data: {
                lines: [
                    `w (centered) = ${list(run.wCentered)}`,
                    `decoded bits = ${mPrimeBits}`,
                    `Bob’s bits   = ${mBits}`,
                ],
                result: run.wrongBits === 0 ? 'decryption correct' : `decryption wrong in ${run.wrongBits} bit(s)`,
            },
        },
        {
            id: 'noise-budget',
            act: 'decaps',
            title: 'The noise budget',
            provenance: 'theorem',
            sourceRefs: [
                { key: 'KYBER18', detail: '§3, correctness' },
                { key: 'FIPS203', detail: 'Table 1' },
            ],
            explanation:
                'Expand v − sᵀ·u and the large terms cancel. Five small terms remain beside the message. ' +
                `Decoding succeeds while their sum stays inside ±q/4 = ±${limit.toFixed(2)}. ` +
                `Here the largest sum is ${run.maxNoise}, which uses ${percent(budgetUsed)} of the budget. ` +
                `Across 200 fresh key pairs at q = ${q} and η = ${eta}, decryption failed in ${percent(rate)} of exchanges.`,
            caveat: {
                provenance: 'modern',
                text: 'ML-KEM-768 fails with probability 2^−164.8 per decapsulation. The parameters were chosen so that failures cannot be used to learn the key.',
                sourceRefs: [{ key: 'FIPS203', detail: 'Table 1' }],
            },
            kind: 'table',
            data: {
                caption: 'v − sᵀ·u − ⌈q/2⌋·m = eᵀr − sᵀe₁ + e₂ + Δv − sᵀΔu, per coefficient:',
                columns: ['i', 'eᵀr', 'sᵀe₁', 'e₂', 'Δv (rounding)', 'sᵀΔu', 'total'],
                rows: noise.total.map((total, i) => [
                    i,
                    signed(noise.er[i]),
                    signed(noise.se1[i]),
                    signed(noise.e2[i]),
                    signed(noise.deltaV[i]),
                    signed(noise.sDeltaU[i]),
                    signed(total),
                ]),
                result: `limit ±${limit.toFixed(2)}   largest |total| = ${run.maxNoise}`,
            },
        },
        {
            id: 'reencrypt',
            act: 'decaps',
            title: 'Alice repeats Bob’s encryption and compares',
            provenance: 'paper',
            sourceRefs: [
                { key: 'FO99' },
                { key: 'HHK17' },
                { key: 'FIPS203', detail: 'Algorithm 18' },
            ],
            explanation:
                'Alice hashes the bits she decoded, derives the seed Bob would have used, and encrypts again. ' +
                (dec.accepted
                    ? 'Her ciphertext equals the one she received, so she keeps the key from the hash. ' +
                      'Without this comparison an attacker could send altered ciphertexts and learn s from which ones still decrypt.'
                    : 'Her ciphertext differs from the one she received. ' +
                      (tamper && run.wrongBits === 0
                          ? 'Decryption alone returned the right bits, so only this comparison exposes the change. '
                          : '') +
                      'She returns a key derived from a private value z and the ciphertext. ' +
                      'She raises no error, and the sender cannot tell a rejected ciphertext from an accepted one.'),
            kind: 'values',
            data: {
                values: [
                    { label: 'bits Alice decoded', value: mPrimeBits },
                    { label: 're-encryption matches', value: dec.accepted ? 'yes' : 'no' },
                    {
                        label: dec.accepted ? 'key from G(m′ ‖ H(ek))' : 'rejection key J(z ‖ c)',
                        value: dec.key,
                    },
                ],
            },
        },
        {
            id: 'shared',
            act: 'decaps',
            title: run.keysMatch ? 'Both sides hold the same key' : 'The keys differ',
            provenance: 'paper',
            sourceRefs: [{ key: 'FIPS203', detail: '§3.1, §6.3' }],
            explanation: run.keysMatch
                ? 'Bob and Alice now share a secret that an eavesdropper holding A, t, u and v cannot compute. ' +
                  'They feed it to a key derivation function and encrypt with a symmetric cipher.'
                : 'Alice’s key differs from Bob’s. The first protected message fails to authenticate and the connection closes. ' +
                  (tamper
                      ? 'Turn off the tampering to see the exchange succeed.'
                      : `Lower η or raise q to see the exchange succeed; at q = ${q} and η = ${eta} the noise is too large.`),
            kind: 'values',
            data: {
                values: [
                    { label: 'Bob’s key', value: enc.key },
                    { label: 'Alice’s key', value: dec.key },
                    { label: 'equal', value: run.keysMatch ? 'yes' : 'no' },
                ],
            },
        },
        {
            id: 'real-run',
            act: 'standard',
            title: 'The same exchange with ML-KEM-768, run in this page',
            provenance: 'modern',
            sourceRefs: [
                { key: 'FIPS203', detail: 'Algorithms 16 to 18, Table 3' },
                { key: 'FIPS202' },
            ],
            explanation:
                'This page includes a full FIPS 203 implementation in JavaScript, with SHA-3 and the number-theoretic transform. ' +
                `It just generated a key pair, encapsulated and decapsulated, seeded by ${seed}. ` +
                'It then flipped one ciphertext bit and decapsulated again. ' +
                'The test suite exchanges keys and ciphertexts with OpenSSL 3.5 in both directions.',
            caveat: {
                provenance: 'pedagogical',
                text: 'This implementation is written to be read and its running time depends on secret values. Production code needs a constant-time library.',
                sourceRefs: [{ key: 'KYBERSLASH' }],
            },
            kind: 'values',
            data: {
                values: [
                    {
                        label: `encapsulation key, ${real.encapsulationKeyBytes} bytes`,
                        value: `${real.encapsulationKeyHex}…`,
                    },
                    {
                        label: `ciphertext, ${real.ciphertextBytes} bytes`,
                        value: `${real.ciphertextHex}…`,
                    },
                    { label: 'Bob’s key, 32 bytes', value: `${real.bobKeyHex.slice(0, 32)}…` },
                    { label: 'Alice’s key, 32 bytes', value: `${real.aliceKeyHex.slice(0, 32)}…` },
                    { label: 'keys equal', value: real.keysMatch ? 'yes' : 'no' },
                    {
                        label: 'Alice’s key after one flipped bit',
                        value: `${real.tamperedKeyHex.slice(0, 32)}…`,
                    },
                ],
            },
        },
        {
            id: 'parameter-sets',
            act: 'standard',
            title: 'Three parameter sets',
            provenance: 'modern',
            sourceRefs: [{ key: 'FIPS203', detail: '§8, Tables 1 to 3' }],
            explanation:
                'Only k, the noise widths and the rounding change between sets. ' +
                'Byte lengths follow from the encodings: 12 bits per coefficient of t and s, then du and dv bits per ciphertext coefficient. ' +
                'ML-KEM-768 is the common default. X25519 sends 32 bytes each way, so ML-KEM-768 adds about 1.1 kB per direction.',
            kind: 'table',
            data: {
                caption: 'Byte lengths computed from k, du and dv. Failure rates quoted from Table 1.',
                columns: ['set', 'k', 'η₁, η₂', 'du, dv', 'category', 'public key', 'private key', 'ciphertext', 'failure rate'],
                rows: table.map((row) => [
                    row.name,
                    row.k,
                    `${row.eta1}, ${row.eta2}`,
                    `${row.du}, ${row.dv}`,
                    row.category,
                    row.encapsulationKey,
                    row.decapsulationKey,
                    row.ciphertext,
                    DECAPS_FAILURE[row.name],
                ]),
            },
        },
        {
            id: 'safe-use',
            act: 'standard',
            title: 'Using ML-KEM in an application',
            provenance: 'modern',
            sourceRefs: [
                { key: 'FIPS203', detail: '§7.2, §7.3' },
                { key: 'SP800227' },
                { key: 'KYBERSLASH' },
                { key: 'RFC10024' },
            ],
            explanation:
                'A KEM gives two parties a key and nothing else. It does not say who the other party is. ' +
                'Four rules cover most of the mistakes found in deployed code.',
            kind: 'table',
            data: {
                columns: ['rule', 'reason'],
                rows: [
                    [
                        'Check every input',
                        'Encapsulation must reject a public key with a coefficient of q or more. Decapsulation must check lengths (FIPS 203 §7.2, §7.3).',
                    ],
                    [
                        'Never branch or divide on secret data',
                        'KyberSlash recovered keys from division timing in several libraries, including the reference code.',
                    ],
                    [
                        'One ephemeral key pair per exchange',
                        'SP 800-227 requires an ephemeral key pair to serve one execution and then be destroyed.',
                    ],
                    [
                        'Deploy it as a hybrid',
                        'RFC 10024 pairs ML-KEM-768 with X25519, so a flaw in either one alone does not expose the session.',
                    ],
                ],
            },
        },
    ];

    return {
        steps,
        artifacts: {
            params,
            A,
            s,
            e,
            t,
            messageBits,
            r: enc.r,
            e1: enc.e1,
            e2: enc.e2,
            u: enc.u,
            v: enc.v,
            wCentered: run.wCentered,
            decodedBits: dec.messageBits,
            maxNoise: run.maxNoise,
            wrongBits: run.wrongBits,
            accepted: dec.accepted,
            keysMatch: run.keysMatch,
            tamper,
            failureRate: rate,
            real,
        },
    };
}
