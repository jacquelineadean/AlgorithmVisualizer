// Builds the post-quantum migration map: where public-key cryptography sits
// in a system, what a quantum computer breaks first, and what replaces it.
// Every metric is computed in model.js from the selected profile, the
// assumed arrival year of a quantum computer, and the migration length.

import {
    COOKIE_LIMIT,
    CRQC_YEARS,
    DEADLINES,
    HANDSHAKE_PUBLIC_KEYS,
    HANDSHAKE_SIGNATURES,
    KEY_AGREEMENT,
    MIGRATION_YEARS,
    NOW,
    SIGNATURES,
    handshakeAuthBytes,
    initialWindow,
    jwtLength,
    mosca,
    triageProfile,
} from './model';

const n = (value) => value.toLocaleString('en-US');
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

export function buildMigrationMap({ profile, crqcYear, migrationYears }) {
    if (!CRQC_YEARS.includes(crqcYear)) {
        throw new Error(`Quantum computer year must be one of ${CRQC_YEARS.join(', ')}.`);
    }
    if (!MIGRATION_YEARS.includes(migrationYears)) {
        throw new Error(`Migration length must be one of ${MIGRATION_YEARS.join(', ')} years.`);
    }
    const inputs = { crqcYear, migrationYears };
    const inventory = triageProfile(profile, inputs);
    const { counts, rows } = inventory;
    const m = mosca({ secrecyYears: inventory.longestSecrecy, ...inputs });
    const done = NOW + migrationYears;
    const hybrid = KEY_AGREEMENT.find((row) => row.name === 'X25519MLKEM768');
    const classical = KEY_AGREEMENT.find((row) => row.name === 'X25519');
    const window = initialWindow();
    const authClassical = handshakeAuthBytes('ECDSA P-256');
    const auth44 = handshakeAuthBytes('ML-DSA-44');
    const jwtClassical = jwtLength('ECDSA P-256');
    const jwt44 = jwtLength('ML-DSA-44');
    const jwt65 = jwtLength('ML-DSA-65');
    const harvestRows = rows.filter((row) => row.threat === 'harvest');
    const forgeryRows = rows.filter((row) => row.threat === 'forgery');
    const first = rows[0];

    const root = {
        id: 'migration',
        title: `Post-quantum migration: ${inventory.profile.label}`,
        summary: 'What breaks, what to change first, and what the replacement costs in bytes.',
        detail:
            `${inventory.profile.note} This profile lists ${plural(rows.length, 'use')} of cryptography. ` +
            `Assume a quantum computer that breaks RSA and elliptic curves arrives in ${crqcYear}, and the migration takes ${plural(migrationYears, 'year')}. ` +
            `Exposed already: ${counts[1]}. Exposed during the migration: ${counts[2]}. ` +
            `On schedule: ${counts[3]}. No change needed: ${counts[4]}. ` +
            `The first item to move is "${first.name}".`,
        provenance: 'modern',
        sourceRefs: [{ key: 'IR8547', detail: '§2' }, { key: 'GOOGLEROADMAP' }],
        layout: 'flow',
        metrics: [
            { label: 'years until the assumed break', value: crqcYear - NOW },
            { label: 'exposed today', value: counts[1] },
            { label: 'exposed during migration', value: counts[2] },
            { label: 'on schedule', value: counts[3] },
            { label: 'no change needed', value: counts[4] },
        ],
        children: [
            {
                id: 'threat',
                title: 'Threat',
                summary: 'A quantum computer breaks key exchange and signatures, and leaves symmetric ciphers standing.',
                provenance: 'paper',
                sourceRefs: [{ key: 'SHOR97' }, { key: 'IR8547', detail: '§2' }],
                detail:
                    'Two quantum algorithms matter. Shor’s solves the two problems behind RSA, Diffie-Hellman and elliptic curves. ' +
                    'Grover’s speeds up brute-force search by a square root. ' +
                    'The first one decides the migration, and it creates two different attacks with two different deadlines.',
                layout: 'flow',
                children: [
                    {
                        id: 'shor',
                        title: 'Shor',
                        summary: 'Factoring and discrete logarithms fall in polynomial time.',
                        provenance: 'paper',
                        sourceRefs: [
                            { key: 'SHOR97' },
                            { key: 'GIDNEY25' },
                            { key: 'WEBSTER26' },
                            { key: 'BABBUSH26' },
                        ],
                        detail:
                            'RSA, finite-field Diffie-Hellman, ECDH, ECDSA and EdDSA all rest on problems Shor’s algorithm solves. ' +
                            'Larger keys do not help. The open question is the size of the machine. ' +
                            'Gidney’s 2019 estimate for RSA-2048 was 20 million noisy qubits. His 2025 paper cut that to under 1 million, running for under a week. ' +
                            'A 2026 design using quantum LDPC codes puts it under 100,000 physical qubits. ' +
                            'A 2026 Google paper puts 256-bit elliptic curves under 500,000 superconducting qubits and a runtime of minutes.',
                        metrics: [
                            { label: 'RSA-2048, 2019 estimate', value: '20,000,000 qubits' },
                            { label: 'RSA-2048, 2025 estimate', value: '< 1,000,000 qubits' },
                            { label: 'RSA-2048, 2026 estimate', value: '< 100,000 qubits' },
                            { label: 'ECC-256, 2026 estimate', value: '< 500,000 qubits' },
                        ],
                        caveat: {
                            provenance: 'modern',
                            text: 'These are paper designs under stated error rates. No such machine exists in 2026. The falling estimates are the reason planners treat the arrival year as an input and test several values.',
                            sourceRefs: [{ key: 'GIDNEY25' }],
                        },
                    },
                    {
                        id: 'grover',
                        title: 'Grover',
                        summary: 'Brute-force search gets a square-root speedup that does not parallelize well.',
                        provenance: 'paper',
                        sourceRefs: [{ key: 'GROVER96' }, { key: 'IR8547', detail: '§2, Table 1' }],
                        detail:
                            'Searching 2^128 keys takes about 2^64 quantum steps, each a full AES circuit, run one after another. ' +
                            'NIST keeps AES-128, AES-192 and AES-256 approved and maps them to security categories 1, 3 and 5. ' +
                            'AES, SHA-2, SHA-3 and HMAC stay. Symmetric keys that were distributed with RSA or ECDH are a different matter: the key exchange is the weak part.',
                        metrics: [
                            { label: 'AES-128', value: 'category 1, approved' },
                            { label: 'AES-256', value: 'category 5, approved' },
                            { label: 'symmetric uses in this profile', value: counts[4] },
                        ],
                    },
                    {
                        id: 'harvest',
                        title: 'Harvest',
                        summary: 'Traffic recorded today can be decrypted once the machine exists.',
                        provenance: 'modern',
                        sourceRefs: [
                            { key: 'MOSCA18' },
                            { key: 'IR8547', detail: '§2' },
                            { key: 'GOOGLEPREPARE' },
                        ],
                        detail:
                            'An attacker stores ciphertext now and waits. No alarm fires, because nothing is broken yet. ' +
                            `Mosca’s test: with X years of required secrecy, Y years to migrate and Z years until the break, data is exposed when X + Y > Z. ` +
                            `The longest secrecy in this profile is ${plural(inventory.longestSecrecy, 'year')}, so X + Y = ${m.x + m.y} against Z = ${m.z}. ` +
                            (m.atRisk
                                ? `That leaves ${plural(m.exposedYears, 'year')} of exposure. A migration with no exposure had to start by ${m.latestStart}.`
                                : 'Nothing is exposed under these assumptions.') +
                            ' Move the sliders to test other assumptions.',
                        metrics: [
                            { label: 'X, secrecy needed', value: `${m.x} years` },
                            { label: 'Y, migration', value: `${m.y} years` },
                            { label: 'Z, until the break', value: `${m.z} years` },
                            { label: 'exposure', value: `${m.exposedYears} years` },
                        ],
                        stage: {
                            kind: 'mosca',
                            data: { secrecyYears: inventory.longestSecrecy, migrationYears, crqcYear },
                        },
                    },
                    {
                        id: 'forgery',
                        title: 'Forgery',
                        summary: 'A forged signature needs the machine to exist while someone still trusts the key.',
                        provenance: 'modern',
                        sourceRefs: [{ key: 'IR8547', detail: '§2' }, { key: 'GOOGLEROADMAP' }],
                        detail:
                            'A signature made today cannot be forged in the past. Authentication therefore has until the machine arrives, with one exception. ' +
                            'A key that verifiers will still trust after that year is already at risk: a root certificate, a firmware key in ROM, a signed contract. ' +
                            `In this profile the longest-trusted signing key lasts ${plural(inventory.longestTrust, 'year')}, ` +
                            `so a key issued in ${NOW} is trusted until ${Math.ceil(NOW + inventory.longestTrust)}. ` +
                            `Signing uses in this profile that outlive ${crqcYear}: ${forgeryRows.filter((row) => row.priority === 1).length}.`,
                        metrics: [
                            { label: 'signing uses', value: forgeryRows.length },
                            { label: 'trusted past the break', value: forgeryRows.filter((row) => row.priority === 1).length },
                            { label: 'longest trust', value: `${inventory.longestTrust} years` },
                        ],
                    },
                ],
            },
            {
                id: 'inventory',
                title: 'Inventory',
                summary: 'List every use of public-key cryptography before changing any of it.',
                provenance: 'modern',
                sourceRefs: [{ key: 'GOOGLEPREPARE' }, { key: 'NCSCTIMELINE' }],
                detail:
                    'Every roadmap starts with discovery. The UK NCSC sets 2028 as the date to finish it and hold an initial plan. ' +
                    'Google’s guidance lists the same first step: a bill of materials of algorithms, keys and certificates, ranked by risk.',
                layout: 'flow',
                children: [
                    {
                        id: 'cbom',
                        title: 'CBOM',
                        summary: 'A cryptographic bill of materials records algorithm, key size, protocol and owner for each use.',
                        provenance: 'modern',
                        sourceRefs: [{ key: 'CBOM' }, { key: 'GOOGLEPREPARE' }],
                        detail:
                            'CycloneDX 1.6 defines a machine-readable format for this list. ' +
                            'Each row needs four facts: what algorithm, protecting what, for how long, and who can change it. ' +
                            `The table shows this profile’s ${rows.length} rows with the triage result for a ${crqcYear} break and a ${migrationYears}-year migration.`,
                        metrics: [
                            { label: 'key exchange or encryption', value: harvestRows.length },
                            { label: 'signatures', value: forgeryRows.length },
                            { label: 'symmetric', value: counts[4] },
                        ],
                        stage: { kind: 'inventory', data: { rows } },
                    },
                    {
                        id: 'discover',
                        title: 'Discover',
                        summary: 'Read the algorithms off running systems instead of trusting diagrams.',
                        provenance: 'modern',
                        sourceRefs: [{ key: 'GOOGLEPREPARE' }, { key: 'OPENSSHPQ' }, { key: 'RFC10024' }],
                        detail:
                            'Configuration drifts from documentation. These commands report what a live endpoint or toolchain supports. ' +
                            'Cloud providers add inventory tools on top: Google names Cloud Asset Inventory and a Cloud KMS dashboard for asymmetric keys.',
                        stage: {
                            kind: 'commands',
                            data: {
                                items: [
                                    {
                                        command: 'openssl s_client -connect example.com:443 -groups X25519MLKEM768',
                                        note: 'Succeeds only if the server accepts the hybrid group. Needs OpenSSL 3.5 or later.',
                                    },
                                    {
                                        command: 'openssl list -kem-algorithms',
                                        note: 'Lists the KEMs this OpenSSL build provides, including ML-KEM.',
                                    },
                                    {
                                        command: 'ssh -Q kex',
                                        note: 'Lists the key exchanges this SSH client supports. Look for mlkem768x25519-sha256.',
                                    },
                                    {
                                        command: 'ssh -v host 2>&1 | grep "kex: algorithm"',
                                        note: 'Shows the key exchange one connection actually used.',
                                    },
                                    {
                                        command: 'openssl x509 -in cert.pem -noout -text | grep "Signature Algorithm"',
                                        note: 'Shows which signature algorithm a certificate depends on.',
                                    },
                                ],
                            },
                        },
                    },
                    {
                        id: 'prioritize',
                        title: 'Prioritize',
                        summary: 'Confidentiality with a long shelf life moves first, long-lived signing keys second.',
                        provenance: 'modern',
                        sourceRefs: [{ key: 'IR8547', detail: '§2' }, { key: 'M2615' }, { key: 'GOOGLEROADMAP' }],
                        detail:
                            'The rule in this map: priority 1 is exposed even if the migration ended today, priority 2 becomes exposed while the migration runs, priority 3 is vulnerable with time to spare. ' +
                            `For this profile that gives ${counts[1]}, ${counts[2]} and ${counts[3]}. ` +
                            'US federal policy follows the same order: post-quantum key establishment on high-value systems by the end of 2030, signatures by the end of 2031.',
                        metrics: [
                            { label: 'priority 1', value: counts[1] },
                            { label: 'priority 2', value: counts[2] },
                            { label: 'priority 3', value: counts[3] },
                            { label: 'first to move', value: first.name },
                        ],
                    },
                ],
            },
            {
                id: 'transit',
                title: 'Transit',
                summary: 'Key exchange on every network path is the harvest surface, and the fix is a configuration change.',
                provenance: 'modern',
                sourceRefs: [{ key: 'RFC9954' }, { key: 'GOOGLEROADMAP' }],
                detail:
                    'Protocols already negotiate their key exchange, so a new group deploys by upgrading libraries on both ends. ' +
                    'Each protocol below has a published hybrid: a classical exchange and ML-KEM run together and both secrets feed the key schedule. ' +
                    'In a cloud the split is explicit: the provider upgrades its front ends, and the customer upgrades clients so they offer the new group.',
                layout: 'flow',
                children: [
                    {
                        id: 'tls',
                        title: 'TLS',
                        summary: 'X25519MLKEM768 is the default hybrid group for TLS 1.3.',
                        provenance: 'modern',
                        sourceRefs: [{ key: 'RFC10024' }, { key: 'RFC9954' }, { key: 'FIPS203', detail: 'Table 3' }],
                        detail:
                            `The client sends ${n(hybrid.client)} bytes where X25519 sent ${classical.client}, and the server answers with ${n(hybrid.server)}. ` +
                            'The ClientHello no longer fits one packet, which exposed bugs in some middleboxes during rollout. ' +
                            'Chrome 131, Firefox 132, Safari 26, OpenSSL 3.5 and Go 1.24 offer the group by default. ' +
                            'TLS 1.3 is a precondition: the hybrid groups are not defined for TLS 1.2.',
                        metrics: [
                            { label: 'client key share', value: `${n(hybrid.client)} bytes` },
                            { label: 'server key share', value: `${n(hybrid.server)} bytes` },
                            { label: 'codepoint', value: '0x11EC' },
                        ],
                        stage: {
                            kind: 'bytes',
                            data: {
                                caption: 'Bytes the client sends to agree on a key',
                                rows: KEY_AGREEMENT.map((row) => ({
                                    label: row.name,
                                    value: row.client,
                                    safe: row.quantumSafe,
                                })),
                                limit: { value: 1460, label: 'one TCP segment (1,460 bytes)' },
                            },
                        },
                    },
                    {
                        id: 'ssh',
                        title: 'SSH',
                        summary: 'OpenSSH has used a post-quantum key exchange by default since 9.0 and ML-KEM since 10.0.',
                        provenance: 'modern',
                        sourceRefs: [{ key: 'OPENSSHPQ' }, { key: 'RFC10042' }],
                        detail:
                            'mlkem768x25519-sha256 became the default in OpenSSH 10.0 (April 2025). ' +
                            'OpenSSH 10.1 prints a warning when a connection falls back to a classical exchange. ' +
                            'Most fleets therefore migrate SSH by upgrading servers, then reading the warnings to find the stragglers.',
                    },
                    {
                        id: 'ipsec',
                        title: 'IPsec',
                        summary: 'IKEv2 adds ML-KEM as an extra key exchange after the classical one.',
                        provenance: 'modern',
                        sourceRefs: [{ key: 'RFC9370' }],
                        detail:
                            'RFC 9370 lets one IKEv2 handshake run up to seven additional key exchanges and mix every result into the keys. ' +
                            'A site-to-site VPN carries years of traffic through one tunnel, so it is a dense target for recording. ' +
                            'VPN appliances upgrade slowly; put them early in the plan.',
                    },
                    {
                        id: 'internal',
                        title: 'Internal',
                        summary: 'Service-to-service traffic needs the same change as the public edge.',
                        provenance: 'modern',
                        sourceRefs: [{ key: 'GOOGLEROADMAP' }, { key: 'GOOGLEPREPARE' }],
                        detail:
                            'Terminating post-quantum TLS at the load balancer leaves the hops behind it classical. ' +
                            'Google reports that its internal transport, ALTS, already protects confidentiality with post-quantum key exchange, and lists GKE service mesh for 2026 to 2027. ' +
                            'For your own mesh, the sidecar or library version decides which groups are offered.',
                    },
                ],
            },
            {
                id: 'rest',
                title: 'At rest',
                summary: 'Stored data is safe under AES. The public-key step that delivered the AES key is the exposure.',
                provenance: 'modern',
                sourceRefs: [{ key: 'IR8547', detail: '§2' }, { key: 'GOOGLEPREPARE' }],
                detail:
                    'Envelope encryption wraps a data key under a key-encryption key. When both are symmetric, nothing changes. ' +
                    'When the wrap is RSA or ECDH, anyone holding a copy of the wrapped key can open the data later.',
                layout: 'flow',
                children: [
                    {
                        id: 'symmetric',
                        title: 'Symmetric',
                        summary: 'AES-256-GCM under a symmetric KMS key needs no migration.',
                        provenance: 'modern',
                        sourceRefs: [{ key: 'GROVER96' }, { key: 'IR8547', detail: 'Table 1' }],
                        detail:
                            `Symmetric uses in this profile: ${counts[4]}. Each stays as it is. ` +
                            'Check how each symmetric key reached its current location, because that path is often asymmetric.',
                    },
                    {
                        id: 'wrap',
                        title: 'Key wrap',
                        summary: 'RSA-OAEP key import, encrypted mail and recipient-key backups are stored harvest targets.',
                        provenance: 'modern',
                        sourceRefs: [{ key: 'RFC9180' }, { key: 'GOOGLEPREPARE' }, { key: 'FIPS203' }],
                        detail:
                            'The replacement is a KEM plus a symmetric cipher. HPKE (RFC 9180) is the standard construction, and post-quantum KEMs for it are in IETF drafts. ' +
                            'Google Cloud KMS already imports keys through a quantum-safe HPKE channel, because imported key material is long-lived. ' +
                            'Data wrapped under the old key stays exposed until it is re-wrapped and old copies are destroyed.',
                        metrics: [
                            { label: 'public-key encryption uses here', value: rows.filter((row) => row.kind === 'pke').length },
                            { label: 'ML-KEM-768 ciphertext', value: `${n(KEY_AGREEMENT[2].server)} bytes` },
                            { label: 'RSA-2048 ciphertext', value: '256 bytes' },
                        ],
                    },
                ],
            },
            {
                id: 'signatures',
                title: 'Signing',
                summary: 'Post-quantum signatures are 30 to 120 times larger, so each use needs a size check.',
                provenance: 'modern',
                sourceRefs: [{ key: 'FIPS204', detail: 'Table 2' }, { key: 'FIPS205', detail: 'Table 2' }],
                detail:
                    `An ECDSA P-256 signature is 64 bytes. ML-DSA-44 is ${n(2420)}, and SLH-DSA-128s is ${n(7856)}. ` +
                    'Nothing here is urgent for confidentiality, yet the engineering takes longest: certificate chains, tokens, firmware formats and hardware all assume small signatures.',
                layout: 'flow',
                children: [
                    {
                        id: 'pki',
                        title: 'Web PKI',
                        summary: `A typical handshake carries ${HANDSHAKE_SIGNATURES} signatures and ${HANDSHAKE_PUBLIC_KEYS} public keys.`,
                        provenance: 'modern',
                        sourceRefs: [{ key: 'CFPQ2024' }, { key: 'RFC6928' }, { key: 'CHROMEMTC' }, { key: 'RFC10073' }],
                        detail:
                            `With ECDSA P-256 those add ${n(authClassical)} bytes. With ML-DSA-44 they add ${n(auth44)}, more than the ${n(window)}-byte initial TCP window, so the handshake waits one more round trip. ` +
                            'Chrome has said it has no immediate plan to accept post-quantum X.509 certificates in its root store. ' +
                            'It is building Merkle Tree Certificates, where a CA signs one tree head for many certificates and the server sends a short inclusion proof. ' +
                            'Private PKI has more freedom: ML-DSA certificates and composite ML-DSA with ECDSA are standardized.',
                        metrics: [
                            { label: 'ECDSA P-256', value: `${n(authClassical)} bytes` },
                            { label: 'ML-DSA-44', value: `${n(auth44)} bytes` },
                            { label: 'initial TCP window', value: `${n(window)} bytes` },
                        ],
                        stage: {
                            kind: 'bytes',
                            data: {
                                caption: `Authentication bytes in one handshake (${HANDSHAKE_SIGNATURES} signatures + ${HANDSHAKE_PUBLIC_KEYS} keys)`,
                                rows: SIGNATURES.map((row) => ({
                                    label: row.name,
                                    value: handshakeAuthBytes(row.name),
                                    safe: row.quantumSafe,
                                })),
                                limit: { value: window, label: `initial TCP window (${n(window)} bytes)` },
                            },
                        },
                    },
                    {
                        id: 'firmware',
                        title: 'Firmware',
                        summary: 'A verification key in ROM cannot be patched, so it must be post-quantum when the device ships.',
                        provenance: 'modern',
                        sourceRefs: [{ key: 'SP800208' }, { key: 'FIPS205' }, { key: 'GOOGLEROADMAP' }],
                        detail:
                            'Hash-based signatures fit here: their security rests only on a hash function, and a boot ROM verifies rarely. ' +
                            'LMS and XMSS are approved for firmware signing with the private key held in an HSM that tracks state. SLH-DSA removes the state at the cost of larger signatures. ' +
                            'Google lists Caliptra 2.1 and OpenTitan as hardware roots with quantum-safe boot.',
                        metrics: [
                            { label: 'signing uses trusted 10+ years', value: forgeryRows.filter((row) => row.years >= 10).length },
                            { label: 'SLH-DSA-128s signature', value: `${n(7856)} bytes` },
                            { label: 'ML-DSA-87 signature', value: `${n(4627)} bytes` },
                        ],
                    },
                    {
                        id: 'tokens',
                        title: 'Tokens',
                        summary: 'A JWT signed with ML-DSA grows past limits that headers and cookies impose.',
                        provenance: 'modern',
                        sourceRefs: [{ key: 'RFC7515' }, { key: 'RFC6265', detail: '§6.1' }, { key: 'FIPS204', detail: 'Table 2' }],
                        detail:
                            `A small access token signed with ES256 is ${n(jwtClassical.total)} characters. ` +
                            `Signed with ML-DSA-44 it is ${n(jwt44.total)}, and with ML-DSA-65 it is ${n(jwt65.total)}. ` +
                            `Browsers must support cookies of at least ${n(COOKIE_LIMIT)} bytes and many stop there, so ML-DSA-65 ${jwt65.fitsCookie ? 'fits' : 'does not fit'} in one cookie. ` +
                            'Tokens live for minutes, so they are last in priority. Use the time to move session state server-side or to shorter opaque tokens.',
                        metrics: [
                            { label: 'ES256 token', value: `${n(jwtClassical.total)} chars` },
                            { label: 'ML-DSA-44 token', value: `${n(jwt44.total)} chars` },
                            { label: 'ML-DSA-65 token', value: `${n(jwt65.total)} chars` },
                        ],
                        stage: {
                            kind: 'bytes',
                            data: {
                                caption: 'Characters in one compact JWT (36-byte header, 180-byte claims)',
                                rows: SIGNATURES.filter((row) => row.name !== 'SLH-DSA-128f').map((row) => ({
                                    label: row.name,
                                    value: jwtLength(row.name).total,
                                    safe: row.quantumSafe,
                                })),
                                limit: { value: COOKIE_LIMIT, label: `one cookie (${n(COOKIE_LIMIT)} bytes)` },
                            },
                        },
                    },
                ],
            },
            {
                id: 'agility',
                title: 'Agility',
                summary: 'Build so the next algorithm change is a key rotation.',
                provenance: 'modern',
                sourceRefs: [{ key: 'CSWP39' }, { key: 'GOOGLEQKD' }],
                detail:
                    'NIST defines cryptographic agility as the capability to replace algorithms across protocols, software, hardware and infrastructure while operations continue. ' +
                    'This migration will not be the last. Some candidates broke late: SIKE fell to a laptop in 2022, after years of review.',
                layout: 'flow',
                children: [
                    {
                        id: 'abstraction',
                        title: 'Abstraction',
                        summary: 'Application code names a key and a purpose. A library and a key service choose the algorithm.',
                        provenance: 'modern',
                        sourceRefs: [{ key: 'GOOGLEQKD' }, { key: 'GOOGLEPREPARE' }, { key: 'CSWP39' }],
                        detail:
                            'Google’s rule: a system that can rotate its keys can also change its algorithm. ' +
                            'Its Tink library stores keys in versioned keysets, so adding an ML-DSA key and retiring an ECDSA key is the same operation as a rotation. ' +
                            'Code that hardcodes "RSA-2048" in fifty call sites has fifty migrations to run.',
                    },
                    {
                        id: 'formats',
                        title: 'Formats',
                        summary: 'Every stored or transmitted object carries an algorithm identifier and has room for larger keys.',
                        provenance: 'modern',
                        sourceRefs: [{ key: 'CSWP39' }, { key: 'FIPS204', detail: 'Table 2' }],
                        detail:
                            'Fixed-width database columns, 256-byte signature fields and length-prefixed headers with one byte of length all fail on first contact. ' +
                            `An ML-DSA-65 public key is ${n(1952)} bytes and its signature is ${n(3309)}. ` +
                            'Audit schemas and wire formats for size limits before choosing algorithms.',
                    },
                    {
                        id: 'hybrid',
                        title: 'Hybrid',
                        summary: 'Run a classical and a post-quantum algorithm together until the new one has years of field use.',
                        provenance: 'modern',
                        sourceRefs: [{ key: 'RFC9954' }, { key: 'RFC10073' }, { key: 'SIKE22' }, { key: 'KYBERSLASH' }],
                        detail:
                            'A hybrid key exchange stays secure while either part holds. The cost over pure ML-KEM is 32 bytes and one X25519 operation. ' +
                            'The risk it covers is real: KyberSlash found timing leaks in several ML-KEM libraries in 2024. ' +
                            'Signatures have the same option in composite ML-DSA certificates.',
                        caveat: {
                            provenance: 'modern',
                            text: 'In November 2026 Anthropic published a quantum algorithm for the lattice problem under ML-KEM and ML-DSA. NIST and the UK NCSC reviewed it and kept both standards recommended: the attack’s cost is far beyond any realistic machine.',
                            sourceRefs: [{ key: 'NIST2026' }, { key: 'NCSC2026' }],
                        },
                    },
                    {
                        id: 'qkd',
                        title: 'QKD',
                        summary: 'Quantum key distribution does not replace this migration.',
                        provenance: 'modern',
                        sourceRefs: [{ key: 'GOOGLEQKD' }],
                        detail:
                            'Google’s assessment lists six limits. QKD needs an already authenticated channel. It needs dedicated hardware on both ends of every link. ' +
                            'Commercial range is about 100 km without trusted repeaters. Key rates are kilobits per second. ' +
                            'It covers key agreement only, so signatures still need post-quantum algorithms. Deployed devices have been broken through their hardware. ' +
                            'Google deploys post-quantum cryptography and is not rolling out QKD; it cites the NSA, NCSC and BSI as holding the same position.',
                    },
                ],
            },
            {
                id: 'deadlines',
                title: 'Deadlines',
                summary: 'Published dates cluster at 2030 for key exchange and 2035 for everything.',
                provenance: 'modern',
                sourceRefs: [
                    { key: 'IR8547', detail: '§4' },
                    { key: 'M2615' },
                    { key: 'NCSCTIMELINE' },
                    { key: 'GOOGLEROADMAP' },
                    { key: 'NIST2026' },
                ],
                detail:
                    `Your plan ends in ${done}. The chart places that year and the assumed break in ${crqcYear} against four published timelines. ` +
                    'On 3 December 2026 NIST said it will release a revised, more aggressive deprecation timeline, so treat the 2030 and 2035 dates as upper bounds.',
                metrics: [
                    { label: 'your migration ends', value: done },
                    { label: 'assumed break', value: crqcYear },
                    { label: 'margin', value: `${crqcYear - done} years` },
                ],
                stage: { kind: 'deadlines', data: { rows: DEADLINES, migrationDone: done, crqcYear } },
            },
        ],
    };

    return { root };
}
