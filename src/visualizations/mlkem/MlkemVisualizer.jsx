import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ETAS, MODULI } from './model';
import { ACTS, buildMlkemTrace } from './trace';
import { SOURCES } from './sources';
import TraceInstrument from '../player/TraceInstrument';
import MlkemStage from './MlkemStage';

// Deep-link params, validated, with fallback to the defaults.
const readInitial = (sp) => {
    const q = Number(sp.get('q'));
    const eta = Number(sp.get('eta'));
    const seed = Number.parseInt(sp.get('seed') ?? '', 10);
    return {
        q: MODULI.includes(q) ? q : 3329,
        eta: ETAS.includes(eta) ? eta : 2,
        seed: Number.isInteger(seed) && seed >= 1 && seed <= 9999 ? String(seed) : '7',
        tamper: sp.get('tamper') === '1',
    };
};

// Custom detail kind: a table whose rows are numbers (noise terms, byte
// lengths) or short sentences (the usage rules).
function TableView({ data }) {
    const prose = data.columns.length === 2;
    return (
        <div className="math-block">
            {data.caption && <div className="math-caption">{data.caption}</div>}
            <table className={`sqmul-table mk-table${prose ? ' prose' : ''}`}>
                <thead>
                    <tr>
                        {data.columns.map((column) => (
                            <th key={column}>{column}</th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {data.rows.map((row, i) => (
                        <tr key={i}>
                            {row.map((cell, j) => (
                                <td key={j}>{cell}</td>
                            ))}
                        </tr>
                    ))}
                </tbody>
            </table>
            {data.result != null && <div className="math-line result">{data.result}</div>}
        </div>
    );
}

export default function MlkemVisualizer() {
    const [searchParams] = useSearchParams();
    const [initial] = useState(() => readInitial(searchParams));
    const [q, setQ] = useState(initial.q);
    const [eta, setEta] = useState(initial.eta);
    const [seedStr, setSeedStr] = useState(initial.seed);
    const [tamper, setTamper] = useState(initial.tamper);

    const built = useMemo(() => {
        try {
            return { trace: buildMlkemTrace({ q, eta, seed: Number(seedStr), tamper }) };
        } catch (error) {
            return { error: error.message };
        }
    }, [q, eta, seedStr, tamper]);

    const controls = (
        <>
            <label className="control">
                <span className="control-label">Modulus q</span>
                <select value={q} onChange={(event) => setQ(Number(event.target.value))}>
                    {MODULI.map((value) => (
                        <option key={value} value={value}>
                            {value === 3329 ? '3329 (FIPS 203)' : value}
                        </option>
                    ))}
                </select>
            </label>
            <label className="control">
                <span className="control-label">Noise width (eta)</span>
                <select value={eta} onChange={(event) => setEta(Number(event.target.value))}>
                    {ETAS.map((value) => (
                        <option key={value} value={value}>
                            {value}
                        </option>
                    ))}
                </select>
            </label>
            <label className="control">
                <span className="control-label">Ciphertext in transit</span>
                <select value={tamper ? '1' : '0'} onChange={(event) => setTamper(event.target.value === '1')}>
                    <option value="0">delivered unchanged</option>
                    <option value="1">one value changed</option>
                </select>
            </label>
            <label className="control">
                <span className="control-label">Seed</span>
                <input
                    type="number"
                    min="1"
                    max="9999"
                    value={seedStr}
                    onChange={(event) => setSeedStr(event.target.value)}
                />
            </label>
            <button
                type="button"
                className="pill-button secondary"
                onClick={() => setSeedStr(String(1 + Math.floor(Math.random() * 9999)))}
            >
                New keys
            </button>
            <p className="control-note">
                Try q = 97 with η = 4 or 6 to watch the noise cross the decision line. At q = 3329 and η = 2
                the exchange never fails.
            </p>
        </>
    );

    return (
        <TraceInstrument
            trace={built.trace}
            error={built.error}
            sources={SOURCES}
            acts={ACTS}
            controls={controls}
            renderStage={(ctx) => <MlkemStage {...ctx} />}
            detailKinds={{ table: TableView }}
            urlParams={{ q, eta, seed: seedStr, tamper: tamper ? 1 : 0 }}
            playIntervalMs={3600}
            evidenceIntro="Every step above cites at least one of these sources, and the test suite fails otherwise. Provenance classes:"
        />
    );
}
