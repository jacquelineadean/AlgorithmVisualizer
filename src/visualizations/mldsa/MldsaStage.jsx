import './MldsaStage.css';

// One SVG of fixed size with four views, chosen from the reached step ids:
// key coefficients, the signing attempts against the accept band, the two
// leak histograms, and the full-size byte counts. Every mark comes from
// trace artifacts. The stage computes positions only.

const W = 760;
const H = 320;
const MAX_COLUMNS = 8;

const signed = (value) => (value < 0 ? `−${-value}` : String(value));
const grouped = (value) => value.toLocaleString('en-US');

/* --- View 1: the key ------------------------------------------------------- */

function KeysView({ artifacts, has }) {
    const { key, params } = artifacts;
    const half = (params.q - 1) / 2;
    const top = 52;
    const bottom = 252;
    const sy = (value) => top + ((half - value) / (2 * half)) * (bottom - top);
    const columns = [
        { id: 'A', label: 'A', note: `uniform mod ${params.q}`, tone: 'public', cx: 190, values: key.A.flat(2), shown: has('sample-key') },
        { id: 's1', label: 's1', note: `within ±${params.eta}`, tone: 'secret', cx: 345, values: key.s1.flat(), shown: has('sample-key') },
        { id: 's2', label: 's2', note: `within ±${params.eta}`, tone: 'secret', cx: 475, values: key.s2.flat(), shown: has('sample-key') },
        { id: 't', label: 't = A·s1 + s2', note: 'looks uniform', tone: 'public', cx: 630, values: key.t.flat(), shown: has('public-key') },
    ];
    const spread = 110;
    return (
        <g>
            <text className="mldsa-title" x="24" y="22">
                Key coefficients, centered mod {params.q}
            </text>
            <text className="mldsa-legend mldsa-public" x={W - 150} y="22">
                ● public
            </text>
            <text className="mldsa-legend mldsa-secret" x={W - 80} y="22">
                ● private
            </text>
            {[half, 0, -half].map((value) => (
                <g key={value}>
                    <line className="mldsa-grid" x1="84" x2={W - 24} y1={sy(value)} y2={sy(value)} />
                    <text className="mldsa-tick" x="76" y={sy(value) + 4} textAnchor="end">
                        {signed(value)}
                    </text>
                </g>
            ))}
            {columns.map((column) => (
                <g key={column.id} className={column.shown ? '' : 'mldsa-pending'}>
                    {column.shown &&
                        column.values.map((value, i) => (
                            <circle
                                key={i}
                                className={`mldsa-dot mldsa-${column.tone}`}
                                cx={column.cx - spread / 2 + (i * spread) / (column.values.length - 1)}
                                cy={sy(value)}
                                r="3"
                            />
                        ))}
                    <text className="mldsa-column" x={column.cx} y="274" textAnchor="middle">
                        {column.label}
                    </text>
                    <text className="mldsa-note" x={column.cx} y="289" textAnchor="middle">
                        {column.shown ? `${column.values.length} coefficients` : 'not drawn yet'}
                    </text>
                    <text className="mldsa-note" x={column.cx} y="303" textAnchor="middle">
                        {column.shown ? column.note : ''}
                    </text>
                </g>
            ))}
        </g>
    );
}

/* --- View 2: signing attempts ---------------------------------------------- */

const statusOf = (attempt) =>
    attempt.accepted
        ? 'passes'
        : attempt.failed === 'z'
          ? 'fails 1'
          : attempt.failed === 'low'
            ? 'fails 2'
            : 'fails 1+2';

function SignView({ artifacts, has }) {
    const { attempts, params, releasedKappa, verification, inputs } = artifacts;
    const { gamma1, gamma2, zBound, lowBound, beta } = params;
    const looped = has('abort-loop');
    const top = 48;
    const bottom = 258;

    // Left panel: z on a linear axis from −(γ1 + β) to γ1 + β.
    const zMax = gamma1 + beta + 2;
    const zy = (value) => top + ((zMax - value) / (2 * zMax)) * (bottom - top);
    const left = 64;
    const columnWidth = 60;
    const visible = looped ? attempts.slice(-MAX_COLUMNS) : attempts.slice(0, 1);
    const hidden = looped ? attempts.length - visible.length : 0;

    // Right panel: |r0| on a broken axis. The top 18 units get most of the
    // height, because the check depends only on the distance to the edge.
    const breakAt = gamma2 - 18;
    const breakY = bottom - 60;
    const ry = (value) =>
        value <= breakAt
            ? bottom - (value / breakAt) * (bottom - breakY)
            : breakY - ((value - breakAt) / (gamma2 - breakAt)) * (breakY - top);
    const right = 612;
    const rightWidth = 120;
    const focus = looped ? attempts.find((attempt) => attempt.kappa === releasedKappa) : attempts[0];

    const heading = looped
        ? inputs.skipRejection
            ? 'Rejection skipped: attempt 1 released'
            : `${attempts.length} ${attempts.length === 1 ? 'attempt' : 'attempts'}, attempt ${releasedKappa} released`
        : 'Attempt 1 of the signing loop';

    return (
        <g>
            <text className="mldsa-title" x="24" y="22">
                {heading}
            </text>
            {has('verdict') && (
                <text
                    className={`mldsa-verdict ${verification.ok ? 'mldsa-good' : 'mldsa-bad'}`}
                    x={W - 24}
                    y="22"
                    textAnchor="end"
                >
                    verifier: {verification.ok ? 'accept' : 'reject'}
                </text>
            )}

            {/* z panel */}
            <rect className="mldsa-band" x={left} y={zy(zBound)} width={columnWidth * MAX_COLUMNS} height={zy(-zBound) - zy(zBound)} />
            <line className="mldsa-grid" x1={left} x2={left + columnWidth * MAX_COLUMNS} y1={zy(0)} y2={zy(0)} />
            {[gamma1, -gamma1].map((value) => (
                <g key={value}>
                    <line className="mldsa-limit" x1={left} x2={left + columnWidth * MAX_COLUMNS} y1={zy(value)} y2={zy(value)} />
                    <text className="mldsa-tick" x={left + columnWidth * MAX_COLUMNS + 6} y={zy(value) + (value > 0 ? 0 : 8)}>
                        {signed(value)}
                    </text>
                </g>
            ))}
            {[zBound, 0, -zBound].map((value) => (
                <text key={value} className="mldsa-tick" x={left - 8} y={zy(value) + (value > 0 ? 9 : value < 0 ? 0 : 4)} textAnchor="end">
                    {signed(value)}
                </text>
            ))}
            <text className="mldsa-note" x={left} y={top - 8}>
                shaded: |z| &lt; {zBound} · dashed: mask limit ±{gamma1}
            </text>
            {hidden > 0 && (
                <text className="mldsa-note" x={left + columnWidth * MAX_COLUMNS} y={top - 8} textAnchor="end">
                    attempts 1 to {hidden} not drawn
                </text>
            )}
            {visible.map((attempt, column) => {
                const cx = left + columnWidth * column + columnWidth / 2;
                const showZ = has('response');
                const values = (showZ ? attempt.z : attempt.y).flat();
                const judged = has('check-z');
                const released = attempt.kappa === releasedKappa;
                const muted = looped && !released;
                const status = looped
                    ? attempt.accepted
                        ? 'accepted'
                        : statusOf(attempt)
                    : has('check-low')
                      ? statusOf(attempt)
                      : judged
                        ? attempt.zOk
                            ? 'check 1 ok'
                            : 'fails 1'
                        : showZ
                          ? 'z = y + c·s1'
                          : 'mask y';
                return (
                    <g key={attempt.kappa} className={muted ? 'mldsa-muted' : ''}>
                        {values.map((value, i) => {
                            const outside = judged && Math.abs(value) >= zBound;
                            const tone = outside
                                ? 'mldsa-bad'
                                : looped && released && attempt.accepted
                                  ? 'mldsa-good'
                                  : showZ
                                    ? 'mldsa-ink'
                                    : 'mldsa-mask';
                            return (
                                <circle
                                    key={i}
                                    className={`mldsa-dot ${tone}`}
                                    cx={cx - 22 + (i * 44) / (values.length - 1)}
                                    cy={zy(value)}
                                    r="2.8"
                                />
                            );
                        })}
                        <text className="mldsa-column" x={cx} y="278" textAnchor="middle">
                            κ = {attempt.kappa}
                        </text>
                        <text
                            className={`mldsa-note${judged && !attempt.accepted && !muted ? ' mldsa-bad' : ''}${
                                looped && released && attempt.accepted ? ' mldsa-good' : ''
                            }`}
                            x={cx}
                            y="293"
                            textAnchor="middle"
                        >
                            {status}
                        </text>
                    </g>
                );
            })}

            {/* r0 panel */}
            <text className="mldsa-note" x={right} y={top - 8}>
                low bits |r0|, κ = {focus.kappa}
            </text>
            <rect className="mldsa-band" x={right} y={ry(lowBound)} width={rightWidth} height={bottom - ry(lowBound)} />
            <rect className="mldsa-danger" x={right} y={ry(gamma2)} width={rightWidth} height={ry(lowBound) - ry(gamma2)} />
            <line className="mldsa-limit" x1={right} x2={right + rightWidth} y1={ry(gamma2)} y2={ry(gamma2)} />
            <line className="mldsa-break" x1={right - 4} x2={right + rightWidth + 4} y1={breakY} y2={breakY} />
            {[0, breakAt, lowBound, gamma2].map((value) => (
                <text key={value} className="mldsa-tick" x={right - 8} y={ry(value) + 4} textAnchor="end">
                    {value}
                </text>
            ))}
            {has('check-low') &&
                focus.r0.flat().map((value, i, all) => (
                    <circle
                        key={i}
                        className={`mldsa-dot ${Math.abs(value) >= lowBound ? 'mldsa-bad' : 'mldsa-ink'}`}
                        cx={right + 10 + (i * (rightWidth - 20)) / (all.length - 1)}
                        cy={ry(Math.abs(value))}
                        r="2.8"
                    />
                ))}
            <text className="mldsa-note" x={right + rightWidth / 2} y="278" textAnchor="middle">
                {has('check-low') ? `largest ${focus.lowNorm}, limit ${lowBound - 1}` : 'check 2 comes next'}
            </text>
            <text className="mldsa-note" x={right + rightWidth / 2} y="293" textAnchor="middle">
                red zone fails check 2
            </text>
            <text className="mldsa-note" x={right + rightWidth / 2} y="308" textAnchor="middle">
                axis stretched above {breakAt}
            </text>
        </g>
    );
}

/* --- View 3: the leak experiment ------------------------------------------- */

function Histogram({ tally, lo, peak, baseline, height, sx, barWidth, tone, zBound }) {
    return (
        <g>
            {tally.counts.map((count, i) => {
                if (count === 0) return null;
                const value = lo + i;
                const barHeight = (count / peak) * height;
                return (
                    <rect
                        key={value}
                        className={Math.abs(value) >= zBound ? 'mldsa-bar mldsa-bad' : `mldsa-bar ${tone}`}
                        x={sx(value) - barWidth / 2}
                        y={baseline - barHeight}
                        width={barWidth}
                        height={barHeight}
                    />
                );
            })}
        </g>
    );
}

function LeakView({ artifacts, has }) {
    const { leak, params } = artifacts;
    const { gamma1, zBound } = params;
    const left = 40;
    const right = W - 24;
    const span = leak.hi - leak.lo + 4;
    const sx = (value) => left + ((value - leak.lo + 2) / span) * (right - left);
    const barWidth = ((right - left) / span) * 0.78;
    const peak = Math.max(...leak.unrejected.counts);
    const height = 84;
    const topBase = 132;
    const bottomBase = 262;
    const withRejection = has('leak-with');
    const edge = (value, baseline, tone) => (
        <text className={`mldsa-tick ${tone}`} x={sx(value)} y={baseline + 13} textAnchor="middle">
            {signed(value)}
        </text>
    );
    return (
        <g>
            {/* Accept band and plain mask range, drawn behind each histogram. */}
            {[topBase, bottomBase].map((baseline) => (
                <g key={baseline}>
                    <rect className="mldsa-band" x={sx(-zBound + 0.5)} y={baseline - height - 6} width={sx(zBound - 0.5) - sx(-zBound + 0.5)} height={height + 6} />
                    {[-gamma1 + 0.5, gamma1 + 0.5].map((value) => (
                        <line key={value} className="mldsa-limit" x1={sx(value)} x2={sx(value)} y1={baseline - height - 6} y2={baseline} />
                    ))}
                </g>
            ))}
            <text className="mldsa-note" x={right} y="22" textAnchor="end">
                shaded: |z| &lt; {zBound} · dashed: y alone, {signed(-gamma1 + 1)} to {gamma1}
            </text>

            <text className="mldsa-title" x="24" y="22">
                Without rejection: z = y + ({signed(leak.shift)})
            </text>
            <line className="mldsa-axis" x1={left} x2={right} y1={topBase} y2={topBase} />
            <Histogram tally={leak.unrejected} lo={leak.lo} peak={peak} baseline={topBase} height={height} sx={sx} barWidth={barWidth} tone="mldsa-ink" zBound={zBound} />
            {edge(leak.unrejected.min, topBase, 'mldsa-bad')}
            {edge(leak.unrejected.max, topBase, 'mldsa-bad')}
            <text className="mldsa-note" x={sx(0)} y={topBase + 13} textAnchor="middle">
                edges give (min + max − 1)/2 = {signed(leak.recoveredShift)}
            </text>

            <text className={`mldsa-title${withRejection ? '' : ' mldsa-pending'}`} x="24" y={topBase + 34}>
                With rejection: only |z| &lt; {zBound} released
            </text>
            <line className="mldsa-axis" x1={left} x2={right} y1={bottomBase} y2={bottomBase} />
            {withRejection ? (
                <>
                    <Histogram tally={leak.accepted} lo={leak.lo} peak={peak} baseline={bottomBase} height={height} sx={sx} barWidth={barWidth} tone="mldsa-good" zBound={zBound} />
                    {edge(leak.accepted.min, bottomBase, 'mldsa-good')}
                    {edge(leak.accepted.max, bottomBase, 'mldsa-good')}
                    <text className="mldsa-note" x={sx(0)} y={bottomBase + 13} textAnchor="middle">
                        same range for every shift
                    </text>
                </>
            ) : (
                <text className="mldsa-note" x={sx(0)} y={bottomBase - 34} textAnchor="middle">
                    the next step applies check 1 to the same {grouped(leak.samples)} samples
                </text>
            )}
            <text className="mldsa-note" x={sx(0)} y={bottomBase + 30} textAnchor="middle">
                value of one coefficient of z, {grouped(leak.samples)} samples
            </text>
        </g>
    );
}

/* --- View 4: full-size byte counts ----------------------------------------- */

function SizesView({ artifacts }) {
    const { fullSize } = artifacts;
    const kinds = [
        { id: 'publicKey', label: 'public key', tone: 'mldsa-public' },
        { id: 'signature', label: 'signature', tone: 'mldsa-good' },
        { id: 'privateKey', label: 'private key', tone: 'mldsa-secret' },
    ];
    const peak = Math.max(...fullSize.flatMap((set) => kinds.map((kind) => set[kind.id])));
    const left = 236;
    const maxWidth = 420;
    const rowHeight = 24;
    return (
        <g>
            <text className="mldsa-title" x="24" y="22">
                Encoded sizes in bytes, computed from the parameters
            </text>
            {fullSize.map((set, group) =>
                kinds.map((kind, row) => {
                    const y = 44 + group * (3 * rowHeight + 14) + row * rowHeight;
                    const width = (set[kind.id] / peak) * maxWidth;
                    return (
                        <g key={`${set.name}-${kind.id}`}>
                            <text className="mldsa-column" x={left - 12} y={y + 15} textAnchor="end">
                                {row === 0 ? `${set.name} ` : ''}
                                {kind.label}
                            </text>
                            <rect className={`mldsa-bar ${kind.tone}`} x={left} y={y + 3} width={width} height={rowHeight - 8} rx="3" />
                            <text className="mldsa-tick" x={left + width + 8} y={y + 15}>
                                {grouped(set[kind.id])}
                            </text>
                        </g>
                    );
                })
            )}
        </g>
    );
}

/* --- The stage ------------------------------------------------------------- */

export default function MldsaStage({ steps, stepIndex, artifacts }) {
    const reached = new Set(steps.slice(0, stepIndex + 1).map((step) => step.id));
    const has = (id) => reached.has(id);
    const { attempts, params, leak, releasedKappa, fullSize } = artifacts;

    let view;
    let label;
    if (has('fips-sizes')) {
        view = <SizesView artifacts={artifacts} />;
        label =
            'Bar chart of ML-DSA public key, signature and private key sizes in bytes. ' +
            fullSize.map((set) => `${set.name}: ${set.publicKey}, ${set.signature}, ${set.privateKey}`).join('. ') +
            '.';
    } else if (has('leak-without')) {
        view = <LeakView artifacts={artifacts} has={has} />;
        label =
            `Two histograms of one coefficient of z over ${leak.samples} samples. Without rejection the values run from ` +
            `${leak.unrejected.min} to ${leak.unrejected.max}, which reveals a shift of ${leak.shift}.` +
            (has('leak-with')
                ? ` With rejection the values run from ${leak.accepted.min} to ${leak.accepted.max} for every shift.`
                : '');
    } else if (has('mask')) {
        view = <SignView artifacts={artifacts} has={has} />;
        label = has('abort-loop')
            ? `Signing attempts plotted against the accept band of plus or minus ${params.zBound}. ` +
              `${attempts.length} ${attempts.length === 1 ? 'attempt' : 'attempts'} ran and attempt ${releasedKappa} was released.`
            : `The ${attempts[0].z.flat().length} coefficients of attempt 1 plotted against the accept band of plus or minus ` +
              `${params.zBound} and the mask limit of plus or minus ${params.gamma1}.`;
    } else {
        view = <KeysView artifacts={artifacts} has={has} />;
        label =
            `Key coefficients on an axis centered mod ${params.q}. The secrets s1 and s2 stay within ` +
            `plus or minus ${params.eta}, while A and t spread across the whole range.`;
    }

    return (
        <svg className="mldsa-stage" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
            {view}
        </svg>
    );
}
