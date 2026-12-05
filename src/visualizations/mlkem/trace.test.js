import { describe, expect, it } from 'vitest';
import { ACTS, buildMlkemTrace } from './trace';
import { SOURCES } from './sources';

const base = { q: 3329, eta: 2, seed: 7, tamper: false };
const stepOf = (trace, id) => trace.steps.find((step) => step.id === id);

describe('ML-KEM trace', () => {
    const trace = buildMlkemTrace(base);

    it('walks the five acts in order with unique step ids', () => {
        const acts = [...new Set(trace.steps.map((step) => step.act))];
        expect(acts).toEqual(ACTS.map((act) => act.id));
        expect(new Set(trace.steps.map((step) => step.id)).size).toBe(trace.steps.length);
    });

    it('cites a known source on every step and caveat', () => {
        for (const step of trace.steps) {
            for (const ref of [...step.sourceRefs, ...(step.caveat?.sourceRefs ?? [])]) {
                expect(SOURCES[ref.key], `${step.id} cites ${ref.key}`).toBeDefined();
            }
        }
    });

    it('ends the honest exchange with matching keys', () => {
        expect(trace.artifacts.keysMatch).toBe(true);
        expect(stepOf(trace, 'shared').title).toBe('Both sides hold the same key');
        expect(stepOf(trace, 'reencrypt').explanation).toMatch(/equals the one she received/);
    });

    it('reports the tampered exchange as rejected with correct decryption', () => {
        const tampered = buildMlkemTrace({ ...base, tamper: true });
        expect(tampered.artifacts.wrongBits).toBe(0);
        expect(tampered.artifacts.accepted).toBe(false);
        expect(stepOf(tampered, 'shared').title).toBe('The keys differ');
        expect(stepOf(tampered, 'reencrypt').explanation).toMatch(/only this comparison exposes the change/);
    });

    it('names the real numbers of the current inputs in its prose', () => {
        const noisy = buildMlkemTrace({ q: 97, eta: 6, seed: 3, tamper: false });
        expect(stepOf(noisy, 'ring').explanation).toContain('q = 97');
        expect(stepOf(noisy, 'noise-budget').explanation).toContain('±24.25');
        expect(stepOf(trace, 'noise-budget').explanation).toContain('±832.25');
    });

    it('shows the full-size run with the FIPS 203 byte lengths', () => {
        const labels = stepOf(trace, 'real-run').data.values.map((value) => value.label);
        expect(labels).toContain('encapsulation key, 1184 bytes');
        expect(labels).toContain('ciphertext, 1088 bytes');
        expect(trace.artifacts.real.keysMatch).toBe(true);
    });

    it('rejects inputs outside the offered choices with a readable message', () => {
        expect(() => buildMlkemTrace({ ...base, q: 100 })).toThrow(/Modulus q/);
        expect(() => buildMlkemTrace({ ...base, eta: 9 })).toThrow(/Noise width/);
        expect(() => buildMlkemTrace({ ...base, seed: 0 })).toThrow(/Seed/);
    });
});
