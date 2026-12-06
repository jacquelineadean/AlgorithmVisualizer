import { describe, expect, it } from 'vitest';
import { GROUPS, SIGNATURES, TRANSPORTS } from './model';
import { SOURCES } from './sources';
import { ACTS, DEFAULT_SENDERS, buildPqtlsTrace } from './trace';

const DEFAULT = { group: 'X25519MLKEM768', signature: 'ecdsa-p256', transport: 'tcp' };

const everyInput = () => {
    const inputs = [];
    for (const group of Object.keys(GROUPS)) {
        for (const signature of Object.keys(SIGNATURES)) {
            for (const transport of Object.keys(TRANSPORTS)) {
                inputs.push({ group, signature, transport });
            }
        }
    }
    return inputs;
};

const stepById = (inputs, id) => buildPqtlsTrace(inputs).steps.find((step) => step.id === id);

// Every string a reader can see in a step.
const stepStrings = (step) => {
    const strings = [step.title, step.explanation];
    if (step.caveat) strings.push(step.caveat.text);
    const walk = (value) => {
        if (typeof value === 'string') strings.push(value);
        else if (Array.isArray(value)) value.forEach(walk);
        else if (value && typeof value === 'object') Object.values(value).forEach(walk);
    };
    walk(step.data);
    return strings;
};

describe('buildPqtlsTrace', () => {
    it('reproduces the default worked example (X25519MLKEM768, ECDSA P-256, TCP)', () => {
        const { artifacts } = buildPqtlsTrace(DEFAULT);
        expect(artifacts.keyShare.client).toBe(1216);
        expect(artifacts.keyShare.server).toBe(1120);
        expect(artifacts.clientHello.bytes).toBe(1516);
        expect(artifacts.clientHello.packets).toBe(2);
        expect(artifacts.secret.bytes).toBe(64);
        expect(artifacts.auth.bytes).toBe(562);
        expect(artifacts.flight.bytes).toBe(3777);
        expect(artifacts.budget.fits).toBe(true);
        expect(artifacts.recordNow.sessionKeysRecovered).toBe(false);
    });

    it('walks 13 steps in a fixed order for every input', () => {
        const ids = buildPqtlsTrace(DEFAULT).steps.map((step) => step.id);
        expect(ids).toEqual([
            'client-hello',
            'server-selects',
            'server-hello',
            'component-secrets',
            'concatenate',
            'key-schedule',
            'one-unbroken',
            'certificate',
            'flight-budget',
            'record-now',
            'live-impersonation',
            'migration-order',
            'try-it',
        ]);
        for (const inputs of everyInput()) {
            expect(buildPqtlsTrace(inputs).steps.map((step) => step.id)).toEqual(ids);
        }
    });

    it('assigns every step to a declared act and uses all acts', () => {
        const actIds = new Set(ACTS.map((act) => act.id));
        const { steps } = buildPqtlsTrace(DEFAULT);
        for (const step of steps) {
            expect(actIds.has(step.act)).toBe(true);
        }
        expect(new Set(steps.map((step) => step.act)).size).toBe(ACTS.length);
    });

    it('templates the current numbers into the explanations', () => {
        expect(stepById(DEFAULT, 'client-hello').explanation).toMatch(/1,516-byte ClientHello in 2 TCP segments/);
        expect(stepById(DEFAULT, 'client-hello').explanation).toMatch(/X25519MLKEM768 \(0x11EC\)/);
        expect(stepById(DEFAULT, 'server-hello').explanation).toMatch(/1,120-byte key_share/);
        expect(stepById(DEFAULT, 'concatenate').data.lines[0]).toBe(
            'shared_secret = ML-KEM-768 secret ‖ X25519 secret'
        );

        const mldsa = { ...DEFAULT, signature: 'ml-dsa-44' };
        expect(stepById(mldsa, 'certificate').explanation).toMatch(/6 × 2,420 \+ 2 × 1,312 = 17,144/);
        expect(stepById(mldsa, 'flight-budget').explanation).toMatch(/overflows the 14,600-byte TCP initial window/);
        expect(stepById(mldsa, 'flight-budget').explanation).toMatch(/adds 1 round trip\./);

        const quic = { ...DEFAULT, transport: 'quic' };
        expect(stepById(quic, 'client-hello').explanation).toMatch(/2 Initial datagrams/);
        expect(stepById(quic, 'flight-budget').explanation).toMatch(/3 × 2,400 = 7,200 bytes/);
    });

    it('orders the secret per group', () => {
        const line = (group) => stepById({ ...DEFAULT, group }, 'concatenate').data.lines[0];
        expect(line('SecP256r1MLKEM768')).toBe('shared_secret = P-256 secret ‖ ML-KEM-768 secret');
        expect(line('SecP384r1MLKEM1024')).toBe('shared_secret = P-384 secret ‖ ML-KEM-1024 secret');
        expect(line('X25519')).toBe('shared_secret = X25519 secret');
        expect(line('MLKEM768')).toBe('shared_secret = ML-KEM-768 secret');
    });

    it('states the server key check and alert for hybrid groups only', () => {
        expect(stepById(DEFAULT, 'server-selects').explanation).toMatch(/illegal_parameter/);
        expect(stepById({ ...DEFAULT, group: 'X25519' }, 'server-selects').explanation).not.toMatch(
            /illegal_parameter/
        );
    });

    it('gives the recording adversary X25519 sessions and no hybrid or ML-KEM sessions', () => {
        const classical = stepById({ ...DEFAULT, group: 'X25519' }, 'record-now');
        expect(classical.explanation).toMatch(/decrypts this recorded session in full/);
        expect(classical.data.values.at(-1)).toEqual({ label: 'session keys', value: 'recovered' });

        for (const group of ['X25519MLKEM768', 'SecP256r1MLKEM768', 'SecP384r1MLKEM1024', 'MLKEM768']) {
            const step = stepById({ ...DEFAULT, group }, 'record-now');
            expect(step.explanation, group).toMatch(/cannot decrypt this recorded session/);
            expect(step.data.values.at(-1), group).toEqual({ label: 'session keys', value: 'safe' });
        }
    });

    it('ties live impersonation to a quantum computer during the handshake', () => {
        expect(stepById(DEFAULT, 'live-impersonation').explanation).toMatch(
            /only if a quantum computer exists when the handshake happens/
        );
        expect(
            stepById({ ...DEFAULT, signature: 'ml-dsa-65' }, 'live-impersonation').explanation
        ).toMatch(/does not break ML-DSA-65/);
    });

    it('marks FN-DSA-512 as not yet standardized', () => {
        const step = stepById({ ...DEFAULT, signature: 'fn-dsa-512' }, 'certificate');
        expect(step.caveat.provenance).toBe('modern');
        expect(step.caveat.text).toMatch(/no published standard yet/);
    });

    it('ends on a modern step that lists commands to run', () => {
        const step = buildPqtlsTrace(DEFAULT).steps.at(-1);
        expect(step.id).toBe('try-it');
        expect(step.provenance).toBe('modern');
        expect(step.kind).toBe('formula');
        expect(step.data.lines).toEqual(
            expect.arrayContaining([
                'openssl s_client -connect example.com:443 -groups X25519MLKEM768',
                'openssl list -kem-algorithms',
                'curl -v --curves X25519MLKEM768 https://example.com',
            ])
        );
        expect(DEFAULT_SENDERS.map((sender) => `${sender.name} ${sender.version}`)).toEqual([
            'Chrome 131',
            'Firefox 132',
            'Safari 26',
            'OpenSSL 3.5.0',
            'Go 1.24',
        ]);
    });

    it('cites resolvable sources on every step, and uses every source somewhere', () => {
        const cited = new Set();
        for (const inputs of everyInput()) {
            for (const step of buildPqtlsTrace(inputs).steps) {
                const refs = [...step.sourceRefs, ...(step.caveat?.sourceRefs ?? [])];
                expect(step.sourceRefs.length, step.id).toBeGreaterThan(0);
                for (const ref of refs) {
                    expect(SOURCES[ref.key], `${step.id} cites ${ref.key}`).toBeDefined();
                    cited.add(ref.key);
                }
            }
        }
        expect([...cited].sort()).toEqual(Object.keys(SOURCES).sort());
    });

    it('uses only built-in detail kinds with well-formed data', () => {
        for (const inputs of everyInput()) {
            for (const step of buildPqtlsTrace(inputs).steps) {
                expect(['values', 'formula'], step.id).toContain(step.kind);
                if (step.kind === 'values') {
                    const labels = step.data.values.map((item) => item.label);
                    expect(new Set(labels).size, `${step.id} labels are unique`).toBe(labels.length);
                } else {
                    expect(step.data.lines.length, step.id).toBeGreaterThan(0);
                }
            }
        }
    });

    it('writes no em dash or en dash anywhere a reader can see', () => {
        const dash = new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}]`);
        for (const act of ACTS) expect(act.name).not.toMatch(dash);
        for (const inputs of everyInput()) {
            for (const step of buildPqtlsTrace(inputs).steps) {
                for (const text of stepStrings(step)) {
                    expect(text, `${step.id}: ${text}`).not.toMatch(dash);
                }
            }
        }
        for (const source of Object.values(SOURCES)) {
            expect(`${source.title} ${source.venue} ${source.authors}`).not.toMatch(dash);
        }
    });

    it('validates inputs', () => {
        expect(() => buildPqtlsTrace({ ...DEFAULT, group: 'Kyber768' })).toThrow(/key exchange group/);
        expect(() => buildPqtlsTrace({ ...DEFAULT, signature: 'ed25519' })).toThrow(/signature algorithm/);
        expect(() => buildPqtlsTrace({ ...DEFAULT, transport: 'udp' })).toThrow(/transport/);
    });
});
