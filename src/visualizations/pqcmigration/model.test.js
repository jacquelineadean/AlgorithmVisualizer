// @vitest-environment node
import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
    COOKIE_LIMIT,
    CRQC_YEARS,
    DEADLINES,
    KEY_AGREEMENT,
    MIGRATION_YEARS,
    NOW,
    PROFILES,
    SIGNATURES,
    base64UrlLength,
    handshakeAuthBytes,
    initialWindow,
    jwtLength,
    mosca,
    triage,
    triageProfile,
} from './model';
import { buildMigrationMap } from './map';
import { SOURCES } from './sources';
import { walkNodes } from '../drilldown/model';

describe('Mosca’s inequality', () => {
    it('exposes data exactly when X + Y > Z', () => {
        for (const x of [1, 5, 10, 25]) {
            for (const y of MIGRATION_YEARS) {
                for (const crqcYear of CRQC_YEARS) {
                    const result = mosca({ secrecyYears: x, migrationYears: y, crqcYear });
                    expect(result.atRisk).toBe(x + y > crqcYear - NOW);
                    expect(result.exposedYears).toBe(Math.max(0, x + y - (crqcYear - NOW)));
                }
            }
        }
    });

    it('gives the latest safe start year', () => {
        const result = mosca({ secrecyYears: 10, migrationYears: 5, crqcYear: 2035 });
        expect(result.latestStart).toBe(2020);
        expect(result.exposedYears).toBe(6);
        // Starting in that year would have left nothing exposed.
        expect(result.latestStart + 5 + 10).toBe(2035);
    });

    it('tracks traffic recorded in each year of the migration', () => {
        const result = mosca({ secrecyYears: 5, migrationYears: 3, crqcYear: 2032 });
        expect(result.recordings.map((r) => r.recorded)).toEqual([2026, 2027, 2028, 2029]);
        expect(result.recordings.map((r) => r.exposedYears)).toEqual([0, 0, 1, 2]);
    });
});

describe('triage', () => {
    const inputs = { crqcYear: 2032, migrationYears: 4 };
    const kex = (years) => ({ id: 'k', name: 'TLS', algorithm: 'X25519', kind: 'kex', years });
    const sig = (years) => ({ id: 's', name: 'Signing', algorithm: 'ECDSA P-256', kind: 'sig', years });

    it('ranks key exchange by how long the recorded data stays secret', () => {
        expect(triage(kex(10), inputs).priority).toBe(1); // 2026 + 10 > 2032
        expect(triage(kex(5), inputs).priority).toBe(2); // 2030 + 5 > 2032
        expect(triage(kex(1), inputs).priority).toBe(3); // 2030 + 1 < 2032
    });

    it('ranks signatures by how long the key is trusted', () => {
        expect(triage(sig(15), inputs).priority).toBe(1);
        expect(triage(sig(1), inputs).priority).toBe(3);
        expect(triage(sig(1), { crqcYear: 2029, migrationYears: 4 }).priority).toBe(2);
    });

    it('never asks for a symmetric cipher to be replaced', () => {
        const row = triage({ id: 'a', name: 'Disk', algorithm: 'AES-256-GCM', kind: 'sym', years: 30 }, inputs);
        expect(row.priority).toBe(4);
        expect(row.replacement).toBe('None needed');
    });

    it('never lowers a priority when the quantum computer arrives sooner', () => {
        for (const profile of PROFILES) {
            for (const asset of profile.assets) {
                let previous = 0;
                for (const crqcYear of CRQC_YEARS) {
                    const { priority } = triage(asset, { crqcYear, migrationYears: 4 });
                    expect(priority).toBeGreaterThanOrEqual(previous);
                    previous = priority;
                }
            }
        }
    });

    it('sorts a profile by priority and counts every asset once', () => {
        for (const profile of PROFILES) {
            const result = triageProfile(profile.id, inputs);
            const priorities = result.rows.map((row) => row.priority);
            expect(priorities).toEqual([...priorities].sort((a, b) => a - b));
            const total = Object.values(result.counts).reduce((a, b) => a + b, 0);
            expect(total).toBe(profile.assets.length);
        }
        expect(() => triageProfile('nope', inputs)).toThrow(/Unknown system profile/);
    });

    it('puts the health profile’s 25-year records first', () => {
        const result = triageProfile('health', inputs);
        expect(result.rows[0].threat).toBe('harvest');
        expect(result.rows[0].priority).toBe(1);
        expect(result.longestSecrecy).toBe(25);
    });
});

describe('byte counts', () => {
    const byName = (rows, name) => rows.find((row) => row.name === name);

    it('derives the hybrid key shares from FIPS 203 sizes (RFC 10024: 1216 and 1120)', () => {
        const hybrid = byName(KEY_AGREEMENT, 'X25519MLKEM768');
        expect([hybrid.client, hybrid.server]).toEqual([1216, 1120]);
    });

    it('matches OpenSSL 3.5 for every post-quantum size it can produce', () => {
        const message = Buffer.from('atlas');
        for (const [name, nodeName] of [
            ['ML-DSA-44', 'ml-dsa-44'],
            ['ML-DSA-65', 'ml-dsa-65'],
            ['ML-DSA-87', 'ml-dsa-87'],
            ['SLH-DSA-128f', 'slh-dsa-sha2-128f'],
        ]) {
            const { privateKey } = crypto.generateKeyPairSync(nodeName);
            expect(crypto.sign(null, message, privateKey).length).toBe(byName(SIGNATURES, name).signature);
        }
        const kem = crypto.generateKeyPairSync('ml-kem-768');
        expect(crypto.encapsulate(kem.publicKey).ciphertext.length).toBe(
            byName(KEY_AGREEMENT, 'ML-KEM-768').server
        );
        const x = crypto.generateKeyPairSync('x25519');
        expect(x.publicKey.export({ format: 'der', type: 'spki' }).length - 12).toBe(
            byName(KEY_AGREEMENT, 'X25519').client
        );
    });

    it('adds 17,144 bytes of ML-DSA-44 to a handshake, past the initial window', () => {
        expect(handshakeAuthBytes('ML-DSA-44')).toBe(17144);
        expect(initialWindow()).toBe(14600);
        expect(handshakeAuthBytes('ML-DSA-44')).toBeGreaterThan(initialWindow());
        expect(handshakeAuthBytes('ECDSA P-256')).toBeLessThan(1000);
    });

    it('encodes signatures as unpadded base64url', () => {
        expect(base64UrlLength(64)).toBe(86);
        expect(base64UrlLength(2420)).toBe(Buffer.alloc(2420).toString('base64url').length);
        expect(base64UrlLength(3309)).toBe(Buffer.alloc(3309).toString('base64url').length);
    });

    it('keeps an ML-DSA-44 token inside one cookie and pushes ML-DSA-65 past it', () => {
        expect(jwtLength('ECDSA P-256').total).toBeLessThan(400);
        expect(jwtLength('ML-DSA-44').fitsCookie).toBe(true);
        expect(jwtLength('ML-DSA-65').total).toBeGreaterThan(COOKIE_LIMIT);
        expect(jwtLength('ML-DSA-65').fitsCookie).toBe(false);
    });
});

describe('migration map', () => {
    const { root } = buildMigrationMap({ profile: 'saas', crqcYear: 2032, migrationYears: 4 });
    const nodes = walkNodes(root).map(([node]) => node);

    it('has seven phases and a live panel of each kind', () => {
        expect(root.children.map((child) => child.id)).toEqual([
            'threat',
            'inventory',
            'transit',
            'rest',
            'signatures',
            'agility',
            'deadlines',
        ]);
        const kinds = new Set(nodes.filter((node) => node.stage).map((node) => node.stage.kind));
        expect([...kinds].sort()).toEqual(['bytes', 'commands', 'deadlines', 'inventory', 'mosca']);
    });

    it('reports the same counts on the root as the inventory holds', () => {
        const result = triageProfile('saas', { crqcYear: 2032, migrationYears: 4 });
        const metric = (label) => root.metrics.find((item) => item.label === label).value;
        expect(metric('exposed today')).toBe(result.counts[1]);
        expect(metric('exposed during migration')).toBe(result.counts[2]);
        expect(metric('no change needed')).toBe(result.counts[4]);
    });

    it('changes its numbers with the inputs', () => {
        const later = buildMigrationMap({ profile: 'saas', crqcYear: 2040, migrationYears: 1 });
        expect(later.root.metrics).not.toEqual(root.metrics);
        expect(later.root.detail).toContain('2040');
    });

    it('cites a known source for every deadline row and uses every source', () => {
        for (const row of DEADLINES) expect(SOURCES[row.ref]).toBeDefined();
        const cited = new Set(
            nodes.flatMap((node) => [...node.sourceRefs, ...(node.caveat?.sourceRefs ?? [])].map((ref) => ref.key))
        );
        for (const key of Object.keys(SOURCES)) expect(cited.has(key), `${key} is never cited`).toBe(true);
    });

    it('keeps dashes out of its copy and rail titles short', () => {
        for (const node of nodes) {
            expect(`${node.title} ${node.summary} ${node.detail ?? ''}`).not.toMatch(/[—–]/);
            if (node !== root) expect(node.title.length).toBeLessThanOrEqual(12);
        }
    });

    it('rejects inputs outside the offered choices', () => {
        expect(() => buildMigrationMap({ profile: 'saas', crqcYear: 2028, migrationYears: 4 })).toThrow(/year/);
        expect(() => buildMigrationMap({ profile: 'saas', crqcYear: 2032, migrationYears: 6 })).toThrow(/Migration/);
        expect(() => buildMigrationMap({ profile: 'x', crqcYear: 2032, migrationYears: 4 })).toThrow(/profile/);
    });
});
