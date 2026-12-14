import { describe, expect, it } from 'vitest';
import { PROVENANCE } from '../provenance';
import { LOW_BOUND, Z_BOUND, acceptanceProbability } from './model';
import { SOURCES } from './sources';
import { ACTS, DEFAULTS, LEAK_SAMPLES, buildMldsaTrace } from './trace';
import definition from './index';

const SKIPPED = { ...DEFAULTS, skipRejection: true };
const FIRST_TRY = { message: 'Fiat-Shamir with aborts', keySeed: 1, signSeed: 2, skipRejection: false };
const BAD_HASH = { message: 'Fiat-Shamir with aborts', keySeed: 1, signSeed: 31, skipRejection: true };
const LONG_LOOP = { message: 'sign me', keySeed: 1, signSeed: 3, skipRejection: false };
const ALL = [DEFAULTS, SKIPPED, FIRST_TRY, BAD_HASH, LONG_LOOP];

const stepOf = (trace, id) => trace.steps.find((step) => step.id === id);

// En dash and em dash, written as escapes so this file holds neither.
const DASHES = new RegExp('[\\u2013\\u2014]');

describe('buildMldsaTrace, default inputs ("PQC", key seed 3, signing seed 22)', () => {
    const trace = buildMldsaTrace(DEFAULTS);
    const { artifacts } = trace;

    it('runs three attempts: check 1 fails, check 2 fails, then acceptance', () => {
        expect(artifacts.attempts.map((attempt) => attempt.failed)).toEqual(['z', 'low', null]);
        expect(artifacts.attempts.map((attempt) => attempt.zNorm)).toEqual([61, 58, 56]);
        expect(artifacts.attempts.map((attempt) => attempt.lowNorm)).toEqual([191, 205, 199]);
        expect(artifacts.releasedKappa).toBe(3);
        expect(artifacts.verification.ok).toBe(true);
    });

    it('records y, w1, c, z, both norms and the failed check for every attempt', () => {
        for (const attempt of artifacts.attempts) {
            expect(attempt.y.flat()).toHaveLength(16);
            expect(attempt.z.flat()).toHaveLength(16);
            expect(attempt.w1.flat()).toHaveLength(16);
            expect(attempt.c.filter((value) => value !== 0)).toHaveLength(2);
            expect(attempt.zOk).toBe(attempt.zNorm < Z_BOUND);
            expect(attempt.lowOk).toBe(attempt.lowNorm < LOW_BOUND);
            expect(attempt.accepted).toBe(attempt.failed === null);
        }
    });

    it('templates the real numbers into the explanations', () => {
        expect(stepOf(trace, 'check-z').explanation).toContain('the largest |z| is 61');
        expect(stepOf(trace, 'check-z').explanation).toContain('fails check 1');
        expect(stepOf(trace, 'check-low').explanation).toContain('the largest |r0| is 191');
        expect(stepOf(trace, 'abort-loop').explanation).toContain('the loop ran 3 times');
        expect(stepOf(trace, 'abort-loop').explanation).toContain('probability 0.218');
        expect(stepOf(trace, 'verdict').title).toBe('Accept the signature');
        expect(stepOf(trace, 'verdict').explanation).toContain('"PQC"');
    });

    it('lists every attempt in the abort-loop table', () => {
        const { rows, notes } = stepOf(trace, 'abort-loop').data;
        expect(rows.map((row) => row.cells[0])).toEqual([1, 2, 3]);
        expect(rows.map((row) => row.tone)).toEqual(['fail', 'fail', 'pass']);
        expect(notes[0]).toContain('(119/128)^16');
        expect(notes[0]).toContain('(3256/3329)^16');
    });

    it('shows the computed acceptance probability', () => {
        expect(artifacts.acceptance).toEqual(acceptanceProbability());
        expect(artifacts.acceptance.p).toBeCloseTo(0.2184, 3);
    });

    it('runs the leak experiment on a nonzero coefficient of c·s1', () => {
        const { leak } = artifacts;
        expect(leak.shift).toBe(4);
        expect(leak.samples).toBe(LEAK_SAMPLES);
        expect([leak.unrejected.min, leak.unrejected.max]).toEqual([-59, 68]);
        expect([leak.accepted.min, leak.accepted.max]).toEqual([-59, 59]);
        expect(leak.recoveredShift).toBe(4);
        expect(stepOf(trace, 'leak-without').explanation).toContain('(min + max − 1)/2 = 4');
    });

    it('computes the FIPS 204 size table', () => {
        expect(artifacts.fullSize.map((set) => [set.publicKey, set.signature, set.privateKey])).toEqual([
            [1312, 2420, 2560],
            [1952, 3309, 4032],
            [2592, 4627, 4896],
        ]);
        const cells = stepOf(trace, 'fips-sizes').data.rows.flatMap((row) => row.cells);
        for (const value of ['1,312', '2,420', '3,309', '4,627', '4,896']) expect(cells).toContain(value);
    });
});

describe('buildMldsaTrace, other inputs', () => {
    it('releases attempt 1 and reports the rejection when the step is skipped', () => {
        const trace = buildMldsaTrace(SKIPPED);
        expect(trace.artifacts.attempts).toHaveLength(1);
        expect(trace.artifacts.verification).toMatchObject({ ok: false, zOk: false });
        expect(stepOf(trace, 'abort-loop').title).toMatch(/Rejection skipped/);
        expect(stepOf(trace, 'verdict').title).toBe('Reject the signature');
    });

    it('reports a hash mismatch when a skipped check 2 breaks the high bits', () => {
        const trace = buildMldsaTrace(BAD_HASH);
        const { verification, attempts } = trace.artifacts;
        expect(attempts[0].failed).toBe('low');
        expect(verification).toMatchObject({ ok: false, zOk: true, hashOk: false });
        expect(verification.highMismatches).toBeGreaterThan(0);
        expect(stepOf(trace, 'highbits-lemma').explanation).toContain('high parts differ');
    });

    it('describes a signature accepted on the first attempt', () => {
        const trace = buildMldsaTrace(FIRST_TRY);
        expect(trace.artifacts.attempts).toHaveLength(1);
        expect(stepOf(trace, 'abort-loop').explanation).toContain('the loop ran once');
        expect(trace.artifacts.verification.ok).toBe(true);
    });

    it('keeps every attempt of a long loop', () => {
        const trace = buildMldsaTrace(LONG_LOOP);
        expect(trace.artifacts.attempts).toHaveLength(15);
        expect(stepOf(trace, 'abort-loop').data.rows).toHaveLength(15);
        expect(trace.artifacts.verification.ok).toBe(true);
    });

    it('verifies every signature made with the rejection step on', () => {
        for (let keySeed = 1; keySeed <= 8; keySeed++) {
            for (let signSeed = 1; signSeed <= 8; signSeed++) {
                const { artifacts } = buildMldsaTrace({ message: 'verify me', keySeed, signSeed });
                expect(artifacts.verification.ok).toBe(true);
                expect(artifacts.verification.highMismatches).toBe(0);
            }
        }
    });
});

describe('trace contract', () => {
    it('assigns every step to a declared act and uses all acts', () => {
        const actIds = ACTS.map((act) => act.id);
        for (const inputs of ALL) {
            const { steps } = buildMldsaTrace(inputs);
            expect(new Set(steps.map((step) => step.id)).size).toBe(steps.length);
            expect([...new Set(steps.map((step) => step.act))]).toEqual(actIds);
        }
    });

    it('cites a known source and declares a provenance class on every step and caveat', () => {
        for (const inputs of ALL) {
            for (const step of buildMldsaTrace(inputs).steps) {
                for (const item of [step, step.caveat].filter(Boolean)) {
                    expect(PROVENANCE[item.provenance], step.id).toBeDefined();
                    expect(item.sourceRefs.length, step.id).toBeGreaterThan(0);
                    for (const ref of item.sourceRefs) expect(SOURCES[ref.key], ref.key).toBeDefined();
                }
            }
        }
    });

    it('uses every source and fills every source field', () => {
        const cited = new Set(
            buildMldsaTrace(DEFAULTS).steps.flatMap((step) =>
                [...step.sourceRefs, ...(step.caveat?.sourceRefs ?? [])].map((ref) => ref.key)
            )
        );
        expect([...cited].sort()).toEqual(Object.keys(SOURCES).sort());
        for (const source of Object.values(SOURCES)) {
            for (const field of ['key', 'authors', 'title', 'venue']) expect(source[field]).toBeTruthy();
            expect(source.year).toBeGreaterThan(1500);
            expect(source.url).toMatch(/^https:\/\//);
        }
    });

    it('labels each toy simplification pedagogical with a modern FIPS 204 caveat', () => {
        const { steps } = buildMldsaTrace(DEFAULTS);
        for (const id of ['ring-parameters', 'sample-key', 'public-key', 'mask', 'challenge']) {
            const step = steps.find((candidate) => candidate.id === id);
            expect(step.provenance, id).toBe('pedagogical');
            expect(step.caveat.provenance, id).toBe('modern');
            expect(step.caveat.sourceRefs.map((ref) => ref.key), id).toContain('FIPS204');
        }
    });

    it('keeps em dashes and en dashes out of all copy', () => {
        for (const inputs of ALL) {
            expect(JSON.stringify(buildMldsaTrace(inputs).steps)).not.toMatch(DASHES);
        }
        expect(JSON.stringify([ACTS, SOURCES])).not.toMatch(DASHES);
    });

    it('registers at least three gate fixtures that all build', () => {
        const fixtures = definition.gateFixtures();
        expect(definition.id).toBe('mldsa');
        expect(fixtures.length).toBeGreaterThanOrEqual(3);
        for (const fixture of fixtures) {
            expect(definition.buildTrace(fixture).steps.length).toBeGreaterThan(0);
        }
    });
});

describe('input validation', () => {
    it('rejects bad messages with readable errors', () => {
        expect(() => buildMldsaTrace({ ...DEFAULTS, message: '' })).toThrow(/Type a message/);
        expect(() => buildMldsaTrace({ ...DEFAULTS, message: 'x'.repeat(33) })).toThrow(/32 characters/);
        expect(() => buildMldsaTrace({ ...DEFAULTS, message: 'naïve' })).toThrow(/printable ASCII/);
        expect(() => buildMldsaTrace({ ...DEFAULTS, message: 'x'.repeat(32) })).not.toThrow();
    });

    it('rejects bad seeds with readable errors', () => {
        expect(() => buildMldsaTrace({ ...DEFAULTS, keySeed: 0 })).toThrow(/key seed/);
        expect(() => buildMldsaTrace({ ...DEFAULTS, keySeed: NaN })).toThrow(/key seed/);
        expect(() => buildMldsaTrace({ ...DEFAULTS, signSeed: 10000 })).toThrow(/signing seed/);
        expect(() => buildMldsaTrace({ ...DEFAULTS, signSeed: 1.5 })).toThrow(/signing seed/);
    });
});
