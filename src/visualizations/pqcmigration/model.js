// Pure model behind the post-quantum migration map: Mosca's inequality, a
// triage rule for a cryptographic inventory, and the byte counts that decide
// whether a post-quantum algorithm fits where a classical one sat.
// Every number the map shows is computed here from the selected inputs.

import { PARAMETER_SETS, sizes as mlKemSizes } from '../mlkem/fips203';

export const NOW = 2026;
export const CRQC_YEARS = [2029, 2030, 2031, 2032, 2033, 2035, 2040];
export const MIGRATION_YEARS = [1, 2, 3, 4, 5, 7, 10];

/* --- Mosca's inequality ---------------------------------------------------- */

// X = years the data must stay secret, Y = years the migration takes,
// Z = years until a quantum computer can break today's public keys.
// Data is exposed when X + Y > Z.
export function mosca({ secrecyYears, migrationYears, crqcYear }) {
    const z = crqcYear - NOW;
    const exposedYears = Math.max(0, secrecyYears + migrationYears - z);
    return {
        x: secrecyYears,
        y: migrationYears,
        z,
        exposedYears,
        atRisk: exposedYears > 0,
        migrationDone: NOW + migrationYears,
        // Latest year the migration could have started with nothing exposed.
        latestStart: crqcYear - secrecyYears - migrationYears,
        // Traffic recorded in year t must stay secret until t + X.
        recordings: Array.from({ length: migrationYears + 1 }, (_, i) => {
            const recorded = NOW + i;
            const secretUntil = recorded + secrecyYears;
            return { recorded, secretUntil, exposedYears: Math.max(0, secretUntil - crqcYear) };
        }),
    };
}

/* --- Inventory and triage -------------------------------------------------- */

// kind: 'kex' key agreement, 'pke' public-key encryption or key wrapping,
// 'sig' signature, 'sym' symmetric cipher or hash.
// years: for kex and pke, how long the protected data must stay secret.
//        for sig, how long a verifier keeps trusting the key.
export const PROFILES = [
    {
        id: 'saas',
        label: 'Web SaaS',
        note: 'Browser traffic, service-to-service calls, cloud KMS, short-lived tokens.',
        assets: [
            { id: 'edge-tls', name: 'Browser TLS key exchange', algorithm: 'X25519', kind: 'kex', years: 5, where: 'transit' },
            { id: 'mesh', name: 'Service mesh mTLS key exchange', algorithm: 'ECDHE P-256', kind: 'kex', years: 5, where: 'transit' },
            { id: 'ssh', name: 'SSH to production hosts', algorithm: 'curve25519-sha256', kind: 'kex', years: 3, where: 'transit' },
            { id: 'backup', name: 'Backups encrypted to a recipient key', algorithm: 'RSA-4096 OAEP', kind: 'pke', years: 7, where: 'rest' },
            { id: 'db', name: 'Database and disk encryption', algorithm: 'AES-256-GCM', kind: 'sym', years: 7, where: 'rest' },
            { id: 'cert', name: 'TLS server certificates', algorithm: 'ECDSA P-256', kind: 'sig', years: 0.25, where: 'signature' },
            { id: 'jwt', name: 'Session and API tokens', algorithm: 'ES256 (JWT)', kind: 'sig', years: 0.01, where: 'signature' },
            { id: 'release', name: 'Release and container signing', algorithm: 'RSA-3072', kind: 'sig', years: 3, where: 'signature' },
        ],
    },
    {
        id: 'bank',
        label: 'Bank and payments',
        note: 'Partner VPNs, HSM key transport, signed contracts, a private root CA.',
        assets: [
            { id: 'edge-tls', name: 'Customer TLS key exchange', algorithm: 'X25519', kind: 'kex', years: 10, where: 'transit' },
            { id: 'vpn', name: 'Partner IPsec VPN', algorithm: 'IKEv2 ECDH P-384', kind: 'kex', years: 10, where: 'transit' },
            { id: 'hsm', name: 'HSM key transport', algorithm: 'RSA-2048 OAEP', kind: 'pke', years: 15, where: 'rest' },
            { id: 'vault', name: 'Card and account data at rest', algorithm: 'AES-256-GCM', kind: 'sym', years: 10, where: 'rest' },
            { id: 'contracts', name: 'Signed contracts and statements', algorithm: 'RSA-2048 PSS', kind: 'sig', years: 10, where: 'signature' },
            { id: 'root', name: 'Private root CA', algorithm: 'RSA-4096', kind: 'sig', years: 20, where: 'signature' },
            { id: 'cert', name: 'TLS server certificates', algorithm: 'ECDSA P-256', kind: 'sig', years: 1, where: 'signature' },
        ],
    },
    {
        id: 'health',
        label: 'Health records',
        note: 'Records that stay sensitive for a lifetime, encrypted mail, medical devices.',
        assets: [
            { id: 'portal', name: 'Patient portal TLS key exchange', algorithm: 'X25519', kind: 'kex', years: 25, where: 'transit' },
            { id: 'exchange', name: 'Record exchange between hospitals', algorithm: 'ECDHE P-256', kind: 'kex', years: 25, where: 'transit' },
            { id: 'mail', name: 'Encrypted mail (S/MIME)', algorithm: 'RSA-2048', kind: 'pke', years: 25, where: 'rest' },
            { id: 'archive', name: 'Imaging archive', algorithm: 'AES-256-GCM', kind: 'sym', years: 25, where: 'rest' },
            { id: 'device', name: 'Medical device firmware signing', algorithm: 'ECDSA P-256', kind: 'sig', years: 15, where: 'signature' },
            { id: 'cert', name: 'TLS server certificates', algorithm: 'ECDSA P-256', kind: 'sig', years: 1, where: 'signature' },
        ],
    },
    {
        id: 'iot',
        label: 'Device fleet',
        note: 'Hardware in the field for 15 years with a verification key in ROM.',
        assets: [
            { id: 'boot', name: 'Secure boot root key in ROM', algorithm: 'RSA-3072', kind: 'sig', years: 15, where: 'signature' },
            { id: 'ota', name: 'Firmware update signing', algorithm: 'ECDSA P-256', kind: 'sig', years: 15, where: 'signature' },
            { id: 'identity', name: 'Device identity certificates', algorithm: 'ECDSA P-256', kind: 'sig', years: 10, where: 'signature' },
            { id: 'telemetry', name: 'Telemetry TLS key exchange', algorithm: 'ECDHE P-256', kind: 'kex', years: 2, where: 'transit' },
            { id: 'provision', name: 'Factory key provisioning', algorithm: 'RSA-2048 OAEP', kind: 'pke', years: 15, where: 'rest' },
            { id: 'storage', name: 'On-device storage', algorithm: 'AES-128-GCM', kind: 'sym', years: 15, where: 'rest' },
        ],
    },
];

export const getProfile = (id) => PROFILES.find((profile) => profile.id === id);

const REPLACEMENTS = {
    kex: (asset) =>
        /ssh|curve25519-sha256/i.test(asset.algorithm + asset.name)
            ? 'mlkem768x25519-sha256 (OpenSSH 10 default)'
            : /ike|ipsec/i.test(asset.algorithm + asset.name)
              ? 'ML-KEM as an additional IKEv2 key exchange (RFC 9370)'
              : 'X25519MLKEM768 hybrid group (RFC 10024)',
    pke: () => 'ML-KEM-768 or a hybrid KEM inside HPKE, then AES-256',
    sig: (asset) =>
        asset.years >= 10
            ? 'ML-DSA-87, or LMS/XMSS in an HSM (SP 800-208)'
            : asset.years >= 1
              ? 'ML-DSA-65, alone or composite with ECDSA (RFC 10073)'
              : 'ML-DSA-44 once the platform supports it; mind the 2,420-byte signature',
    sym: () => 'None needed',
};

// Priority 1: exposed even if the migration finished today.
// Priority 2: exposed because the migration takes time. Start now.
// Priority 3: quantum-vulnerable, but the deadline is not at risk yet.
// Priority 4: not broken by Shor's algorithm.
export function triage(asset, { crqcYear, migrationYears }) {
    const replacement = REPLACEMENTS[asset.kind](asset);
    if (asset.kind === 'sym') {
        return {
            ...asset,
            priority: 4,
            threat: 'none',
            replacement,
            reason: 'Grover’s search does not make an exhaustive key search practical.',
        };
    }
    const migrationDone = NOW + migrationYears;
    if (asset.kind === 'kex' || asset.kind === 'pke') {
        // Harvest now, decrypt later: recorded ciphertext waits for the attacker.
        const secretUntilIfRecordedNow = NOW + asset.years;
        const secretUntilAtCutover = migrationDone + asset.years;
        const priority = secretUntilIfRecordedNow > crqcYear ? 1 : secretUntilAtCutover > crqcYear ? 2 : 3;
        return {
            ...asset,
            priority,
            threat: 'harvest',
            replacement,
            exposedYears: Math.max(0, secretUntilAtCutover - crqcYear),
            reason:
                priority === 1
                    ? `Data recorded today must stay secret until ${Math.ceil(secretUntilIfRecordedNow)}, after ${crqcYear}.`
                    : priority === 2
                      ? `Data recorded just before the ${migrationDone} cutover must stay secret until ${Math.ceil(secretUntilAtCutover)}.`
                      : `Data recorded until ${migrationDone} expires by ${Math.ceil(secretUntilAtCutover)}, before ${crqcYear}.`,
        };
    }
    // Signatures: forgery needs the quantum computer to exist while a
    // verifier still trusts the key.
    const trustedUntilIfIssuedNow = NOW + asset.years;
    const priority = trustedUntilIfIssuedNow > crqcYear ? 1 : migrationDone > crqcYear ? 2 : 3;
    return {
        ...asset,
        priority,
        threat: 'forgery',
        replacement,
        exposedYears: Math.max(0, trustedUntilIfIssuedNow - crqcYear),
        reason:
            priority === 1
                ? `A key issued today is trusted until ${Math.ceil(trustedUntilIfIssuedNow)}, after ${crqcYear}.`
                : priority === 2
                  ? `The migration ends in ${migrationDone}, after ${crqcYear}.`
                  : `Keys rotate out before ${crqcYear} if the migration ends by ${migrationDone}.`,
    };
}

export function triageProfile(profileId, inputs) {
    const profile = getProfile(profileId);
    if (!profile) throw new Error(`Unknown system profile "${profileId}".`);
    const rows = profile.assets
        .map((asset) => triage(asset, inputs))
        .sort((a, b) => a.priority - b.priority || (b.exposedYears ?? 0) - (a.exposedYears ?? 0));
    const count = (priority) => rows.filter((row) => row.priority === priority).length;
    return {
        profile,
        rows,
        counts: { 1: count(1), 2: count(2), 3: count(3), 4: count(4) },
        longestSecrecy: Math.max(
            ...profile.assets.filter((a) => a.kind === 'kex' || a.kind === 'pke').map((a) => a.years)
        ),
        longestTrust: Math.max(...profile.assets.filter((a) => a.kind === 'sig').map((a) => a.years)),
    };
}

/* --- Byte counts ----------------------------------------------------------- */

const kem768 = mlKemSizes(PARAMETER_SETS['ML-KEM-768']);
const kem1024 = mlKemSizes(PARAMETER_SETS['ML-KEM-1024']);

// What each side puts on the wire to agree on a key.
export const KEY_AGREEMENT = [
    { name: 'X25519', quantumSafe: false, client: 32, server: 32 },
    { name: 'ECDH P-256', quantumSafe: false, client: 65, server: 65 },
    { name: 'ML-KEM-768', quantumSafe: true, client: kem768.encapsulationKey, server: kem768.ciphertext },
    {
        name: 'X25519MLKEM768',
        quantumSafe: true,
        client: kem768.encapsulationKey + 32,
        server: kem768.ciphertext + 32,
    },
    { name: 'ML-KEM-1024', quantumSafe: true, client: kem1024.encapsulationKey, server: kem1024.ciphertext },
];

// Signature and public key bytes. The tests check the post-quantum rows
// against OpenSSL 3.5; FIPS 204 Table 2 and FIPS 205 Table 2 give the same.
export const SIGNATURES = [
    { name: 'Ed25519', quantumSafe: false, signature: 64, publicKey: 32 },
    { name: 'ECDSA P-256', quantumSafe: false, signature: 64, publicKey: 65 },
    { name: 'RSA-2048', quantumSafe: false, signature: 256, publicKey: 256 },
    { name: 'ML-DSA-44', quantumSafe: true, signature: 2420, publicKey: 1312 },
    { name: 'ML-DSA-65', quantumSafe: true, signature: 3309, publicKey: 1952 },
    { name: 'ML-DSA-87', quantumSafe: true, signature: 4627, publicKey: 2592 },
    { name: 'SLH-DSA-128s', quantumSafe: true, signature: 7856, publicKey: 32 },
    { name: 'SLH-DSA-128f', quantumSafe: true, signature: 17088, publicKey: 32 },
];

export const signatureOf = (name) => SIGNATURES.find((row) => row.name === name);

// A typical web handshake carries 6 signatures and 2 public keys: the
// handshake signature, two certificate signatures, two SCTs and one OCSP
// staple, plus the leaf and intermediate keys.
export const HANDSHAKE_SIGNATURES = 6;
export const HANDSHAKE_PUBLIC_KEYS = 2;
export const handshakeAuthBytes = (name) => {
    const row = signatureOf(name);
    return HANDSHAKE_SIGNATURES * row.signature + HANDSHAKE_PUBLIC_KEYS * row.publicKey;
};

// TCP initial congestion window in bytes for a given MSS (RFC 6928).
export const initialWindow = (mss = 1460) => Math.min(10 * mss, Math.max(2 * mss, 14600));

// Unpadded base64url length of n bytes, as JWS encodes a signature.
export const base64UrlLength = (bytes) => Math.ceil((bytes * 4) / 3);

// A compact JWT is header.payload.signature. Header and claims are taken as
// 36 and 180 bytes of JSON, a small access token.
export const JWT_HEADER_BYTES = 36;
export const JWT_CLAIMS_BYTES = 180;
export const COOKIE_LIMIT = 4096;
export function jwtLength(name) {
    const signature = base64UrlLength(signatureOf(name).signature);
    const total = base64UrlLength(JWT_HEADER_BYTES) + 1 + base64UrlLength(JWT_CLAIMS_BYTES) + 1 + signature;
    return { signature, total, fitsCookie: total <= COOKIE_LIMIT };
}

/* --- Published deadlines --------------------------------------------------- */

// Each milestone is stated in the cited document. `ref` is a sources.js key.
export const DEADLINES = [
    {
        body: 'NIST IR 8547',
        ref: 'IR8547',
        milestones: [
            { year: 2030, label: 'RSA, ECDH, ECDSA deprecated after 2030' },
            { year: 2035, label: 'disallowed after 2035' },
        ],
    },
    {
        body: 'US OMB M-26-15',
        ref: 'M2615',
        milestones: [
            { year: 2030, label: 'PQC key establishment on high-value systems' },
            { year: 2031, label: 'PQC signatures on high-value systems' },
            { year: 2035, label: 'full migration' },
        ],
    },
    {
        body: 'UK NCSC',
        ref: 'NCSCTIMELINE',
        milestones: [
            { year: 2028, label: 'discovery and plan complete' },
            { year: 2031, label: 'highest-priority systems migrated' },
            { year: 2035, label: 'all systems migrated' },
        ],
    },
    {
        body: 'Google Cloud',
        ref: 'GOOGLEROADMAP',
        milestones: [
            { year: 2027, label: 'store-now-decrypt-later domain' },
            { year: 2028, label: 'signatures and key management' },
            { year: 2029, label: 'full PQC readiness' },
        ],
    },
];

export const deadlineSpan = () => {
    const years = DEADLINES.flatMap((row) => row.milestones.map((m) => m.year));
    return { from: NOW, to: Math.max(...years, 2036) };
};
