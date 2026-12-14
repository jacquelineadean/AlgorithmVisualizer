// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { LEAVES, LEN, SLH_DSA_SETS, buildKey, slhDsaSizes } from './model';
import { PROVENANCE, SOURCES } from './sources';
import { ACTS, DEFAULTS, buildHashsigTrace } from './trace';
import hashsig from './index';

const num = (value) => value.toLocaleString('en-US');
const stepOf = (trace, id) => trace.steps.find((step) => step.id === id);

describe('buildHashsigTrace', () => {
    const trace = buildHashsigTrace(DEFAULTS);

    it('walks 15 steps through the three acts in order', () => {
        expect(trace.steps.map((step) => step.id)).toEqual([
            'hash-chain',
            'keygen',
            'digits',
            'sign',
            'verify-ots',
            'checksum',
            'one-time',
            'merkle-tree',
            'auth-path',
            'verify-root',
            'state',
            'fors',
            'hypertree',
            'randomized-leaf',
            'parameters',
        ]);
        const actIds = ACTS.map((act) => act.id);
        const order = trace.steps.map((step) => actIds.indexOf(step.act));
        expect(order).not.toContain(-1);
        expect(order).toEqual([...order].sort((a, b) => a - b));
        expect(new Set(order).size).toBe(ACTS.length);
    });

    it('reproduces the default worked example for "PQC"', () => {
        const { artifacts } = trace;
        expect(artifacts.prefix).toBe('1e16ce79');
        expect(artifacts.allDigits).toEqual([1, 14, 1, 6, 12, 14, 7, 9, 3, 8]);
        expect(artifacts.checksum).toBe(56);
        expect(artifacts.chains).toHaveLength(LEN);
        expect(artifacts.signatureValues).toEqual(
            artifacts.chains.map((values, j) => values[artifacts.allDigits[j]])
        );
        expect(artifacts.verifyEnds).toEqual(artifacts.publicEnds);
        expect(artifacts.tree.root).toBe(buildKey(DEFAULTS.seed).root);
        expect(stepOf(trace, 'digits').explanation).toContain('1e16ce79');
        expect(stepOf(trace, 'digits').explanation).toContain('totals 56');
    });

    it('verifies the signature for every leaf', () => {
        for (let leaf = 0; leaf < LEAVES; leaf++) {
            const { artifacts, steps } = buildHashsigTrace({ ...DEFAULTS, leaf });
            expect(artifacts.verification.ok).toBe(true);
            expect(artifacts.verification.computedRoot).toBe(artifacts.tree.root);
            expect(artifacts.path).toHaveLength(3);
            expect(artifacts.climb).toHaveLength(4);
            expect(steps.find((step) => step.id === 'verify-root').data.result).toContain('✓');
        }
    });

    it('describes the checksum when the forger toggle is off', () => {
        const step = stepOf(trace, 'checksum');
        expect(trace.artifacts.forgery).toBeNull();
        expect(step.kind).toBe('values');
        expect(step.explanation).toContain('Forger raises one digit');
    });

    it('computes the forgery for the current message when the toggle is on', () => {
        const forged = buildHashsigTrace({ ...DEFAULTS, forge: true });
        const { forgery, missing, chains, signatureValues } = forged.artifacts;
        const step = stepOf(forged, 'checksum');
        expect(forgery).toMatchObject({ index: 0, from: 1, to: 2 });
        expect(forgery.drop).toMatchObject({ chain: 9, from: 8, to: 7 });
        expect(forgery.acceptedWithoutChecksum).toBe(true);
        expect(forgery.acceptedWithChecksum).toBe(false);
        expect(missing).toBe(chains[9][7]);
        expect(step.kind).toBe('formula');
        expect(step.explanation).toContain('chain 0');
        expect(step.explanation).toContain('from 56 to 55');
        expect(step.explanation).toContain(`holds ${signatureValues[9]}`);
        expect(step.explanation).toContain(`needs ${missing}`);
        expect(step.data.result).toContain('Verifier rejects');
    });

    it('computes the two-signature exposure against a fixed second message', () => {
        const { second, allDigits } = trace.artifacts;
        expect(second.message).toBe('QUANTUM');
        second.lows.forEach((low, j) =>
            expect(low).toBe(Math.min(allDigits[j], second.allDigits[j]))
        );
        expect(second.signable).toBeGreaterThan(1);
        expect(stepOf(trace, 'one-time').explanation).toContain(num(second.signable));
        const swapped = buildHashsigTrace({ ...DEFAULTS, message: 'QUANTUM' });
        expect(swapped.artifacts.second.message).not.toBe('QUANTUM');
    });

    it('renders the FIPS 205 sizes from slhDsaSizes in the last step', () => {
        for (const set of SLH_DSA_SETS) {
            const built = buildHashsigTrace({ ...DEFAULTS, set: set.id });
            const step = built.steps[built.steps.length - 1];
            const sizes = slhDsaSizes(set);
            expect(step.id).toBe('parameters');
            expect(step.explanation).toContain(`${num(sizes.signatureBytes)} bytes`);
            expect(step.data.rows.map((row) => row.cells[8])).toEqual(
                ['7,856', '17,088', '16,224', '35,664', '29,792', '49,856']
            );
            expect(step.data.rows.filter((row) => row.mark === 'selected')).toHaveLength(1);
            expect(built.artifacts.slh.set.id).toBe(set.id);
            expect(built.artifacts.slh.sizes).toEqual(sizes);
        }
    });

    it('labels each simplification pedagogical with a modern FIPS 205 caveat', () => {
        for (const id of ['hash-chain', 'keygen', 'digits', 'merkle-tree']) {
            const step = stepOf(trace, id);
            expect(step.provenance).toBe('pedagogical');
            expect(step.caveat.provenance).toBe('modern');
            expect(step.caveat.sourceRefs.map((ref) => ref.key)).toContain('FIPS205');
        }
    });

    it('cites only known sources, and every source is used', () => {
        const used = new Set();
        for (const fixture of hashsig.gateFixtures()) {
            for (const step of buildHashsigTrace(fixture).steps) {
                const refs = [...step.sourceRefs, ...(step.caveat?.sourceRefs ?? [])];
                expect(step.sourceRefs.length).toBeGreaterThan(0);
                for (const ref of refs) {
                    expect(SOURCES[ref.key], `unknown source ${ref.key}`).toBeDefined();
                    used.add(ref.key);
                }
            }
        }
        expect([...used].sort()).toEqual(Object.keys(SOURCES).sort());
    });

    it('validates inputs', () => {
        expect(() => buildHashsigTrace({ ...DEFAULTS, message: '' })).toThrow(/1 to 32/);
        expect(() => buildHashsigTrace({ ...DEFAULTS, message: 'x'.repeat(33) })).toThrow(/1 to 32/);
        expect(() => buildHashsigTrace({ ...DEFAULTS, message: 'naïve' })).toThrow(/ASCII/);
        expect(() => buildHashsigTrace({ ...DEFAULTS, leaf: 8 })).toThrow(/Leaf index/);
        expect(() => buildHashsigTrace({ ...DEFAULTS, leaf: 1.5 })).toThrow(/Leaf index/);
        expect(() => buildHashsigTrace({ ...DEFAULTS, seed: -1 })).toThrow(/Seed/);
        expect(() => buildHashsigTrace({ ...DEFAULTS, seed: NaN })).toThrow(/Seed/);
        expect(() => buildHashsigTrace({ ...DEFAULTS, set: '512s' })).toThrow(/parameter set/);
        expect(buildHashsigTrace({ message: 'PQC', leaf: 0, seed: 0 }).steps).toHaveLength(15);
    });
});

describe('gate fixtures and copy rules', () => {
    const fixtures = hashsig.gateFixtures();

    it('provides at least 3 fixtures, one with the forger on', () => {
        expect(fixtures.length).toBeGreaterThanOrEqual(3);
        expect(fixtures.some((fixture) => fixture.forge)).toBe(true);
        expect(hashsig.id).toBe('hashsig');
    });

    it('meets the evidence gate: declared provenance and complete sources', () => {
        for (const fixture of fixtures) {
            for (const step of hashsig.buildTrace(fixture).steps) {
                expect(PROVENANCE[step.provenance], step.id).toBeDefined();
                if (step.caveat) {
                    expect(PROVENANCE[step.caveat.provenance], step.id).toBeDefined();
                    expect(step.caveat.sourceRefs.length).toBeGreaterThan(0);
                }
            }
        }
        for (const source of Object.values(hashsig.sources)) {
            for (const field of ['key', 'authors', 'title', 'venue']) {
                expect(source[field], `${source.key}.${field}`).toBeTruthy();
            }
            expect(SOURCES[source.key]).toBe(source);
            expect(source.year).toBeGreaterThan(1500);
            expect(source.url).toMatch(/^https:\/\//);
        }
    });

    it('uses no em dash or en dash in any copy', () => {
        const copy = JSON.stringify([
            ACTS,
            SOURCES,
            ...fixtures.map((fixture) => buildHashsigTrace(fixture).steps),
        ]);
        expect(copy).not.toMatch(/[\u2013\u2014]/);
    });

    it('keeps every sentence of step prose between 8 and 20 words', () => {
        for (const fixture of fixtures) {
            for (const step of buildHashsigTrace(fixture).steps) {
                for (const text of [step.explanation, step.caveat?.text].filter(Boolean)) {
                    for (const sentence of text.split(/(?<=[.?!])\s+/)) {
                        const words = sentence.trim().split(/\s+/).length;
                        expect(words, `${step.id}: "${sentence}"`).toBeGreaterThanOrEqual(8);
                        expect(words, `${step.id}: "${sentence}"`).toBeLessThanOrEqual(20);
                    }
                }
            }
        }
    });
});
