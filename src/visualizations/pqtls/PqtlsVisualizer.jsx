import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
    DEFAULT_GROUP,
    DEFAULT_SIGNATURE,
    DEFAULT_TRANSPORT,
    GROUPS,
    SIGNATURES,
    TRANSPORTS,
    hex,
} from './model';
import { ACTS, buildPqtlsTrace } from './trace';
import { SOURCES } from './sources';
import TraceInstrument from '../player/TraceInstrument';
import PqtlsStage from './PqtlsStage';

// Deep-link params. Each value must be a known id, else the default applies.
const readInitial = (sp) => {
    const pick = (key, table, fallback) => {
        const value = sp.get(key);
        return value != null && Object.hasOwn(table, value) ? value : fallback;
    };
    return {
        group: pick('group', GROUPS, DEFAULT_GROUP),
        sig: pick('sig', SIGNATURES, DEFAULT_SIGNATURE),
        transport: pick('transport', TRANSPORTS, DEFAULT_TRANSPORT),
    };
};

export default function PqtlsVisualizer() {
    const [searchParams] = useSearchParams();
    const [initial] = useState(() => readInitial(searchParams));
    const [group, setGroup] = useState(initial.group);
    const [sig, setSig] = useState(initial.sig);
    const [transport, setTransport] = useState(initial.transport);

    const built = useMemo(() => {
        try {
            return { trace: buildPqtlsTrace({ group, signature: sig, transport }) };
        } catch (error) {
            return { error: error.message };
        }
    }, [group, sig, transport]);

    const controls = (
        <>
            <label className="control">
                <span className="control-label">Key exchange group</span>
                <select value={group} onChange={(event) => setGroup(event.target.value)}>
                    {Object.values(GROUPS).map((option) => (
                        <option key={option.id} value={option.id}>
                            {option.name} ({hex(option.codepoint)})
                        </option>
                    ))}
                </select>
            </label>
            <label className="control">
                <span className="control-label">Certificate signature</span>
                <select value={sig} onChange={(event) => setSig(event.target.value)}>
                    {Object.values(SIGNATURES).map((option) => (
                        <option key={option.id} value={option.id}>
                            {option.name}
                            {option.standardized ? '' : ' (not yet standardized)'}
                        </option>
                    ))}
                </select>
            </label>
            <label className="control">
                <span className="control-label">Transport</span>
                <select value={transport} onChange={(event) => setTransport(event.target.value)}>
                    {Object.values(TRANSPORTS).map((option) => (
                        <option key={option.id} value={option.id}>
                            {option.name}
                        </option>
                    ))}
                </select>
            </label>
        </>
    );

    return (
        <TraceInstrument
            trace={built.trace}
            error={built.error}
            sources={SOURCES}
            acts={ACTS}
            controls={controls}
            renderStage={(ctx) => <PqtlsStage {...ctx} />}
            urlParams={{ group, sig, transport }}
            playIntervalMs={3200}
            evidenceIntro="Every step above cites at least one of these sources. The test suite fails otherwise. Provenance classes:"
        />
    );
}
