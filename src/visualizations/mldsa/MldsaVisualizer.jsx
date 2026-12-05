import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ACTS, DEFAULTS, MESSAGE_PATTERN, SEED_MAX, buildMldsaTrace } from './trace';
import { SOURCES } from './sources';
import TraceInstrument from '../player/TraceInstrument';
import MldsaStage from './MldsaStage';

// ML-DSA detail kind: a plain table, used for the attempt list and for the
// FIPS 204 parameter sets.
function TableView({ data }) {
    return (
        <div className="math-block">
            <div className="math-caption">{data.caption}</div>
            <table className="mldsa-table">
                <thead>
                    <tr>
                        {data.columns.map((column, i) => (
                            <th key={i} scope="col">
                                {column}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {data.rows.map((row, i) => (
                        <tr key={i} className={row.tone}>
                            {row.cells.map((cell, j) => (
                                <td key={j}>{String(cell)}</td>
                            ))}
                        </tr>
                    ))}
                </tbody>
            </table>
            {data.notes.map((note) => (
                <div className="math-line" key={note}>
                    {note}
                </div>
            ))}
        </div>
    );
}

// Deep-link params, validated with a fallback to the defaults.
const readSeed = (sp, key, fallback) => {
    const raw = sp.get(key) ?? '';
    const valid = /^\d{1,4}$/.test(raw) && Number(raw) >= 1 && Number(raw) <= SEED_MAX;
    return valid ? String(Number(raw)) : String(fallback);
};

const readInitial = (sp) => ({
    message: MESSAGE_PATTERN.test(sp.get('m') ?? '') ? sp.get('m') : DEFAULTS.message,
    keySeed: readSeed(sp, 'key', DEFAULTS.keySeed),
    signSeed: readSeed(sp, 'sign', DEFAULTS.signSeed),
    skip: sp.get('skip') === '1',
});

const toSeed = (text) => (/^\d+$/.test(text) ? Number(text) : NaN);
const nextSeed = (text) => String(((toSeed(text) || 0) % SEED_MAX) + 1);

export default function MldsaVisualizer() {
    const [searchParams] = useSearchParams();
    const [initial] = useState(() => readInitial(searchParams));
    const [message, setMessage] = useState(initial.message);
    const [keySeed, setKeySeed] = useState(initial.keySeed);
    const [signSeed, setSignSeed] = useState(initial.signSeed);
    const [skip, setSkip] = useState(initial.skip);

    const built = useMemo(() => {
        try {
            return {
                trace: buildMldsaTrace({
                    message,
                    keySeed: toSeed(keySeed),
                    signSeed: toSeed(signSeed),
                    skipRejection: skip,
                }),
            };
        } catch (error) {
            return { error: error.message };
        }
    }, [message, keySeed, signSeed, skip]);

    const controls = (
        <>
            <label className="control">
                <span className="control-label">Message</span>
                <input
                    type="text"
                    className="mldsa-message"
                    value={message}
                    maxLength={32}
                    onChange={(event) => setMessage(event.target.value)}
                    placeholder={DEFAULTS.message}
                />
            </label>
            <label className="control">
                <span className="control-label">Key seed</span>
                <input
                    type="number"
                    className="mldsa-seed"
                    min="1"
                    max={SEED_MAX}
                    value={keySeed}
                    onChange={(event) => setKeySeed(event.target.value)}
                />
            </label>
            <label className="control">
                <span className="control-label">Signing seed</span>
                <input
                    type="number"
                    className="mldsa-seed"
                    min="1"
                    max={SEED_MAX}
                    value={signSeed}
                    onChange={(event) => setSignSeed(event.target.value)}
                />
            </label>
            <button
                type="button"
                className="pill-button secondary"
                onClick={() => setSignSeed((prev) => nextSeed(prev))}
            >
                Sign again
            </button>
            <button
                type="button"
                className="pill-button secondary"
                aria-pressed={skip}
                onClick={() => setSkip((prev) => !prev)}
            >
                Skip the rejection step: {skip ? 'on' : 'off'}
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
            renderStage={(ctx) => <MldsaStage {...ctx} />}
            detailKinds={{ table: TableView }}
            urlParams={{ m: message, key: keySeed, sign: signSeed, skip: skip ? '1' : '0' }}
            playIntervalMs={3200}
        />
    );
}
