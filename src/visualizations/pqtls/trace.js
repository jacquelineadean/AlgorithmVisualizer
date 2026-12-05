// Builds the post-quantum TLS trace: one TLS 1.3 handshake, measured in
// bytes, packets and round trips for the chosen group, signature algorithm
// and transport. The UI renders the trace and computes nothing.

import {
    CLIENT_HELLO_BASE_BYTES,
    HANDSHAKE_PUBLIC_KEYS,
    HANDSHAKE_SIGNATURES,
    OTHER_FLIGHT_BYTES,
    QUIC_INITIAL_DATAGRAM_BYTES,
    QUIC_INITIAL_OVERHEAD_BYTES,
    SIGNATURES,
    TCP_MSS,
    analyze,
    authentication,
    hex,
} from './model';

export const ACTS = [
    { id: 'hello', name: 'Act I: Hello', actor: 'Client and server' },
    { id: 'secret', name: 'Act II: One secret from two', actor: 'Both sides' },
    { id: 'auth', name: 'Act III: Authentication', actor: 'Server' },
    { id: 'adversaries', name: 'Act IV: Two adversaries', actor: 'Eve' },
    { id: 'try', name: 'Act V: Try it', actor: 'You' },
];

// Software that sends X25519MLKEM768 by default, with the first version.
export const DEFAULT_SENDERS = [
    { name: 'Chrome', version: '131' },
    { name: 'Firefox', version: '132' },
    { name: 'Safari', version: '26' },
    { name: 'OpenSSL', version: '3.5.0' },
    { name: 'Go', version: '1.24' },
];

const n = (value) => value.toLocaleString('en-US');
const bytes = (value) => `${n(value)} ${value === 1 ? 'byte' : 'bytes'}`;
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

// "the ML-KEM-768 ciphertext (1,088 bytes) followed by the X25519 share (32 bytes)"
const followedBy = (parts) =>
    parts.map((part) => `the ${part.name} (${bytes(part.bytes)})`).join(' followed by ');

// inputs: { group, signature, transport } as ids from model.js.
export function buildPqtlsTrace(inputs) {
    const result = analyze(inputs);
    const { group, signature, transport, keyShare, secret, auth, clientHello, flight, budget } =
        result;
    const { recordNow, impersonation } = result;

    const hybrid = group.kind === 'hybrid';
    const classical = group.kind === 'classical';
    const kem = secret.parts.find((part) => part.family === 'kem');
    const ecdh = secret.parts.find((part) => part.family === 'ecdh');
    const kemClient = keyShare.clientParts[secret.parts.indexOf(kem)];
    const kemServer = keyShare.serverParts[secret.parts.indexOf(kem)];
    const ecdhServer = keyShare.serverParts[secret.parts.indexOf(ecdh)];
    const quic = transport.id === 'quic';
    const code = hex(group.codepoint);
    const packets = plural(clientHello.packets, transport.packetName);
    const bothShares = keyShare.client + keyShare.server;
    const secretLayout = secret.parts.map((part) => `${part.name} secret`).join(' ‖ ');
    const ecdsaBytes = authentication('ecdsa-p256').bytes;
    // "X25519" names the function itself. The NIST curves need "ECDH over".
    const dh = ecdh && (ecdh.id === 'x25519' ? ecdh.name : `ECDH over ${ecdh.name}`);

    // The spec that defines the chosen group, as a citation.
    const groupRef = (detail) => {
        if (group.spec === 'RFC10024') return [{ key: 'RFC10024', detail }];
        if (group.spec === 'MLKEMTLS') return [{ key: 'MLKEMTLS' }];
        return [];
    };

    /* --- Act I: Hello ------------------------------------------------------ */

    const clientHelloStep = {
        id: 'client-hello',
        act: 'hello',
        title: 'ClientHello carries the key share',
        provenance: 'paper',
        sourceRefs: [{ key: 'RFC8446', detail: '§4.1.2, §4.2.8' }, ...groupRef('§4.1')],
        explanation:
            `The client sends a ${n(clientHello.bytes)}-byte ClientHello in ${packets}. ` +
            `It lists ${group.name} (${code}) in supported_groups and sends a ` +
            `${n(keyShare.client)}-byte key_share for it. ` +
            (keyShare.clientParts.length > 1
                ? `That key share is ${followedBy(keyShare.clientParts)}. `
                : `That key share holds a single ${keyShare.clientParts[0].name} of ` +
                  `${bytes(keyShare.clientParts[0].bytes)}. `) +
            `The model counts ${CLIENT_HELLO_BASE_BYTES} bytes for the rest of the message and ` +
            `fits ${n(clientHello.payloadBytes)} bytes in each ${transport.packetName}.`,
        caveat: {
            provenance: 'pedagogical',
            text: quic
                ? `The ${CLIENT_HELLO_BASE_BYTES}-byte baseline is a teaching constant for the ClientHello without its key share. The ` +
                  `${n(clientHello.payloadBytes)}-byte payload assumes ${QUIC_INITIAL_OVERHEAD_BYTES} ` +
                  `bytes of QUIC overhead in a ${n(QUIC_INITIAL_DATAGRAM_BYTES)}-byte datagram.`
                : `The ${CLIENT_HELLO_BASE_BYTES}-byte baseline is a teaching constant for the ClientHello without its key share. Real ` +
                  'ClientHello sizes shift by a few hundred bytes with the extensions a client sends. ' +
                  `The ${n(TCP_MSS)}-byte payload is the TCP maximum segment size on Ethernet.`,
            sourceRefs: quic
                ? [{ key: 'RFC9000', detail: '§14.1' }]
                : [{ key: 'RFC8446', detail: '§4.1.2' }],
        },
        kind: 'values',
        data: {
            values: [
                { label: 'group offered', value: `${group.name} (${code})` },
                ...keyShare.clientParts.map((part) => ({
                    label: part.name,
                    value: bytes(part.bytes),
                })),
                { label: 'key_share', value: bytes(keyShare.client) },
                { label: 'ClientHello', value: bytes(clientHello.bytes) },
                { label: `${transport.name} packets`, value: clientHello.packets },
            ],
        },
    };

    let serverSelectsStep;
    if (classical) {
        serverSelectsStep = {
            provenance: 'paper',
            sourceRefs: [
                { key: 'RFC8446', detail: '§4.2.8' },
                { key: 'RFC10024', detail: '§4.2' },
            ],
            explanation:
                `The server selects ${group.name} from the client's list. ` +
                `It generates a fresh ${ecdh.name} key pair and keeps the private scalar to itself. ` +
                `${ecdh.name} involves no encapsulation, so the FIPS 203 key check does not apply. ` +
                'A hybrid group adds that check and an ML-KEM ciphertext at this point.',
            values: [
                { label: 'selected group', value: `${group.name} (${code})` },
                { label: 'key check', value: 'none, no KEM in this group' },
                { label: 'fresh key pair', value: ecdh.name },
            ],
        };
    } else {
        const encapsulates =
            `The server then encapsulates to that key and gets a ${n(kemServer.bytes)}-byte ` +
            `ciphertext and a ${kem.bytes}-byte secret. `;
        serverSelectsStep = hybrid
            ? {
                  provenance: 'paper',
                  sourceRefs: [
                      { key: 'RFC10024', detail: '§4.2' },
                      { key: 'FIPS203', detail: '§7.2' },
                  ],
                  explanation:
                      `The server selects ${group.name} from the client's list. ` +
                      `It runs the FIPS 203 encapsulation key check on the client's ` +
                      `${n(kemClient.bytes)}-byte ${kem.name} key. ` +
                      'A failed check aborts the handshake with an illegal_parameter alert. ' +
                      encapsulates +
                      `It also generates a fresh ${ecdh.name} key pair for the classical part.`,
                  caveat: {
                      provenance: 'modern',
                      text:
                          'RFC 9954 forbids reusing the randomness behind a KEM ciphertext. ' +
                          'Every handshake draws new randomness for its encapsulation.',
                      sourceRefs: [{ key: 'RFC9954', detail: '§2' }],
                  },
                  values: [
                      { label: 'selected group', value: `${group.name} (${code})` },
                      { label: 'key check', value: `FIPS 203 §7.2 on ${bytes(kemClient.bytes)}` },
                      { label: 'on failure', value: 'illegal_parameter alert' },
                      { label: 'ciphertext', value: bytes(kemServer.bytes) },
                      { label: 'fresh key pair', value: ecdh.name },
                  ],
              }
            : {
                  provenance: 'paper',
                  sourceRefs: [{ key: 'MLKEMTLS' }, { key: 'FIPS203', detail: '§7.2' }],
                  explanation:
                      `The server selects ${group.name} from the client's list. ` +
                      'FIPS 203 requires the encapsulation key check on the client’s ' +
                      `${n(kemClient.bytes)}-byte key before use. ` +
                      encapsulates +
                      `${group.name} has no classical part, so the server generates no key pair of its own.`,
                  caveat: {
                      provenance: 'modern',
                      text:
                          'draft-ietf-tls-mlkem specifies MLKEM512 (0x0200), MLKEM768 (0x0201) and ' +
                          'MLKEM1024 (0x0202). The draft sits in the RFC Editor queue, and its groups ' +
                          'carry Recommended N in the registry.',
                      sourceRefs: [{ key: 'MLKEMTLS' }],
                  },
                  values: [
                      { label: 'selected group', value: `${group.name} (${code})` },
                      { label: 'key check', value: `FIPS 203 §7.2 on ${bytes(kemClient.bytes)}` },
                      { label: 'ciphertext', value: bytes(kemServer.bytes) },
                      { label: 'fresh key pair', value: 'none' },
                  ],
              };
    }

    const serverHelloStep = {
        id: 'server-hello',
        act: 'hello',
        title: 'ServerHello carries the reply',
        provenance: 'paper',
        sourceRefs: [{ key: 'RFC8446', detail: '§4.1.3' }, ...groupRef('§4.2')],
        explanation:
            (keyShare.serverParts.length > 1
                ? `The ServerHello returns a ${n(keyShare.server)}-byte key_share: ` +
                  `${followedBy(keyShare.serverParts)}. `
                : `The ServerHello returns a ${n(keyShare.server)}-byte key_share that holds a ` +
                  `single ${keyShare.serverParts[0].name}. `) +
            (classical
                ? `Client and server shares total ${bytes(bothShares)}, the smallest of the 5 groups on this page. `
                : `Client and server shares total ${bytes(bothShares)}, against 64 bytes for X25519 alone. `) +
            'Both key shares cross the network in clear text, and Eve records them. ' +
            'Every later handshake message travels encrypted under keys from this exchange.',
        kind: 'values',
        data: {
            values: [
                ...keyShare.serverParts.map((part) => ({
                    label: part.name,
                    value: bytes(part.bytes),
                })),
                { label: 'ServerHello key_share', value: bytes(keyShare.server) },
                { label: 'both key shares', value: bytes(bothShares) },
            ],
        },
    };

    /* --- Act II: One secret from two --------------------------------------- */

    const decapsulates = kem
        ? `The client decapsulates the ${n(kemServer.bytes)}-byte ciphertext with its ` +
          `${kem.name} private key and gets ${bytes(kem.bytes)}. `
        : '';
    const componentSecretsStep = {
        id: 'component-secrets',
        act: 'secret',
        title: 'Each side computes the component secrets',
        provenance: 'paper',
        sourceRefs: hybrid
            ? [{ key: 'RFC9954', detail: '§3.3' }, { key: 'RFC10024', detail: '§4.3' }, { key: 'FIPS203' }]
            : classical
              ? [{ key: 'RFC8446', detail: '§7.4' }]
              : [{ key: 'MLKEMTLS' }, { key: 'FIPS203' }],
        explanation: hybrid
            ? `Client and server each end up with ${secret.parts.length} component secrets. ` +
              decapsulates +
              `The server already holds those ${kem.bytes} bytes from its encapsulation. ` +
              `Both sides run ${dh} on their own private key and the peer's ` +
              `${ecdhServer.bytes}-byte share and get ${bytes(ecdh.bytes)}.`
            : classical
              ? 'Client and server each compute 1 secret for this group. ' +
                `Both sides run ${dh} on their own private key and the peer's ` +
                `${ecdhServer.bytes}-byte share. ` +
                `Both arrive at the same ${ecdh.bytes}-byte value without ever sending it.`
              : 'Client and server each hold 1 secret for this group. ' +
                decapsulates +
                `The server already holds the same ${kem.bytes} bytes from its encapsulation. ` +
                'Neither side sends that value over the network.',
        kind: 'values',
        data: {
            values: secret.parts.map((part) => ({
                label: `${part.name} secret`,
                value:
                    `${bytes(part.bytes)}, ` +
                    (part.family === 'kem' ? 'encapsulate and decapsulate' : 'Diffie-Hellman'),
            })),
        },
    };

    const concatenateStep = {
        id: 'concatenate',
        act: 'secret',
        title: hybrid ? 'Concatenate in the group’s order' : 'One secret, nothing to concatenate',
        provenance: 'paper',
        sourceRefs: hybrid
            ? [{ key: 'RFC10024', detail: '§4.3' }, { key: 'RFC9954', detail: '§3.3' }]
            : [
                  classical ? { key: 'RFC8446', detail: '§7.4' } : { key: 'MLKEMTLS' },
                  { key: 'RFC10024', detail: '§4.3' },
              ],
        explanation: hybrid
            ? `${group.name} sets shared_secret to the ${secret.parts[0].name} secret followed by ` +
              `the ${secret.parts[1].name} secret, ${secret.bytes} bytes in total. ` +
              (secret.parts[0].family === 'kem'
                  ? 'RFC 10024 puts the ML-KEM part first for this group and the ECDH part first for the two SecP groups. '
                  : 'RFC 10024 puts the ECDH part first for this group and the ML-KEM part first for X25519MLKEM768. ') +
              'Plain concatenation is safe because every component secret has a fixed length. ' +
              'The receiver needs no length prefix or separator to tell the parts apart.'
            : `${group.name} produces a single ${secret.bytes}-byte secret, so nothing is concatenated. ` +
              'That one value becomes shared_secret, the input to the key schedule. ' +
              `A hybrid group places a second component secret beside it, in an order RFC 10024 fixes per group.`,
        kind: 'formula',
        data: {
            lines: [
                `shared_secret = ${secretLayout}`,
                `              = ${secret.parts.map((part) => `${part.bytes} bytes`).join(' + ')}`,
            ],
            result: `shared_secret is ${bytes(secret.bytes)}`,
        },
    };

    const keyScheduleStep = {
        id: 'key-schedule',
        act: 'secret',
        title: 'Feed the secret to HKDF',
        provenance: 'paper',
        sourceRefs: [
            { key: 'RFC8446', detail: '§7.1' },
            { key: 'RFC5869', detail: '§2.2' },
            hybrid ? { key: 'RFC9954', detail: '§3.3' } : { key: 'RFC10024', detail: '§4.3' },
        ],
        explanation:
            `The ${secret.bytes}-byte shared_secret enters the TLS 1.3 key schedule in the ` +
            'position of the (EC)DHE secret. ' +
            'HKDF-Extract mixes it with a salt derived from the Early Secret and outputs the Handshake Secret. ' +
            'The handshake traffic keys and the application traffic keys all derive from that value. ' +
            (hybrid
                ? 'RFC 9954 changes no other part of the key schedule.'
                : `A hybrid group changes only the length of this input, from ${secret.bytes} bytes to 64 or 80.`),
        kind: 'formula',
        data: {
            caption: 'TLS 1.3 key schedule (RFC 8446 §7.1), with the chosen group’s input:',
            lines: [
                'salt             = Derive-Secret(Early Secret, "derived", "")',
                'Handshake Secret = HKDF-Extract(salt, shared_secret)',
                `shared_secret    = ${secretLayout}   (${bytes(secret.bytes)})`,
            ],
            result: 'Handshake Secret → handshake traffic keys, then Master Secret → application traffic keys',
        },
    };

    const oneUnbrokenStep = {
        id: 'one-unbroken',
        act: 'secret',
        title: hybrid ? 'Why one unbroken component is enough' : 'One component, one point of failure',
        provenance: 'paper',
        sourceRefs: hybrid
            ? [{ key: 'RFC9954', detail: '§1.4' }]
            : classical
              ? [{ key: 'RFC9954', detail: '§1.4' }, { key: 'SHOR97' }]
              : [{ key: 'RFC9954', detail: '§1.4' }, { key: 'MLKEMTLS' }],
        explanation: hybrid
            ? `An attacker needs both component secrets to compute the ${secret.bytes}-byte key schedule input. ` +
              'RFC 9954 states the goal: the session stays secure while at least one component is unbroken. ' +
              `${ecdh.name} covers the case where someone finds a flaw in ${kem.name}. ` +
              `${kem.name} covers the case where a quantum computer breaks ${ecdh.name}.`
            : classical
              ? `${ecdh.name} is the only component, so the session depends on it alone. ` +
                'RFC 9954 defines hybrids to stay secure while at least one component is unbroken. ' +
                `With a single component, breaking ${ecdh.name} exposes the whole ${secret.bytes}-byte key schedule input. ` +
                `Shor's algorithm breaks ${ecdh.name} once a large enough quantum computer exists.`
              : `${kem.name} is the only component, so the session depends on it alone. ` +
                'RFC 9954 defines hybrids to stay secure while at least one component is unbroken. ' +
                `With a single component, a flaw in ${kem.name} would expose the whole ${secret.bytes}-byte key schedule input. ` +
                'A hybrid group adds a classical component to cover that case.',
        kind: 'values',
        data: {
            values: [
                ...secret.parts.map((part) => ({
                    label: part.name,
                    value: part.shorBreaks ? 'broken by Shor’s algorithm' : 'not broken by Shor’s algorithm',
                })),
                {
                    label: 'attacker must break',
                    value: hybrid ? 'both components' : 'this one component',
                },
            ],
        },
    };

    /* --- Act III: Authentication ------------------------------------------- */

    const mldsa = Boolean(signature.tlsScheme);
    const certificateCaveat = mldsa
        ? {
              provenance: 'modern',
              text:
                  `TLS 1.3 names this scheme ${signature.tlsScheme.name} (${hex(signature.tlsScheme.codepoint)}) ` +
                  'in draft-ietf-tls-mldsa, which sits in the RFC Editor queue. ' +
                  'RFC 9881 defines ML-DSA keys and signatures for X.509 certificates.',
              sourceRefs: [{ key: 'MLDSATLS' }, { key: 'RFC9881' }],
          }
        : !signature.standardized
          ? {
                provenance: 'modern',
                text:
                    `${signature.name} has no published standard yet, so its sizes may still change. ` +
                    `The ${signature.signatureBytes}-byte signature and ${signature.publicKeyBytes}-byte key ` +
                    'come from IETF and Cloudflare material.',
                sourceRefs: [{ key: 'CF2024' }],
            }
          : {
                provenance: 'pedagogical',
                text:
                    `The model signs all ${auth.signatureCount} items with ${signature.name}. ` +
                    'Real chains can mix algorithms across the leaf, the intermediate, the SCTs and the OCSP staple.' +
                    (signature.id === 'ecdsa-p256'
                        ? ` It also charges ${signature.signatureBytes} bytes per signature, the largest DER encoding.`
                        : ''),
                sourceRefs: [{ key: 'CF2024' }],
            };
    const signatureSpecRefs = mldsa
        ? [{ key: 'FIPS204' }]
        : signature.id === 'slh-dsa-sha2-128s'
          ? [{ key: 'FIPS205' }]
          : [];
    const certificateStep = {
        id: 'certificate',
        act: 'auth',
        title: 'Certificate and CertificateVerify',
        provenance: 'modern',
        sourceRefs: [
            { key: 'CF2024' },
            { key: 'RFC8446', detail: '§4.4.2, §4.4.3' },
            ...signatureSpecRefs,
        ],
        explanation:
            `The server authenticates with ${signature.name}, which costs ${bytes(auth.bytes)} in a typical web handshake. ` +
            `That handshake carries ${auth.signatureCount} signatures: CertificateVerify, 2 certificate ` +
            'signatures, 2 signed certificate timestamps and 1 OCSP staple. ' +
            `It also carries ${auth.publicKeyCount} public keys, one in the leaf certificate and one in the intermediate. ` +
            `At ${n(auth.signatureBytes)} bytes per signature and ${n(auth.publicKeyBytes)} per public key, the total is ` +
            `${auth.signatureCount} × ${n(auth.signatureBytes)} + ${auth.publicKeyCount} × ${n(auth.publicKeyBytes)} = ${n(auth.bytes)}.`,
        caveat: certificateCaveat,
        kind: 'formula',
        data: {
            caption: `${signature.name} in a handshake with ${HANDSHAKE_SIGNATURES.length} signatures and ${HANDSHAKE_PUBLIC_KEYS.length} public keys:`,
            lines: [
                `signatures   ${auth.signatureCount} × ${n(auth.signatureBytes)} = ${n(auth.signaturesBytes)} bytes`,
                `public keys  ${auth.publicKeyCount} × ${n(auth.publicKeyBytes)} = ${n(auth.publicKeysBytes)} bytes`,
            ],
            result: `authentication = ${bytes(auth.bytes)}`,
        },
    };

    const trips = plural(budget.extraRoundTrips, 'round trip');
    const flightParts =
        `The flight holds ${flight.serverHelloBytes} ServerHello bytes, a ${n(flight.keyShareBytes)}-byte key share, ` +
        `${n(auth.bytes)} authentication bytes and ${n(flight.otherBytes)} other bytes. `;
    const verdict = budget.fits
        ? `fits the ${n(budget.limitBytes)}-byte ${budget.limitName} with ${bytes(budget.limitBytes - flight.bytes)} to spare. `
        : `overflows the ${n(budget.limitBytes)}-byte ${budget.limitName} by ${bytes(budget.overBytes)}. `;
    const flightBudgetStep = {
        id: 'flight-budget',
        act: 'auth',
        title: quic ? 'The first flight against the QUIC limit' : 'The first flight against the initial window',
        provenance: 'pedagogical',
        sourceRefs: quic
            ? [{ key: 'RFC9000', detail: '§8.1, §14.1' }, { key: 'RFC6928', detail: '§2' }]
            : [{ key: 'RFC6928', detail: '§2' }],
        explanation:
            `The server's first flight is ${bytes(flight.bytes)} and ${verdict}` +
            (quic
                ? 'Before address validation, a QUIC server may send 3 times the bytes it received. ' +
                  `The client sent ${plural(clientHello.packets, 'Initial datagram')} of ${n(QUIC_INITIAL_DATAGRAM_BYTES)} bytes, ` +
                  `so the limit is 3 × ${n(budget.receivedBytes)} = ${bytes(budget.limitBytes)}. `
                : `RFC 6928 defines the window as min(10 × MSS, max(2 × MSS, 14600)) bytes, and the model uses MSS ${n(TCP_MSS)}. `) +
            flightParts +
            (budget.fits
                ? 'The whole flight leaves in the first round trip. '
                : quic
                  ? `The server waits for the client's next packet before it sends the rest, which adds ${trips}. `
                  : `The server waits for acknowledgments before it sends the rest, which adds ${trips}. `) +
            `The ${n(OTHER_FLIGHT_BYTES)} other bytes and the window that doubles each round trip are teaching simplifications.`,
        caveat: {
            provenance: 'modern',
            text:
                'Cloudflare measured about 15 percent slower handshakes for about 9 kB of extra data. ' +
                'Crossing the initial congestion window added a full round trip in the same study.',
            sourceRefs: [{ key: 'CF2024' }],
        },
        kind: 'values',
        data: {
            values: [
                { label: 'ServerHello', value: bytes(flight.serverHelloBytes) },
                { label: 'key share', value: bytes(flight.keyShareBytes) },
                { label: 'signatures', value: bytes(flight.signaturesBytes) },
                { label: 'public keys', value: bytes(flight.publicKeysBytes) },
                { label: 'other', value: bytes(flight.otherBytes) },
                { label: 'first flight', value: bytes(flight.bytes) },
                { label: budget.limitName, value: bytes(budget.limitBytes) },
                { label: 'extra round trips', value: budget.extraRoundTrips },
            ],
        },
    };

    /* --- Act IV: Two adversaries ------------------------------------------- */

    const recordNowStep = {
        id: 'record-now',
        act: 'adversaries',
        title: 'Record now, decrypt later',
        provenance: 'theorem',
        sourceRefs: classical
            ? [{ key: 'SHOR97' }, { key: 'GCP2026' }]
            : [{ key: 'SHOR97' }, { key: 'GCP2026' }, { key: 'FIPS203' }],
        explanation: classical
            ? 'A future quantum computer decrypts this recorded session in full. ' +
              `Eve stores the two ${keyShare.client}-byte ${ecdh.name} shares today. ` +
              `Shor's algorithm later recovers a private scalar from one share, and with it the ${secret.bytes}-byte shared_secret. ` +
              'Every handshake key and application key derives from that secret, so the whole recording opens.'
            : hybrid
              ? `A future quantum computer running Shor's algorithm cannot decrypt this recorded session. ` +
                `Eve stores the ${n(keyShare.client)}-byte and ${n(keyShare.server)}-byte key shares today. ` +
                `Shor's algorithm later recovers the ${ecdh.name} secret, which is ${recordNow.recoveredBytes} of the ` +
                `${secret.bytes} bytes fed to HKDF. ` +
                `The other ${recordNow.survivingBytes} bytes come from ${kem.name}, which Shor's algorithm does not break.`
              : `A future quantum computer running Shor's algorithm cannot decrypt this recorded session. ` +
                `Eve stores the ${n(keyShare.client)}-byte encapsulation key and the ${n(keyShare.server)}-byte ciphertext today. ` +
                `Shor's algorithm does not break ${kem.name}, so the ${secret.bytes}-byte secret stays hidden. ` +
                `The session has no second component to protect it if a flaw appears in ${kem.name}.`,
        ...(classical
            ? {}
            : {
                  caveat: {
                      provenance: 'modern',
                      text:
                          `${kem.name} rests on the Module Learning With Errors problem. ` +
                          (hybrid
                              ? 'No proof rules out a future attack on it, which is the reason hybrids keep a classical part.'
                              : 'No proof rules out a future attack on it, and this group has no classical part.'),
                      sourceRefs: [{ key: 'FIPS203' }],
                  },
              }),
        kind: 'values',
        data: {
            values: [
                { label: 'Eve records today', value: `${bytes(bothShares)} of key shares` },
                {
                    label: 'Shor recovers later',
                    value: recordNow.recoveredComponents.length
                        ? `${recordNow.recoveredComponents.join(', ')} secret (${bytes(recordNow.recoveredBytes)})`
                        : 'no component secret',
                },
                {
                    label: 'stays hidden',
                    value: recordNow.survivingComponents.length
                        ? `${recordNow.survivingComponents.join(', ')} secret (${bytes(recordNow.survivingBytes)})`
                        : 'nothing',
                },
                {
                    label: 'session keys',
                    value: recordNow.sessionKeysRecovered ? 'recovered' : 'safe',
                },
            ],
        },
    };

    const forgeable = impersonation.possibleWithQuantumComputer;
    const impersonationStep = {
        id: 'live-impersonation',
        act: 'adversaries',
        title: 'Live impersonation',
        provenance: forgeable ? 'theorem' : 'modern',
        sourceRefs: [
            { key: 'SHOR97' },
            { key: 'RFC8446', detail: '§4.4.3' },
            ...signatureSpecRefs,
            ...(signature.standardized || forgeable ? [] : [{ key: 'CF2024' }]),
        ],
        explanation: forgeable
            ? 'An attacker can impersonate this server only if a quantum computer exists when the handshake happens. ' +
              `Shor's algorithm breaks ${signature.name}, so that attacker could derive the private key and sign CertificateVerify. ` +
              'A recording gives a forger nothing, because each signature covers a fresh handshake transcript. ' +
              `Until such a machine exists, the ${auth.signatureCount} ${signature.name} signatures stay sound.`
            : `Shor's algorithm does not break ${signature.name}, so a quantum computer gains no way to forge these signatures. ` +
              `That protection costs ${bytes(auth.bytes)} of authentication data, against ${n(ecdsaBytes)} for ${SIGNATURES['ecdsa-p256'].name}. ` +
              'A classical signature still holds today, because forgery needs a quantum computer during the handshake. ' +
              'A recording gives a forger nothing, because each signature covers a fresh handshake transcript.',
        kind: 'values',
        data: {
            values: [
                { label: 'signature algorithm', value: signature.name },
                {
                    label: 'Shor’s algorithm',
                    value: forgeable ? 'breaks it' : 'does not break it',
                },
                { label: 'quantum computer needed', value: impersonation.quantumComputerNeeded },
                { label: 'use of a recording', value: 'none for a forger' },
            ],
        },
    };

    const migrationStep = {
        id: 'migration-order',
        act: 'adversaries',
        title: 'Why key exchange migrates first',
        provenance: 'modern',
        sourceRefs: [{ key: 'GCP2026' }, { key: 'CF2025' }, { key: 'CFRADAR' }],
        explanation:
            'Key exchange migrates first because traffic recorded today can be decrypted years later. ' +
            'A signature only needs to hold until its handshake ends, so signature migration can follow. ' +
            'Google Cloud’s 2026 roadmap names store-now-decrypt-later as its first migration domain. ' +
            'Cloudflare reported 73 percent of human traffic post-quantum encrypted on December 1 to 3, 2026. ' +
            (recordNow.sessionKeysRecovered
                ? `The group selected here, ${group.name}, remains open to the recording attack.`
                : `The group selected here, ${group.name}, already resists the recording attack.`),
        kind: 'values',
        data: {
            values: [
                { label: 'group sent by default', value: 'X25519MLKEM768' },
                ...DEFAULT_SENDERS.map((sender) => ({
                    label: `${sender.name}, default since`,
                    value: `version ${sender.version}`,
                })),
                { label: 'Cloudflare human traffic, Dec 1 to 3, 2026', value: '73% post-quantum' },
            ],
        },
    };

    /* --- Act V: Try it ----------------------------------------------------- */

    const tryItStep = {
        id: 'try-it',
        act: 'try',
        title: 'Check a real handshake',
        provenance: 'modern',
        sourceRefs: [{ key: 'RFC10024', detail: '§7.1' }, { key: 'CF2025' }],
        explanation:
            'These commands show which key exchange group a real server negotiates. ' +
            'The openssl commands need OpenSSL 3.5 or later, and curl needs a build on that version. ' +
            'The s_client handshake fails when the server does not support X25519MLKEM768. ' +
            'In Chrome, open DevTools and read the key exchange group in the Security panel.',
        kind: 'formula',
        data: {
            caption: 'Run these against any HTTPS host in place of example.com:',
            lines: [
                '# OpenSSL 3.5 or later: negotiate the hybrid group (0x11EC)',
                'openssl s_client -connect example.com:443 -groups X25519MLKEM768',
                '# OpenSSL 3.5 or later: list the KEMs in your build',
                'openssl list -kem-algorithms',
                '# curl built on OpenSSL 3.5 or later',
                'curl -v --curves X25519MLKEM768 https://example.com',
                '# Chrome: DevTools, Security panel, key exchange group',
            ],
        },
    };

    const steps = [
        clientHelloStep,
        {
            id: 'server-selects',
            act: 'hello',
            title: classical ? 'The server picks the group' : 'The server picks the group and encapsulates',
            provenance: serverSelectsStep.provenance,
            sourceRefs: serverSelectsStep.sourceRefs,
            explanation: serverSelectsStep.explanation,
            ...(serverSelectsStep.caveat ? { caveat: serverSelectsStep.caveat } : {}),
            kind: 'values',
            data: { values: serverSelectsStep.values },
        },
        serverHelloStep,
        componentSecretsStep,
        concatenateStep,
        keyScheduleStep,
        oneUnbrokenStep,
        certificateStep,
        flightBudgetStep,
        recordNowStep,
        impersonationStep,
        migrationStep,
        tryItStep,
    ];

    return {
        steps,
        artifacts: { inputs: { ...inputs }, ...result },
    };
}
