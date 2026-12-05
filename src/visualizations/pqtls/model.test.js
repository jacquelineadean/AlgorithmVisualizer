import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
    CLIENT_HELLO_BASE_BYTES,
    COMPONENTS,
    GROUPS,
    OTHER_FLIGHT_BYTES,
    RFC10024_KEY_SHARE_BYTES,
    SERVER_HELLO_OVERHEAD_BYTES,
    SIGNATURES,
    TRANSPORTS,
    analyze,
    authentication,
    clientHello,
    flightBudget,
    hex,
    keyShare,
    liveImpersonation,
    recordNowDecryptLater,
    serverFlight,
    sharedSecret,
    tcpInitialWindow,
} from './model';

// Length of the raw key inside a SubjectPublicKeyInfo DER blob:
// SEQUENCE { SEQUENCE algorithm, BIT STRING key }.
const derLength = (der, offset) => {
    const first = der[offset];
    if (first < 0x80) return { length: first, next: offset + 1 };
    const count = first & 0x7f;
    let length = 0;
    for (let i = 0; i < count; i++) length = length * 256 + der[offset + 1 + i];
    return { length, next: offset + 1 + count };
};
const rawPublicKeyBytes = (publicKey) => {
    const der = publicKey.export({ format: 'der', type: 'spki' });
    const outer = derLength(der, 1);
    const algorithm = derLength(der, outer.next + 1);
    const bitString = algorithm.next + algorithm.length;
    expect(der[bitString]).toBe(0x03);
    return derLength(der, bitString + 1).length - 1; // minus the unused-bits byte
};

describe('key shares', () => {
    it('match the RFC 10024 byte counts for all three hybrid groups', () => {
        for (const [group, published] of Object.entries(RFC10024_KEY_SHARE_BYTES)) {
            const share = keyShare(group);
            expect(share.client, `${group} client`).toBe(published.client);
            expect(share.server, `${group} server`).toBe(published.server);
        }
        expect(keyShare('X25519MLKEM768')).toMatchObject({ client: 1216, server: 1120 });
        expect(keyShare('SecP256r1MLKEM768')).toMatchObject({ client: 1249, server: 1153 });
        expect(keyShare('SecP384r1MLKEM1024')).toMatchObject({ client: 1665, server: 1665 });
    });

    it('cover the classical and pure ML-KEM groups', () => {
        expect(keyShare('X25519')).toMatchObject({ client: 32, server: 32 });
        expect(keyShare('MLKEM768')).toMatchObject({ client: 1184, server: 1088 });
    });

    it('import ML-KEM sizes that equal the FIPS 203 figures', () => {
        expect(COMPONENTS.mlkem768).toMatchObject({
            clientBytes: 1184,
            serverBytes: 1088,
            secretBytes: 32,
        });
        expect(COMPONENTS.mlkem1024).toMatchObject({
            clientBytes: 1568,
            serverBytes: 1568,
            secretBytes: 32,
        });
    });

    it('use the registered codepoints', () => {
        expect(hex(GROUPS.X25519.codepoint)).toBe('0x001D');
        expect(hex(GROUPS.X25519MLKEM768.codepoint)).toBe('0x11EC');
        expect(hex(GROUPS.SecP256r1MLKEM768.codepoint)).toBe('0x11EB');
        expect(hex(GROUPS.SecP384r1MLKEM1024.codepoint)).toBe('0x11ED');
        expect(hex(GROUPS.MLKEM768.codepoint)).toBe('0x0201');
    });
});

describe('shared secret layout', () => {
    const order = (group) => sharedSecret(group).parts.map((part) => part.name);

    it('puts ML-KEM first for X25519MLKEM768 and ECDH first for the SecP groups', () => {
        expect(order('X25519MLKEM768')).toEqual(['ML-KEM-768', 'X25519']);
        expect(order('SecP256r1MLKEM768')).toEqual(['P-256', 'ML-KEM-768']);
        expect(order('SecP384r1MLKEM1024')).toEqual(['P-384', 'ML-KEM-1024']);
    });

    it('adds the fixed component lengths', () => {
        expect(sharedSecret('X25519').bytes).toBe(32);
        expect(sharedSecret('X25519MLKEM768').bytes).toBe(64);
        expect(sharedSecret('SecP256r1MLKEM768').bytes).toBe(64);
        expect(sharedSecret('SecP384r1MLKEM1024').bytes).toBe(80);
        expect(sharedSecret('MLKEM768').bytes).toBe(32);
    });

    it('orders the key share parts the same way as the secret', () => {
        const share = keyShare('X25519MLKEM768');
        expect(share.clientParts.map((part) => part.bytes)).toEqual([1184, 32]);
        expect(share.serverParts.map((part) => part.bytes)).toEqual([1088, 32]);
    });
});

describe('authentication bytes', () => {
    it('totals 17,144 bytes for ML-DSA-44 (6 signatures and 2 public keys)', () => {
        const auth = authentication('ml-dsa-44');
        expect(auth.signatureCount).toBe(6);
        expect(auth.publicKeyCount).toBe(2);
        expect(auth.bytes).toBe(6 * 2420 + 2 * 1312);
        expect(auth.bytes).toBe(17144);
    });

    it('computes every algorithm from its signature and key size', () => {
        expect(authentication('ecdsa-p256').bytes).toBe(562);
        expect(authentication('rsa-2048').bytes).toBe(2048);
        expect(authentication('ml-dsa-65').bytes).toBe(23758);
        expect(authentication('ml-dsa-87').bytes).toBe(32946);
        expect(authentication('slh-dsa-sha2-128s').bytes).toBe(47200);
        expect(authentication('fn-dsa-512').bytes).toBe(5790);
    });

    it('marks FN-DSA-512 as not yet standardized', () => {
        expect(SIGNATURES['fn-dsa-512'].standardized).toBe(false);
        const others = Object.values(SIGNATURES).filter((sig) => sig.id !== 'fn-dsa-512');
        expect(others.every((sig) => sig.standardized)).toBe(true);
    });
});

describe('Node (OpenSSL) agrees on the sizes it can produce', () => {
    const message = Buffer.from('pqtls size check');

    for (const id of ['ml-dsa-44', 'ml-dsa-65', 'ml-dsa-87', 'slh-dsa-sha2-128s']) {
        it(`${id}: signature and public key bytes`, () => {
            const { publicKey, privateKey } = crypto.generateKeyPairSync(id);
            expect(crypto.sign(null, message, privateKey).length).toBe(
                SIGNATURES[id].signatureBytes
            );
            expect(rawPublicKeyBytes(publicKey)).toBe(SIGNATURES[id].publicKeyBytes);
        });
    }

    it('X25519: 32-byte public key and 32-byte secret', () => {
        const alice = crypto.generateKeyPairSync('x25519');
        const bob = crypto.generateKeyPairSync('x25519');
        const raw = Buffer.from(alice.publicKey.export({ format: 'jwk' }).x, 'base64url');
        expect(raw.length).toBe(COMPONENTS.x25519.clientBytes);
        const secret = crypto.diffieHellman({
            privateKey: alice.privateKey,
            publicKey: bob.publicKey,
        });
        expect(secret.length).toBe(COMPONENTS.x25519.secretBytes);
    });

    for (const [curve, id] of [
        ['prime256v1', 'p256'],
        ['secp384r1', 'p384'],
    ]) {
        it(`${COMPONENTS[id].name}: uncompressed point and secret bytes`, () => {
            const alice = crypto.createECDH(curve);
            const bob = crypto.createECDH(curve);
            alice.generateKeys();
            bob.generateKeys();
            expect(alice.getPublicKey().length).toBe(COMPONENTS[id].clientBytes);
            expect(alice.computeSecret(bob.getPublicKey()).length).toBe(
                COMPONENTS[id].secretBytes
            );
        });
    }

    for (const [algorithm, id] of [
        ['ml-kem-768', 'mlkem768'],
        ['ml-kem-1024', 'mlkem1024'],
    ]) {
        it(`${COMPONENTS[id].name}: encapsulation key, ciphertext and secret bytes`, () => {
            const { publicKey, privateKey } = crypto.generateKeyPairSync(algorithm);
            const { sharedKey, ciphertext } = crypto.encapsulate(publicKey);
            expect(rawPublicKeyBytes(publicKey)).toBe(COMPONENTS[id].clientBytes);
            expect(ciphertext.length).toBe(COMPONENTS[id].serverBytes);
            expect(sharedKey.length).toBe(COMPONENTS[id].secretBytes);
            expect(crypto.decapsulate(privateKey, ciphertext).equals(sharedKey)).toBe(true);
        });
    }

    it('ECDSA P-256: DER signatures never exceed 72 bytes', () => {
        const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
        for (let i = 0; i < 40; i++) {
            const signature = crypto.sign('sha256', Buffer.from(`message ${i}`), privateKey);
            expect(signature.length).toBeLessThanOrEqual(SIGNATURES['ecdsa-p256'].signatureBytes);
        }
    });

    it('RSA-2048: 256-byte signature', () => {
        const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
        expect(crypto.sign('sha256', message, privateKey).length).toBe(
            SIGNATURES['rsa-2048'].signatureBytes
        );
    });
});

describe('ClientHello packets', () => {
    it('adds the key share to the 300-byte baseline', () => {
        expect(CLIENT_HELLO_BASE_BYTES).toBe(300);
        expect(clientHello('X25519', 'tcp').bytes).toBe(332);
        expect(clientHello('X25519MLKEM768', 'tcp').bytes).toBe(1516);
    });

    it('needs 2 packets for X25519MLKEM768 and 1 for X25519, at both transports', () => {
        for (const transport of Object.keys(TRANSPORTS)) {
            expect(clientHello('X25519MLKEM768', transport).packets, transport).toBe(2);
            expect(clientHello('X25519', transport).packets, transport).toBe(1);
        }
    });

    it('fits 1,460 bytes in a TCP segment and 1,150 in a QUIC Initial datagram', () => {
        expect(TRANSPORTS.tcp.payloadBytes).toBe(1460);
        expect(TRANSPORTS.quic.payloadBytes).toBe(1150);
    });
});

describe('server first flight', () => {
    it('sums ServerHello overhead, key share, authentication and other bytes', () => {
        const flight = serverFlight('X25519MLKEM768', 'ml-dsa-44');
        expect(SERVER_HELLO_OVERHEAD_BYTES).toBe(95);
        expect(flight.bytes).toBe(95 + 1120 + 17144 + OTHER_FLIGHT_BYTES);
        expect(
            flight.serverHelloBytes +
                flight.keyShareBytes +
                flight.signaturesBytes +
                flight.publicKeysBytes +
                flight.otherBytes
        ).toBe(flight.bytes);
    });

    it('uses a 14,600-byte TCP initial window at MSS 1460 (RFC 6928)', () => {
        expect(tcpInitialWindow(1460)).toBe(14600);
        expect(tcpInitialWindow(536)).toBe(5360);
        expect(tcpInitialWindow(9000)).toBe(18000);
    });

    it('fits the TCP initial window with ECDSA and overflows it with ML-DSA-65', () => {
        for (const group of Object.keys(GROUPS)) {
            const ecdsa = flightBudget(group, 'ecdsa-p256', 'tcp');
            expect(ecdsa.fits, group).toBe(true);
            expect(ecdsa.extraRoundTrips, group).toBe(0);

            const mldsa = flightBudget(group, 'ml-dsa-65', 'tcp');
            expect(mldsa.fits, group).toBe(false);
            expect(mldsa.extraRoundTrips, group).toBe(1);
        }
    });

    it('needs 2 extra TCP round trips for SLH-DSA-SHA2-128s', () => {
        const budget = flightBudget('X25519MLKEM768', 'slh-dsa-sha2-128s', 'tcp');
        expect(budget.flightBytes).toBe(50415);
        expect(budget.boundaries).toEqual([14600, 43800, 102200]);
        expect(budget.extraRoundTrips).toBe(2);
    });

    it('applies the QUIC limit of 3 times the bytes received', () => {
        const classical = flightBudget('X25519', 'ecdsa-p256', 'quic');
        expect(classical.receivedBytes).toBe(1200);
        expect(classical.limitBytes).toBe(3600);
        expect(classical.fits).toBe(true);

        // A 2-datagram ClientHello doubles what the server may send back.
        const hybrid = flightBudget('X25519MLKEM768', 'ecdsa-p256', 'quic');
        expect(hybrid.receivedBytes).toBe(2400);
        expect(hybrid.limitBytes).toBe(7200);
        expect(hybrid.fits).toBe(true);

        const rsa = flightBudget('X25519', 'rsa-2048', 'quic');
        expect(rsa.fits).toBe(false);
        expect(rsa.extraRoundTrips).toBe(1);

        const mldsa = flightBudget('X25519MLKEM768', 'ml-dsa-65', 'quic');
        expect(mldsa.fits).toBe(false);
        expect(mldsa.boundaries).toEqual([7200, 21800, 51000]);
        expect(mldsa.extraRoundTrips).toBe(2);
    });

    it('reports extra round trips only when the flight overflows', () => {
        for (const group of Object.keys(GROUPS)) {
            for (const signature of Object.keys(SIGNATURES)) {
                for (const transport of Object.keys(TRANSPORTS)) {
                    const budget = flightBudget(group, signature, transport);
                    expect(budget.fits).toBe(budget.extraRoundTrips === 0);
                    expect(budget.boundaries.length).toBe(budget.extraRoundTrips + 1);
                    expect(budget.boundaries.at(-1)).toBeGreaterThanOrEqual(budget.flightBytes);
                }
            }
        }
    });
});

describe('adversaries', () => {
    it('record now, decrypt later: X25519 falls', () => {
        const verdict = recordNowDecryptLater('X25519');
        expect(verdict.sessionKeysRecovered).toBe(true);
        expect(verdict.recoveredComponents).toEqual(['X25519']);
        expect(verdict.survivingComponents).toEqual([]);
        expect(verdict.recoveredSecrets).toContain('application traffic keys');
    });

    it('record now, decrypt later: hybrid and pure ML-KEM secrets survive', () => {
        for (const group of ['X25519MLKEM768', 'SecP256r1MLKEM768', 'SecP384r1MLKEM1024']) {
            const verdict = recordNowDecryptLater(group);
            expect(verdict.sessionKeysRecovered, group).toBe(false);
            expect(verdict.recoveredSecrets, group).toEqual([]);
            // Shor still recovers the ECDH half. The ML-KEM half stays hidden.
            expect(verdict.recoveredComponents.length, group).toBe(1);
            expect(verdict.survivingComponents.length, group).toBe(1);
            expect(verdict.survivingBytes, group).toBe(32);
        }
        const pure = recordNowDecryptLater('MLKEM768');
        expect(pure.sessionKeysRecovered).toBe(false);
        expect(pure.recoveredComponents).toEqual([]);
        expect(pure.recoveredSecrets).toEqual([]);
    });

    it('live impersonation: needs a quantum computer during the handshake', () => {
        for (const id of ['ecdsa-p256', 'rsa-2048']) {
            const verdict = liveImpersonation(id);
            expect(verdict.possibleWithQuantumComputer, id).toBe(true);
            expect(verdict.possibleFromRecording, id).toBe(false);
            expect(verdict.quantumComputerNeeded).toBe('during the handshake');
        }
        for (const id of ['ml-dsa-44', 'ml-dsa-65', 'ml-dsa-87', 'slh-dsa-sha2-128s', 'fn-dsa-512']) {
            expect(liveImpersonation(id).possibleWithQuantumComputer, id).toBe(false);
        }
    });
});

describe('analyze', () => {
    it('bundles every result for one set of inputs', () => {
        const result = analyze({
            group: 'X25519MLKEM768',
            signature: 'ecdsa-p256',
            transport: 'tcp',
        });
        expect(result.group.name).toBe('X25519MLKEM768');
        expect(result.keyShare.client).toBe(1216);
        expect(result.secret.bytes).toBe(64);
        expect(result.auth.bytes).toBe(562);
        expect(result.clientHello.packets).toBe(2);
        expect(result.flight.bytes).toBe(95 + 1120 + 562 + 2000);
        expect(result.budget.fits).toBe(true);
        expect(result.recordNow.sessionKeysRecovered).toBe(false);
        expect(result.impersonation.possibleWithQuantumComputer).toBe(true);
    });

    it('rejects unknown inputs with a readable message', () => {
        const good = { group: 'X25519', signature: 'ecdsa-p256', transport: 'tcp' };
        expect(() => analyze({ ...good, group: 'Kyber' })).toThrow(/key exchange group/);
        expect(() => analyze({ ...good, signature: 'dsa' })).toThrow(/signature algorithm/);
        expect(() => analyze({ ...good, transport: 'sctp' })).toThrow(/transport/);
        expect(() => analyze({ ...good, group: 'toString' })).toThrow(/key exchange group/);
    });
});
