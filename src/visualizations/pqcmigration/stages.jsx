import { useState } from 'react';
import { NOW, mosca } from './model';
import '../drilldown/Drilldown.css';
import './stages.css';

// Live panels inside the migration map's nodes. Each draws from the same
// pure model as the node's metrics. Only the Mosca panel holds state: its
// sliders start at the map's inputs and let the reader test other values.

const n = (value) => value.toLocaleString('en-US');

/* --- Mosca's inequality as a timeline -------------------------------------- */

export function MoscaStage({ data }) {
    const [x, setX] = useState(data.secrecyYears);
    const [y, setY] = useState(data.migrationYears);
    const [crqcYear, setCrqcYear] = useState(data.crqcYear);
    const result = mosca({ secrecyYears: x, migrationYears: y, crqcYear });

    const from = NOW;
    const to = Math.max(NOW + x + y, crqcYear) + 1;
    const W = 700;
    const PAD = 16;
    const sx = (year) => PAD + ((year - from) / (to - from)) * (W - 2 * PAD);
    const ticks = [];
    const stride = to - from > 24 ? 5 : to - from > 12 ? 2 : 1;
    for (let year = from; year <= to; year += stride) ticks.push(year);
    const secretUntil = NOW + y + x;
    // A label moves outside its bar when the bar is too short to hold it.
    const migrateWide = sx(NOW + y) - sx(NOW) > 120;
    const exposedWide = sx(secretUntil) - sx(crqcYear) > 96;

    return (
        <div className="pq-panel">
            <svg
                className="pq-mosca"
                viewBox={`0 0 ${W} 132`}
                role="img"
                aria-label={`Timeline: migration ends in ${NOW + y}, data must stay secret until ${secretUntil}, quantum computer assumed in ${crqcYear}.`}
            >
                <rect className="pq-bar migrate" x={sx(NOW)} y="22" width={sx(NOW + y) - sx(NOW)} height="20" rx="4" />
                <text className="pq-bar-label" x={migrateWide ? sx(NOW) + 6 : sx(NOW + y) + 6} y="36">
                    Y: migrate, {y} y
                </text>
                <rect className="pq-bar secret" x={sx(NOW + y)} y="50" width={sx(secretUntil) - sx(NOW + y)} height="20" rx="4" />
                <text className="pq-bar-label" x={sx(NOW + y) + 6} y="64">
                    X: last classical traffic stays secret, {x} y
                </text>
                {result.atRisk && (
                    <rect
                        className="pq-bar exposed"
                        x={sx(crqcYear)}
                        y="78"
                        width={sx(secretUntil) - sx(crqcYear)}
                        height="20"
                        rx="4"
                    />
                )}
                {result.atRisk && (
                    <text
                        className={`pq-bar-label${exposedWide ? ' on-accent' : ''}`}
                        x={exposedWide ? sx(crqcYear) + 6 : sx(crqcYear) - 6}
                        y="92"
                        textAnchor={exposedWide ? 'start' : 'end'}
                    >
                        exposed, {result.exposedYears} y
                    </text>
                )}
                <line className="pq-crqc" x1={sx(crqcYear)} x2={sx(crqcYear)} y1="10" y2="104" />
                <text className="pq-crqc-label" x={sx(crqcYear)} y="8" textAnchor="middle">
                    Z: break in {crqcYear}
                </text>
                <line className="pq-axis" x1={PAD} x2={W - PAD} y1="106" y2="106" />
                {ticks.map((year) => (
                    <text key={year} className="pq-tick" x={sx(year)} y="122" textAnchor="middle">
                        {year}
                    </text>
                ))}
            </svg>
            <div className="pq-sliders">
                <label className="control">
                    <span className="control-label">X, secrecy: {x} years</span>
                    <input type="range" min="1" max="30" value={x} onChange={(event) => setX(Number(event.target.value))} />
                </label>
                <label className="control">
                    <span className="control-label">Y, migration: {y} years</span>
                    <input type="range" min="1" max="12" value={y} onChange={(event) => setY(Number(event.target.value))} />
                </label>
                <label className="control">
                    <span className="control-label">Z, break in {crqcYear}</span>
                    <input
                        type="range"
                        min={NOW + 1}
                        max="2045"
                        value={crqcYear}
                        onChange={(event) => setCrqcYear(Number(event.target.value))}
                    />
                </label>
            </div>
            <p className="dd-hint">
                X + Y = {x + y} and Z = {result.z}.{' '}
                {result.atRisk ? (
                    <strong>
                        Exposed for {result.exposedYears} {result.exposedYears === 1 ? 'year' : 'years'}. A safe
                        migration had to start by {result.latestStart}.
                    </strong>
                ) : (
                    <strong>
                        No exposure. The migration can start as late as {result.latestStart}.
                    </strong>
                )}
            </p>
        </div>
    );
}

/* --- Inventory with triage ------------------------------------------------- */

const PRIORITY_LABEL = { 1: 'P1 now', 2: 'P2 start', 3: 'P3 plan', 4: 'keep' };

export function InventoryStage({ data }) {
    return (
        <div className="pq-panel pq-scroll">
            <table className="pq-table">
                <thead>
                    <tr>
                        <th>Priority</th>
                        <th>Use</th>
                        <th>Today</th>
                        <th>Why</th>
                        <th>Replace with</th>
                    </tr>
                </thead>
                <tbody>
                    {data.rows.map((row) => (
                        <tr key={row.id}>
                            <td>
                                <span className={`pq-chip p${row.priority}`}>{PRIORITY_LABEL[row.priority]}</span>
                            </td>
                            <td>{row.name}</td>
                            <td className="pq-mono">{row.algorithm}</td>
                            <td>{row.reason}</td>
                            <td>{row.replacement}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

/* --- Commands to run ------------------------------------------------------- */

export function CommandsStage({ data }) {
    return (
        <ul className="pq-panel pq-commands">
            {data.items.map((item) => (
                <li key={item.command}>
                    <code>{item.command}</code>
                    <span>{item.note}</span>
                </li>
            ))}
        </ul>
    );
}

/* --- Byte counts against a limit ------------------------------------------- */

export function BytesStage({ data }) {
    const max = Math.max(...data.rows.map((row) => row.value), data.limit?.value ?? 0);
    const pct = (value) => `${(value / max) * 100}%`;
    return (
        <div className="pq-panel">
            <div className="pq-bytes-caption">{data.caption}</div>
            <div className="pq-bytes">
                {data.limit && (
                    <div className="pq-bytes-row">
                        <span />
                        <span className="pq-bytes-track bare">
                            <span
                                className={`pq-limit-label${data.limit.value / max > 0.55 ? ' right' : ''}`}
                                style={{ left: pct(data.limit.value) }}
                            >
                                {data.limit.label}
                            </span>
                        </span>
                        <span />
                    </div>
                )}
                {data.rows.map((row) => (
                    <div className="pq-bytes-row" key={row.label}>
                        <span className="pq-bytes-name">{row.label}</span>
                        <span className="pq-bytes-track">
                            <span
                                className={`pq-bytes-fill ${row.safe ? 'safe' : 'classical'}${
                                    data.limit && row.value > data.limit.value ? ' over' : ''
                                }`}
                                style={{ width: pct(row.value) }}
                            />
                            {data.limit && (
                                <span className="pq-limit-tick" style={{ left: pct(data.limit.value) }} />
                            )}
                        </span>
                        <span className="pq-bytes-value">{n(row.value)}</span>
                    </div>
                ))}
            </div>
            <p className="dd-hint">
                <span className="pq-key classical" /> broken by Shor’s algorithm{' '}
                <span className="pq-key safe" /> post-quantum{' '}
                {data.limit && (
                    <>
                        <span className="pq-key over" /> past the limit
                    </>
                )}
            </p>
        </div>
    );
}

/* --- Published deadlines --------------------------------------------------- */

export function DeadlinesStage({ data }) {
    const from = NOW;
    const to = 2036;
    const pct = (year) => `${((Math.min(Math.max(year, from), to) - from) / (to - from)) * 100}%`;
    const years = [];
    for (let year = from; year <= to; year += 2) years.push(year);
    return (
        <div className="pq-panel">
            <div className="pq-deadlines">
                <div className="pq-dl-row pq-dl-axis">
                    <span className="pq-dl-body" />
                    <span className="pq-dl-track">
                        {years.map((year) => (
                            <span key={year} className="pq-dl-year" style={{ left: pct(year) }}>
                                {year}
                            </span>
                        ))}
                    </span>
                </div>
                {data.rows.map((row) => (
                    <div className="pq-dl-row" key={row.body}>
                        <span className="pq-dl-body">{row.body}</span>
                        <span className="pq-dl-track">
                            <span className="pq-dl-mark plan" style={{ left: pct(data.migrationDone) }} />
                            <span className="pq-dl-mark crqc" style={{ left: pct(data.crqcYear) }} />
                            {row.milestones.map((milestone) => (
                                <span
                                    key={milestone.year + milestone.label}
                                    className="pq-dl-dot"
                                    style={{ left: pct(milestone.year) }}
                                    title={`${milestone.year}: ${milestone.label}`}
                                />
                            ))}
                        </span>
                    </div>
                ))}
            </div>
            <ul className="pq-dl-list">
                {data.rows.map((row) => (
                    <li key={row.body}>
                        <strong>{row.body}:</strong>{' '}
                        {row.milestones.map((milestone) => `${milestone.year} ${milestone.label}`).join('; ')}.
                    </li>
                ))}
            </ul>
            <p className="dd-hint">
                <span className="pq-key plan" /> your migration ends in {data.migrationDone}{' '}
                <span className="pq-key crqc" /> assumed break in {data.crqcYear}
            </p>
        </div>
    );
}

export const STAGE_KINDS = {
    mosca: MoscaStage,
    inventory: InventoryStage,
    commands: CommandsStage,
    bytes: BytesStage,
    deadlines: DeadlinesStage,
};
