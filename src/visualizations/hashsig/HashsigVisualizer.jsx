import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { LEAVES, SLH_DSA_SETS, getSlhDsaSet } from './model';
import { ACTS, DEFAULTS, MAX_SEED, buildHashsigTrace } from './trace';
import { SOURCES } from './sources';
import TraceInstrument from '../player/TraceInstrument';
import HashsigStage from './HashsigStage';
import './HashsigStage.css';

const fmt = (v) => String(v);

// Detail kind for this page: a plain table with optional marked rows.
// data: { caption?, columns: [string], rows: [{ cells, mark? }], result? }
function TableView({ data }) {
    return (
        <div className="math-block">
            {data.caption && <div className="math-caption">{data.caption}</div>}
            <div className="hs-table-wrap">
                <table className="sqmul-table hs-table">
                    <thead>
                        <tr>
                            {data.columns.map((column) => (
                                <th key={column}>{column}</th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {data.rows.map((row, i) => (
                            <tr key={i} className={row.mark ? `is-${row.mark}` : undefined}>
                                {row.cells.map((cell, j) => (
                                    <td key={j}>{fmt(cell)}</td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            {data.result != null && <div className="math-line result">{data.result}</div>}
        </div>
    );
}

// Deep-link params, validated with fallback to the defaults.
const readInitial = (sp) => {
    const message = sp.get('m');
    const leaf = sp.get('leaf') ?? '';
    const seed = sp.get('seed') ?? '';
    const forge = sp.get('forge');
    const set = sp.get('set');
    return {
        message: message && /^[\x20-\x7E]{1,32}$/.test(message) ? message : DEFAULTS.message,
        leaf: /^[0-7]$/.test(leaf) ? leaf : fmt(DEFAULTS.leaf),
        seed: /^\d{1,4}$/.test(seed) ? fmt(Number(seed)) : fmt(DEFAULTS.seed),
        forge: forge === '1' || forge === '0' ? forge === '1' : DEFAULTS.forge,
        set: set && getSlhDsaSet(set) ? set : DEFAULTS.set,
    };
};

export default function HashsigVisualizer() {
    const [searchParams] = useSearchParams();
    const [initial] = useState(() => readInitial(searchParams));
    const [message, setMessage] = useState(initial.message);
    const [leafStr, setLeafStr] = useState(initial.leaf);
    const [seedStr, setSeedStr] = useState(initial.seed);
    const [forge, setForge] = useState(initial.forge);
    const [set, setSet] = useState(initial.set);

    const built = useMemo(() => {
        try {
            const seed = /^\d+$/.test(seedStr) ? Number(seedStr) : NaN;
            return {
                trace: buildHashsigTrace({ message, leaf: Number(leafStr), seed, forge, set }),
            };
        } catch (error) {
            return { error: error.message };
        }
    }, [message, leafStr, seedStr, forge, set]);

    const controls = (
        <>
            <label className="control">
                <span className="control-label">Message</span>
                <input
                    type="text"
                    className="hs-message"
                    value={message}
                    maxLength={32}
                    onChange={(event) => setMessage(event.target.value)}
                    placeholder={DEFAULTS.message}
                />
            </label>
            <label className="control">
                <span className="control-label">Leaf index</span>
                <select value={leafStr} onChange={(event) => setLeafStr(event.target.value)}>
                    {Array.from({ length: LEAVES }, (_, leaf) => (
                        <option key={leaf} value={fmt(leaf)}>
                            {leaf}
                        </option>
                    ))}
                </select>
            </label>
            <label className="control">
                <span className="control-label">Seed</span>
                <input
                    type="number"
                    min="0"
                    max={MAX_SEED}
                    step="1"
                    value={seedStr}
                    onChange={(event) => setSeedStr(event.target.value)}
                />
            </label>
            <label className="control">
                <span className="control-label">SLH-DSA set</span>
                <select value={set} onChange={(event) => setSet(event.target.value)}>
                    {SLH_DSA_SETS.map((entry) => (
                        <option key={entry.id} value={entry.id}>
                            {entry.id}
                        </option>
                    ))}
                </select>
            </label>
            <button
                type="button"
                className="pill-button secondary"
                aria-pressed={forge}
                onClick={() => setForge((prev) => !prev)}
            >
                Forger raises one digit: {forge ? 'on' : 'off'}
            </button>
        </>
    );

    return (
        <TraceInstrument
            trace={built.trace}
            error={built.error}
            sources={SOURCES}
            acts={ACTS}
            controls={controls}
            renderStage={(ctx) => <HashsigStage {...ctx} />}
            detailKinds={{ table: TableView }}
            urlParams={{ m: message, leaf: leafStr, seed: seedStr, forge: forge ? '1' : '0', set }}
            playIntervalMs={3400}
        />
    );
}
