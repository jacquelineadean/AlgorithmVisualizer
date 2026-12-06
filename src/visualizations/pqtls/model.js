// Byte accounting for a TLS 1.3 handshake under classical, hybrid and
// post-quantum algorithms. Pure functions. No UI imports.
// ML-KEM byte lengths come from the FIPS 203 module next door.

import { PARAMETER_SETS, sizes } from '../mlkem/fips203';

const KEM768 = sizes(PARAMETER_SETS['ML-KEM-768']);
const KEM1024 = sizes(PARAMETER_SETS['ML-KEM-1024']);

/* --- Key exchange components ------------------------------------------------ */

// clientBytes: what the client puts in its key share for this component.
// serverBytes: what the server answers with.
// An ECDH component sends a public share each way. A KEM component sends an
// encapsulation key from the client and a ciphertext from the server.
export const COMPONENTS = {
    x25519: {
        id: 'x25519',
        name: 'X25519',
        family: 'ecdh',
        clientBytes: 32,
        serverBytes: 32,
        secretBytes: 32,
        shorBreaks: true,
    },
    p256: {
        id: 'p256',
        name: 'P-256',
        family: 'ecdh',
        clientBytes: 65, // uncompressed point: 0x04, x, y
        serverBytes: 65,
        secretBytes: 32,
        shorBreaks: true,
    },
    p384: {
        id: 'p384',
        name: 'P-384',
        family: 'ecdh',
        clientBytes: 97,
        serverBytes: 97,
        secretBytes: 48,
        shorBreaks: true,
    },
    mlkem768: {
        id: 'mlkem768',
        name: 'ML-KEM-768',
        family: 'kem',
        clientBytes: KEM768.encapsulationKey,
        serverBytes: KEM768.ciphertext,
        secretBytes: KEM768.sharedSecret,
        shorBreaks: false,
    },
    mlkem1024: {
        id: 'mlkem1024',
        name: 'ML-KEM-1024',
        family: 'kem',
        clientBytes: KEM1024.encapsulationKey,
        serverBytes: KEM1024.ciphertext,
        secretBytes: KEM1024.sharedSecret,
        shorBreaks: false,
    },
};

/* --- Named groups ----------------------------------------------------------- */

// `parts` lists the components in wire order. RFC 10024 uses the same order
// for the key share and for the shared secret.
export const GROUPS = {
    X25519: {
        id: 'X25519',
        name: 'X25519',
        codepoint: 0x001d,
        kind: 'classical',
        parts: ['x25519'],
        spec: 'RFC8446',
    },
    X25519MLKEM768: {
        id: 'X25519MLKEM768',
        name: 'X25519MLKEM768',
        codepoint: 0x11ec,
        kind: 'hybrid',
        parts: ['mlkem768', 'x25519'], // ML-KEM first
        spec: 'RFC10024',
    },
    SecP256r1MLKEM768: {
        id: 'SecP256r1MLKEM768',
        name: 'SecP256r1MLKEM768',
        codepoint: 0x11eb,
        kind: 'hybrid',
        parts: ['p256', 'mlkem768'], // ECDH first
        spec: 'RFC10024',
    },
    SecP384r1MLKEM1024: {
        id: 'SecP384r1MLKEM1024',
        name: 'SecP384r1MLKEM1024',
        codepoint: 0x11ed,
        kind: 'hybrid',
        parts: ['p384', 'mlkem1024'], // ECDH first
        spec: 'RFC10024',
    },
    MLKEM768: {
        id: 'MLKEM768',
        name: 'MLKEM768',
        codepoint: 0x0201,
        kind: 'pq',
        parts: ['mlkem768'],
        spec: 'MLKEMTLS',
    },
};

export const DEFAULT_GROUP = 'X25519MLKEM768';

// Key share bytes as printed in RFC 10024. The model computes its own totals
// from COMPONENTS, and the tests hold them to this table.
export const RFC10024_KEY_SHARE_BYTES = {
    X25519MLKEM768: { client: 1216, server: 1120 },
    SecP256r1MLKEM768: { client: 1249, server: 1153 },
    SecP384r1MLKEM1024: { client: 1665, server: 1665 },
};

/* --- Certificate signature algorithms --------------------------------------- */

export const SIGNATURES = {
    'ecdsa-p256': {
        id: 'ecdsa-p256',
        name: 'ECDSA P-256',
        signatureBytes: 72, // largest DER encoding of (r, s)
        publicKeyBytes: 65,
        shorBreaks: true,
        standardized: true,
    },
    'rsa-2048': {
        id: 'rsa-2048',
        name: 'RSA-2048',
        signatureBytes: 256,
        publicKeyBytes: 256, // the modulus
        shorBreaks: true,
        standardized: true,
    },
    'ml-dsa-44': {
        id: 'ml-dsa-44',
        name: 'ML-DSA-44',
        signatureBytes: 2420,
        publicKeyBytes: 1312,
        shorBreaks: false,
        standardized: true,
        tlsScheme: { name: 'mldsa44', codepoint: 0x0904 },
    },
    'ml-dsa-65': {
        id: 'ml-dsa-65',
        name: 'ML-DSA-65',
        signatureBytes: 3309,
        publicKeyBytes: 1952,
        shorBreaks: false,
        standardized: true,
        tlsScheme: { name: 'mldsa65', codepoint: 0x0905 },
    },
    'ml-dsa-87': {
        id: 'ml-dsa-87',
        name: 'ML-DSA-87',
        signatureBytes: 4627,
        publicKeyBytes: 2592,
        shorBreaks: false,
        standardized: true,
        tlsScheme: { name: 'mldsa87', codepoint: 0x0906 },
    },
    'slh-dsa-sha2-128s': {
        id: 'slh-dsa-sha2-128s',
        name: 'SLH-DSA-SHA2-128s',
        signatureBytes: 7856,
        publicKeyBytes: 32,
        shorBreaks: false,
        standardized: true,
    },
    'fn-dsa-512': {
        id: 'fn-dsa-512',
        name: 'FN-DSA-512',
        signatureBytes: 666,
        publicKeyBytes: 897,
        shorBreaks: false,
        standardized: false, // no published standard yet
    },
};

export const DEFAULT_SIGNATURE = 'ecdsa-p256';

// A typical web handshake carries 6 signatures and 2 public keys
// (Cloudflare, "The state of the post-quantum Internet", 2024).
export const HANDSHAKE_SIGNATURES = [
    'CertificateVerify',
    'leaf certificate',
    'intermediate certificate',
    'SCT 1',
    'SCT 2',
    'OCSP staple',
];
export const HANDSHAKE_PUBLIC_KEYS = ['leaf certificate', 'intermediate certificate'];

/* --- Transport constants ---------------------------------------------------- */

// Ethernet MTU 1500 minus 20 bytes of IPv4 header and 20 bytes of TCP header.
export const TCP_MSS = 1460;

// RFC 6928: initial window = min(10 × MSS, max(2 × MSS, 14600)) bytes.
export const tcpInitialWindow = (mss = TCP_MSS) => Math.min(10 * mss, Math.max(2 * mss, 14600));

// RFC 9000 section 14.1: a client pads every Initial datagram to 1200 bytes.
export const QUIC_INITIAL_DATAGRAM_BYTES = 1200;

// RFC 9000 section 8.1: before address validation a server sends at most
// 3 times the bytes it received.
export const QUIC_AMPLIFICATION_FACTOR = 3;

// Pedagogical. Bytes of one Initial datagram that carry no handshake data:
// about 28 bytes of long header, a 16-byte AEAD tag and about 6 bytes of
// CRYPTO frame header. Real values vary with connection ID lengths.
export const QUIC_INITIAL_OVERHEAD_BYTES = 50;

export const TRANSPORTS = {
    tcp: {
        id: 'tcp',
        name: 'TCP',
        packetName: 'TCP segment',
        payloadBytes: TCP_MSS,
    },
    quic: {
        id: 'quic',
        name: 'QUIC',
        packetName: 'Initial datagram',
        payloadBytes: QUIC_INITIAL_DATAGRAM_BYTES - QUIC_INITIAL_OVERHEAD_BYTES,
    },
};

export const DEFAULT_TRANSPORT = 'tcp';

/* --- Message size constants ------------------------------------------------- */

// Pedagogical. ClientHello bytes without the key share data: version, random,
// session ID, cipher suites, server name and the other extensions. Real
// ClientHellos vary by a few hundred bytes around this figure.
export const CLIENT_HELLO_BASE_BYTES = 300;

// ServerHello bytes without the key share data, from the RFC 8446 layout:
// record header 5, handshake header 4, version 2, random 32, session ID
// echo 33, cipher suite 2, compression 1, extensions length 2,
// supported_versions 6, key_share header 8.
export const SERVER_HELLO_OVERHEAD_BYTES = 5 + 4 + 2 + 32 + 33 + 2 + 1 + 2 + 6 + 8;

// Pedagogical. First-flight bytes that no algorithm choice changes. Two
// certificates carry about 700 bytes each of names, validity dates,
// extensions and DER framing (1400). The OCSP response and SCT framing add
// about 300. EncryptedExtensions, Finished and record headers add about 300.
export const OTHER_FLIGHT_BYTES = 2000;

/* --- Lookups ---------------------------------------------------------------- */

const lookup = (table, id, what) => {
    const entry = Object.hasOwn(table, id) ? table[id] : undefined;
    if (!entry) {
        throw new Error(`Unknown ${what} "${id}". Choose one of: ${Object.keys(table).join(', ')}.`);
    }
    return entry;
};

export const getGroup = (id) => lookup(GROUPS, id, 'key exchange group');
export const getSignature = (id) => lookup(SIGNATURES, id, 'signature algorithm');
export const getTransport = (id) => lookup(TRANSPORTS, id, 'transport');

export const groupParts = (groupId) => getGroup(groupId).parts.map((id) => COMPONENTS[id]);

export const hex = (codepoint) => `0x${codepoint.toString(16).toUpperCase().padStart(4, '0')}`;

const sum = (numbers) => numbers.reduce((total, n) => total + n, 0);

/* --- Key exchange ----------------------------------------------------------- */

// Key share bytes in each direction, with the per-component layout.
export function keyShare(groupId) {
    const parts = groupParts(groupId);
    return {
        client: sum(parts.map((part) => part.clientBytes)),
        server: sum(parts.map((part) => part.serverBytes)),
        clientParts: parts.map((part) => ({
            name: part.family === 'kem' ? `${part.name} encapsulation key` : `${part.name} share`,
            bytes: part.clientBytes,
        })),
        serverParts: parts.map((part) => ({
            name: part.family === 'kem' ? `${part.name} ciphertext` : `${part.name} share`,
            bytes: part.serverBytes,
        })),
    };
}

// The value that takes the (EC)DHE position in the TLS 1.3 key schedule:
// the component secrets, concatenated in the group's order.
export function sharedSecret(groupId) {
    const parts = groupParts(groupId).map((part) => ({
        id: part.id,
        name: part.name,
        family: part.family,
        bytes: part.secretBytes,
        shorBreaks: part.shorBreaks,
    }));
    return { parts, bytes: sum(parts.map((part) => part.bytes)) };
}

/* --- Authentication --------------------------------------------------------- */

// 6 signatures and 2 public keys, all under one algorithm.
export function authentication(signatureId) {
    const signature = getSignature(signatureId);
    const signatureCount = HANDSHAKE_SIGNATURES.length;
    const publicKeyCount = HANDSHAKE_PUBLIC_KEYS.length;
    const signaturesBytes = signatureCount * signature.signatureBytes;
    const publicKeysBytes = publicKeyCount * signature.publicKeyBytes;
    return {
        signatureCount,
        publicKeyCount,
        signatureBytes: signature.signatureBytes,
        publicKeyBytes: signature.publicKeyBytes,
        signaturesBytes,
        publicKeysBytes,
        bytes: signaturesBytes + publicKeysBytes,
    };
}

/* --- Flights ---------------------------------------------------------------- */

export function clientHello(groupId, transportId) {
    const transport = getTransport(transportId);
    const share = keyShare(groupId).client;
    const bytes = CLIENT_HELLO_BASE_BYTES + share;
    return {
        baseBytes: CLIENT_HELLO_BASE_BYTES,
        keyShareBytes: share,
        bytes,
        payloadBytes: transport.payloadBytes,
        packets: Math.ceil(bytes / transport.payloadBytes),
    };
}

// The server's first flight: ServerHello through Finished.
export function serverFlight(groupId, signatureId) {
    const share = keyShare(groupId).server;
    const auth = authentication(signatureId);
    return {
        serverHelloBytes: SERVER_HELLO_OVERHEAD_BYTES,
        keyShareBytes: share,
        signaturesBytes: auth.signaturesBytes,
        publicKeysBytes: auth.publicKeysBytes,
        otherBytes: OTHER_FLIGHT_BYTES,
        bytes: SERVER_HELLO_OVERHEAD_BYTES + share + auth.bytes + OTHER_FLIGHT_BYTES,
    };
}

// Compares the server's first flight with what the transport lets the server
// send before it hears from the client again.
//
// TCP: the limit is the initial congestion window. Pedagogical: the window
// doubles every round trip, as slow start does without loss.
//
// QUIC: the limit is 3 times the bytes received in the client's Initial
// datagrams. Pedagogical: one round trip validates the address, and the
// model then applies the same 14,600-byte window and doubling as for TCP.
export function flightBudget(groupId, signatureId, transportId) {
    const transport = getTransport(transportId);
    const flight = serverFlight(groupId, signatureId);
    const window = tcpInitialWindow(TCP_MSS);
    const hello = clientHello(groupId, transportId);
    const quic = transport.id === 'quic';
    const receivedBytes = quic ? hello.packets * QUIC_INITIAL_DATAGRAM_BYTES : null;
    const limitBytes = quic ? Math.min(window, QUIC_AMPLIFICATION_FACTOR * receivedBytes) : window;

    // Total bytes the server may have sent after n extra round trips.
    const sendable = (n) =>
        quic ? limitBytes + window * (2 ** n - 1) : window * (2 ** (n + 1) - 1);

    let extraRoundTrips = 0;
    while (sendable(extraRoundTrips) < flight.bytes) extraRoundTrips++;

    return {
        transport: transport.id,
        limitName: quic ? 'QUIC 3x limit' : 'TCP initial window',
        limitBytes,
        receivedBytes,
        initialWindowBytes: window,
        flightBytes: flight.bytes,
        fits: flight.bytes <= limitBytes,
        overBytes: Math.max(0, flight.bytes - limitBytes),
        extraRoundTrips,
        boundaries: Array.from({ length: extraRoundTrips + 1 }, (_, n) => sendable(n)),
    };
}

/* --- Adversaries ------------------------------------------------------------ */

// Eve records the handshake today and owns a quantum computer later.
// Shor's algorithm recovers every ECDH component secret from the recorded
// shares. The session keys fall only when no component survives.
export function recordNowDecryptLater(groupId) {
    const parts = sharedSecret(groupId).parts;
    const recovered = parts.filter((part) => part.shorBreaks);
    const surviving = parts.filter((part) => !part.shorBreaks);
    const sessionKeysRecovered = surviving.length === 0;
    return {
        adversary: 'record-now-decrypt-later',
        quantumComputerNeeded: 'after the handshake',
        recoveredComponents: recovered.map((part) => part.name),
        survivingComponents: surviving.map((part) => part.name),
        recoveredBytes: sum(recovered.map((part) => part.bytes)),
        survivingBytes: sum(surviving.map((part) => part.bytes)),
        sessionKeysRecovered,
        // TLS secrets the adversary ends up holding.
        recoveredSecrets: sessionKeysRecovered
            ? ['shared_secret', 'handshake traffic keys', 'application traffic keys']
            : [],
    };
}

// Mallory forges the server's signatures inside a live handshake.
// A recording never helps: each signature covers a fresh transcript.
export function liveImpersonation(signatureId) {
    const signature = getSignature(signatureId);
    return {
        adversary: 'live-impersonation',
        quantumComputerNeeded: 'during the handshake',
        possibleWithQuantumComputer: signature.shorBreaks,
        possibleFromRecording: false,
    };
}

/* --- Everything for one set of inputs --------------------------------------- */

export function analyze({ group, signature, transport }) {
    const groupDef = getGroup(group);
    const signatureDef = getSignature(signature);
    const transportDef = getTransport(transport);
    return {
        group: groupDef,
        signature: signatureDef,
        transport: transportDef,
        keyShare: keyShare(group),
        secret: sharedSecret(group),
        auth: authentication(signature),
        clientHello: clientHello(group, transport),
        flight: serverFlight(group, signature),
        budget: flightBudget(group, signature, transport),
        recordNow: recordNowDecryptLater(group),
        impersonation: liveImpersonation(signature),
    };
}
