import './MlkemStage.css';

// The whole exchange as three lines of algebra and one number line. Each
// strip of eight cells is one polynomial. Small polynomials (secrets and
// noise) are tinted by sign, uniform ones by size, so the reader can see
// which values hide and which values are hidden. The bottom band plots
// Alice's w = v − sᵀu against the two decoding regions.
//
// The stage reads artifacts and the reached step ids. It computes nothing
// beyond screen positions, and its height never changes.

const CELL = 12;
const PITCH = 13;
const STRIP = 8 * PITCH - 1;
const COLS = { m0: 20, m1: 129, c2: 256, c3: 383, c4: 510, c5: 637 };
const OPS = { o1: 244, o2: 371, o3: 498, o4: 625 };

const centeredValue = (x, q) => (x > q / 2 ? x - q : x);

function Strip({ x, y, coeffs, kind, q, eta, shown, label }) {
    return (
        <g>
            <title>{shown ? `${label}: ${coeffs.join(', ')}` : `${label}: not computed yet`}</title>
            {coeffs.map((value, i) => {
                let className = 'mk-cell empty';
                let opacity = 1;
                if (shown && kind === 'small') {
                    const c = centeredValue(value, q);
                    className = `mk-cell ${c > 0 ? 'mk-pos' : c < 0 ? 'mk-neg' : 'mk-zero'}`;
                    opacity = c === 0 ? 0.22 : 0.35 + (0.65 * Math.abs(c)) / eta;
                } else if (shown && kind === 'uniform') {
                    className = 'mk-cell mk-uni';
                    opacity = 0.1 + (0.75 * value) / q;
                } else if (shown && kind === 'bits') {
                    className = `mk-cell ${value ? 'mk-bit1' : 'mk-bit0'}`;
                }
                return (
                    <rect
                        key={i}
                        className={className}
                        x={x + i * PITCH}
                        y={y}
                        width={CELL}
                        height={CELL}
                        rx="2"
                        opacity={opacity}
                    />
                );
            })}
        </g>
    );
}

const Caption = ({ x, y, text, tone, now }) => (
    <text className={`mk-cap${tone ? ` ${tone}` : ''}${now ? ' now' : ''}`} x={x} y={y}>
        {text}
    </text>
);

const Op = ({ x, y, text }) => (
    <text className="mk-op" x={x} y={y}>
        {text}
    </text>
);

export default function MlkemStage({ steps, stepIndex, artifacts }) {
    const reached = new Set(steps.slice(0, stepIndex + 1).map((step) => step.id));
    const has = (id) => reached.has(id);
    const now = steps[stepIndex].id;
    const { params, A, s, e, t, messageBits, r, e1, e2, u, v, wCentered, decodedBits } = artifacts;
    const { q, eta } = params;
    const common = { q, eta };

    // Number line for w, from −q/2 to q/2.
    const AX0 = 40;
    const AX1 = 720;
    const sx = (w) => AX0 + ((w + q / 2) / q) * (AX1 - AX0);
    const zoneTop = 240;
    const zoneBottom = 306;
    const showDots = has('decrypt');

    return (
        <svg
            className="mlkem-stage"
            viewBox="0 0 760 330"
            role="img"
            aria-label="ML-KEM on a toy ring: key generation, encapsulation and decapsulation as rows of polynomials, with a number line showing where each decrypted coefficient lands."
        >
            <text className="mk-note" x="740" y="14" textAnchor="end">
                toy ring: n = {params.n}, k = {params.k}, q = {q}, η = {eta}
            </text>

            {/* Row 1: t = A·s + e */}
            <text className="mk-row-label" x="20" y="14">
                Key generation · Alice
            </text>
            <Strip x={COLS.m0} y={22} coeffs={A[0][0]} kind="uniform" shown={has('sample-a')} label="A[0][0]" {...common} />
            <Strip x={COLS.m1} y={22} coeffs={A[0][1]} kind="uniform" shown={has('sample-a')} label="A[0][1]" {...common} />
            <Strip x={COLS.m0} y={37} coeffs={A[1][0]} kind="uniform" shown={has('sample-a')} label="A[1][0]" {...common} />
            <Strip x={COLS.m1} y={37} coeffs={A[1][1]} kind="uniform" shown={has('sample-a')} label="A[1][1]" {...common} />
            <Op x={OPS.o1} y={41} text="·" />
            <Strip x={COLS.c2} y={22} coeffs={s[0]} kind="small" shown={has('sample-secret')} label="s[0]" {...common} />
            <Strip x={COLS.c2} y={37} coeffs={s[1]} kind="small" shown={has('sample-secret')} label="s[1]" {...common} />
            <Op x={OPS.o2} y={41} text="+" />
            <Strip x={COLS.c3} y={22} coeffs={e[0]} kind="small" shown={has('sample-secret')} label="e[0]" {...common} />
            <Strip x={COLS.c3} y={37} coeffs={e[1]} kind="small" shown={has('sample-secret')} label="e[1]" {...common} />
            <Op x={OPS.o3} y={41} text="=" />
            <Strip x={COLS.c4} y={22} coeffs={t[0]} kind="uniform" shown={has('compute-t')} label="t[0]" {...common} />
            <Strip x={COLS.c4} y={37} coeffs={t[1]} kind="uniform" shown={has('compute-t')} label="t[1]" {...common} />
            <Caption x={COLS.m0} y={63} text="A  public, uniform" now={now === 'sample-a'} />
            <Caption x={COLS.c2} y={63} text="s  secret, small" tone="secret" now={now === 'sample-secret'} />
            <Caption x={COLS.c3} y={63} text="e  secret noise" tone="secret" now={now === 'sample-secret'} />
            <Caption x={COLS.c4} y={63} text="t  public key" now={now === 'compute-t'} />

            {/* Row 2: u = Aᵀ·r + e1 */}
            <text className="mk-row-label" x="20" y="86">
                Encapsulation · Bob
            </text>
            <Strip x={COLS.m0} y={94} coeffs={A[0][0]} kind="uniform" shown={has('encrypt-u')} label="Aᵀ[0][0]" {...common} />
            <Strip x={COLS.m1} y={94} coeffs={A[1][0]} kind="uniform" shown={has('encrypt-u')} label="Aᵀ[0][1]" {...common} />
            <Strip x={COLS.m0} y={109} coeffs={A[0][1]} kind="uniform" shown={has('encrypt-u')} label="Aᵀ[1][0]" {...common} />
            <Strip x={COLS.m1} y={109} coeffs={A[1][1]} kind="uniform" shown={has('encrypt-u')} label="Aᵀ[1][1]" {...common} />
            <Op x={OPS.o1} y={113} text="·" />
            <Strip x={COLS.c2} y={94} coeffs={r[0]} kind="small" shown={has('encrypt-u')} label="r[0]" {...common} />
            <Strip x={COLS.c2} y={109} coeffs={r[1]} kind="small" shown={has('encrypt-u')} label="r[1]" {...common} />
            <Op x={OPS.o2} y={113} text="+" />
            <Strip x={COLS.c3} y={94} coeffs={e1[0]} kind="small" shown={has('encrypt-u')} label="e₁[0]" {...common} />
            <Strip x={COLS.c3} y={109} coeffs={e1[1]} kind="small" shown={has('encrypt-u')} label="e₁[1]" {...common} />
            <Op x={OPS.o3} y={113} text="=" />
            <Strip x={COLS.c4} y={94} coeffs={u[0]} kind="uniform" shown={has('encrypt-u')} label="u[0]" {...common} />
            <Strip x={COLS.c4} y={109} coeffs={u[1]} kind="uniform" shown={has('encrypt-u')} label="u[1]" {...common} />
            <Caption x={COLS.m0} y={135} text="Aᵀ  same public matrix" now={now === 'encrypt-u'} />
            <Caption x={COLS.c2} y={135} text="r  Bob’s secret" tone="secret" now={now === 'encrypt-u'} />
            <Caption x={COLS.c3} y={135} text="e₁  noise" tone="secret" now={now === 'encrypt-u'} />
            <Caption x={COLS.c4} y={135} text="u  ciphertext, part 1" now={now === 'encrypt-u'} />

            {/* Row 3: v = tᵀ·r + e2 + ⌈q/2⌋·m */}
            <Strip x={COLS.m0} y={164} coeffs={t[0]} kind="uniform" shown={has('encrypt-v')} label="t[0]" {...common} />
            <Strip x={COLS.m1} y={164} coeffs={t[1]} kind="uniform" shown={has('encrypt-v')} label="t[1]" {...common} />
            <Op x={OPS.o1} y={176} text="·" />
            <Strip x={COLS.c2} y={157} coeffs={r[0]} kind="small" shown={has('encrypt-v')} label="r[0]" {...common} />
            <Strip x={COLS.c2} y={172} coeffs={r[1]} kind="small" shown={has('encrypt-v')} label="r[1]" {...common} />
            <Op x={OPS.o2} y={176} text="+" />
            <Strip x={COLS.c3} y={164} coeffs={e2} kind="small" shown={has('encrypt-v')} label="e₂" {...common} />
            <Op x={OPS.o3} y={176} text="+" />
            <Strip x={COLS.c4} y={164} coeffs={messageBits} kind="bits" shown={has('message')} label="message bits m" {...common} />
            <Op x={OPS.o4} y={176} text="=" />
            <Strip x={COLS.c5} y={164} coeffs={v} kind="uniform" shown={has('encrypt-v')} label="v" {...common} />
            <Caption x={COLS.m0} y={200} text="tᵀ  Alice’s public key" now={now === 'encrypt-v'} />
            <Caption x={COLS.c2} y={200} text="r" tone="secret" now={now === 'encrypt-v'} />
            <Caption x={COLS.c3} y={200} text="e₂  noise" tone="secret" now={now === 'encrypt-v'} />
            <Caption x={COLS.c4} y={200} text={`m × ${params.half}`} now={now === 'message'} />
            <Caption x={COLS.c5} y={200} text="v  ciphertext, part 2" now={now === 'encrypt-v'} />

            {/* Row 4: where w = v − sᵀu lands */}
            <text className="mk-row-label" x="20" y="230">
                Decapsulation · Alice
            </text>
            <text className="mk-note" x="190" y="230">
                w = v − sᵀu, one dot per coefficient
            </text>
            {has('shared') && (
                <text
                    className={`mk-verdict ${artifacts.keysMatch ? 'ok' : 'bad'}`}
                    x="740"
                    y="230"
                    textAnchor="end"
                >
                    {artifacts.keysMatch ? 'keys match' : 'keys differ'}
                </text>
            )}
            <rect className="mk-zone-1" x={AX0} y={zoneTop} width={sx(-q / 4) - AX0} height={zoneBottom - zoneTop} />
            <rect className="mk-zone-0" x={sx(-q / 4)} y={zoneTop} width={sx(q / 4) - sx(-q / 4)} height={zoneBottom - zoneTop} />
            <rect className="mk-zone-1" x={sx(q / 4)} y={zoneTop} width={AX1 - sx(q / 4)} height={zoneBottom - zoneTop} />
            <text className="mk-zone-label" x={(AX0 + sx(-q / 4)) / 2} y={zoneTop + 13} textAnchor="middle">
                reads 1
            </text>
            <text className="mk-zone-label" x={sx(0)} y={zoneTop + 13} textAnchor="middle">
                reads 0
            </text>
            <text className="mk-zone-label" x={(AX1 + sx(q / 4)) / 2} y={zoneTop + 13} textAnchor="middle">
                reads 1
            </text>
            <line className="mk-threshold" x1={sx(-q / 4)} x2={sx(-q / 4)} y1={zoneTop} y2={zoneBottom} />
            <line className="mk-threshold" x1={sx(q / 4)} x2={sx(q / 4)} y1={zoneTop} y2={zoneBottom} />
            <line className="mk-axis" x1={AX0} x2={AX1} y1={zoneBottom} y2={zoneBottom} />
            {[
                [-q / 2, `−q/2`],
                [-q / 4, `−q/4 = −${(q / 4).toFixed(0)}`],
                [0, '0'],
                [q / 4, `q/4 = ${(q / 4).toFixed(0)}`],
                [q / 2, 'q/2'],
            ].map(([value, label]) => (
                <text key={label} className="mk-tick" x={sx(value)} y={zoneBottom + 15}>
                    {label}
                </text>
            ))}
            {showDots &&
                wCentered.map((w, i) => {
                    const ok = decodedBits[i] === messageBits[i];
                    return (
                        <circle
                            key={i}
                            className={`mk-dot ${ok ? 'ok' : 'bad'}`}
                            cx={sx(w)}
                            cy={zoneTop + 22 + i * 5.2}
                            r="3.6"
                        >
                            <title>
                                coefficient {i}: w = {w}, reads {decodedBits[i]}, Bob sent {messageBits[i]}
                            </title>
                        </circle>
                    );
                })}
        </svg>
    );
}
