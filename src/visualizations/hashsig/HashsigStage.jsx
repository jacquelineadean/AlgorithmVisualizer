import './HashsigStage.css';

// One SVG, constant size. Acts one and two: the 10 chains of the chosen
// one-time key on the left, the 8-leaf Merkle tree on the right. Act three:
// the SLH-DSA schematic for the selected parameter set. Every mark comes
// from trace artifacts and the set of reached step ids.

const WIDTH = 760;
const HEIGHT = 320;

const GRID_X = 80;
const GRID_Y = 38;
const CELL = 17;
const PITCH_X = 19.5;
const PITCH_Y = 26;

const TREE_X = 474;
const TREE_W = 274;
const LEVEL_Y = [262, 196, 130, 64];
const NODE_W = [30, 38, 38, 72];

const num = (value) => value.toLocaleString('en-US');

/* --- Chains ---------------------------------------------------------------- */

function cellClass(chain, position, view, artifacts) {
    const { allDigits, w, forgery, second } = artifacts;
    const digit = allDigits[chain];
    const last = w - 1;
    if (!view.keygen && !(view.chain && chain === 0)) return 'is-empty';

    let state = position === 0 ? 'is-start' : position === last ? 'is-public' : 'is-secret';
    if (view.sign) {
        if (position === digit) state = 'is-sig';
        else if (position > digit && position < last) {
            state = view.verify ? 'is-verified' : 'is-open';
        }
        else if (position === last && view.verify) state = 'is-public is-match';
    }
    if (view.current === 'checksum' && forgery?.possible) {
        const forged =
            (chain === forgery.index && position === forgery.to) ||
            (forgery.rise && chain === forgery.rise.chain && position === forgery.rise.to);
        if (forged) state = 'is-forged';
        if (chain === forgery.drop.chain && position === forgery.drop.to) state = 'is-missing';
    }
    if (view.current === 'one-time') {
        if (position >= second.lows[chain] && position < digit) state = 'is-leaked';
        if (position === second.allDigits[chain]) state += ' is-second';
    }
    return state;
}

function Chains({ view, artifacts }) {
    const { leaf, len, len1, w, allDigits, signatureValues, forgery } = artifacts;
    const rows = Array.from({ length: len }, (_, chain) => chain);
    const positions = Array.from({ length: w }, (_, position) => position);
    const gridRight = GRID_X + (w - 1) * PITCH_X + CELL;

    return (
        <g>
            <text className="hs-caption" x="10" y="13">
                One-time key {leaf}: {len} chains, {w} positions each
            </text>
            <text className="hs-head" x="10" y="30">
                chain
            </text>
            <text className="hs-head" x="72" y="30" textAnchor="end">
                digit
            </text>
            <text className="hs-head" x={GRID_X} y="30">
                0 secret
            </text>
            <line className="hs-arrow" x1={GRID_X + 54} y1="27" x2={gridRight - 62} y2="27" />
            <path
                className="hs-arrowhead"
                d={`M ${gridRight - 62} 23.5 L ${gridRight - 55} 27 L ${gridRight - 62} 30.5 z`}
            />
            <text
                className="hs-head hs-halo"
                x={(GRID_X + gridRight) / 2}
                y="30"
                textAnchor="middle"
            >
                hash
            </text>
            <text className="hs-head" x={gridRight} y="30" textAnchor="end">
                public {w - 1}
            </text>
            <text className="hs-head" x={gridRight + 10} y="30">
                signature
            </text>

            {rows.map((chain) => {
                const y = GRID_Y + chain * PITCH_Y;
                const isChecksum = chain >= len1;
                return (
                    <g key={chain}>
                        {isChecksum && (
                            <rect
                                className="hs-band"
                                x="4"
                                y={y - 4}
                                width={gridRight + 62}
                                height={CELL + 8}
                                rx="5"
                            />
                        )}
                        <text className="hs-row-label" x="10" y={y + 12.5}>
                            {isChecksum ? `c${chain} sum` : `c${chain}`}
                        </text>
                        {view.digits && (
                            <text className="hs-digit" x="72" y={y + 12.5} textAnchor="end">
                                {allDigits[chain]}
                            </text>
                        )}
                        {positions.map((position) => {
                            const state = cellClass(chain, position, view, artifacts);
                            const x = GRID_X + position * PITCH_X;
                            return (
                                <g key={position}>
                                    <rect
                                        className={`hs-cell ${state}`}
                                        x={x}
                                        y={y}
                                        width={CELL}
                                        height={CELL}
                                        rx="3"
                                    />
                                    {state === 'is-missing' && (
                                        <text
                                            className="hs-missing-mark"
                                            x={x + CELL / 2}
                                            y={y + 12.5}
                                            textAnchor="middle"
                                        >
                                            ?
                                        </text>
                                    )}
                                </g>
                            );
                        })}
                        {view.sign && (
                            <text
                                className={`hs-value${
                                    view.current === 'checksum' &&
                                    forgery?.possible &&
                                    !forgery.chainOk[chain]
                                        ? ' is-bad'
                                        : view.verify
                                          ? ' is-ok'
                                          : ''
                                }`}
                                x={gridRight + 10}
                                y={y + 12.5}
                            >
                                {signatureValues[chain]}
                            </text>
                        )}
                    </g>
                );
            })}

            <g className="hs-legend" transform="translate(10 298)">
                {[
                    ['is-start', 'secret', 0],
                    ['is-sig', 'signature', 54],
                    ['is-verified', 'verifier', 125],
                    ['is-public is-match', 'public', 190],
                    ['is-forged', 'forger', 244],
                    ['is-second', '2nd signature', 298],
                ].map(([state, label, x]) => (
                    <g key={label} transform={`translate(${x} 0)`}>
                        <rect className={`hs-cell ${state}`} width="9" height="9" rx="2" />
                        <text x="13" y="8">
                            {label}
                        </text>
                    </g>
                ))}
            </g>
        </g>
    );
}

/* --- Merkle tree ------------------------------------------------------------ */

const nodeX = (level, index) => TREE_X + (TREE_W / 8) * (index + 0.5) * 2 ** level;

function MerkleTree({ view, artifacts }) {
    const { leaf, tree, path, climb } = artifacts;
    const onPath = new Set(path.map((node) => `${node.level}-${node.index}`));
    const onRoute = new Set(climb.map((node) => `${node.level}-${node.index}`));

    const nodes = tree.levels.flatMap((values, level) =>
        values.map((value, index) => {
            const id = `${level}-${index}`;
            const isRoot = level === tree.levels.length - 1;
            const classes = ['hs-node'];
            if (!view.tree) classes.push('is-dim');
            if (level === 0 && index === leaf) classes.push('is-chosen');
            if (view.path && onPath.has(id)) classes.push('is-path');
            if (view.root && onRoute.has(id)) classes.push(isRoot ? 'is-root' : 'is-route');
            return { id, level, index, value, isRoot, className: classes.join(' ') };
        })
    );

    const edges = tree.levels.slice(0, -1).flatMap((values, level) =>
        values.map((_, index) => ({
            id: `${level}-${index}`,
            x1: nodeX(level, index),
            y1: LEVEL_Y[level] - 9,
            x2: nodeX(level + 1, index >> 1),
            y2: LEVEL_Y[level + 1] + (level + 1 === tree.levels.length - 1 ? 10 : 9),
            lit: view.root && onRoute.has(`${level}-${index}`),
        }))
    );

    return (
        <g>
            <text className="hs-caption" x={TREE_X} y="13">
                Merkle tree over 8 one-time keys
            </text>
            <text className="hs-head" x={nodeX(3, 0)} y="44" textAnchor="middle">
                root = public key
            </text>
            {edges.map((edge) => (
                <line
                    key={edge.id}
                    className={`hs-edge${view.tree ? '' : ' is-dim'}${edge.lit ? ' is-route' : ''}`}
                    x1={edge.x1}
                    y1={edge.y1}
                    x2={edge.x2}
                    y2={edge.y2}
                />
            ))}
            {nodes.map((node) => {
                const width = NODE_W[node.level];
                const height = node.isRoot ? 20 : 18;
                return (
                    <g
                        key={node.id}
                        className={node.className}
                        transform={
                            `translate(${nodeX(node.level, node.index)} ${LEVEL_Y[node.level]})`
                        }
                    >
                        <rect x={-width / 2} y={-height / 2} width={width} height={height} rx="4" />
                        {view.tree && (
                            <text y="3.2" textAnchor="middle">
                                {node.isRoot ? node.value : node.value.slice(0, 4)}
                            </text>
                        )}
                    </g>
                );
            })}
            {tree.levels[0].map((_, index) => (
                <text
                    key={index}
                    className={`hs-leaf-index${index === leaf ? ' is-chosen' : ''}`}
                    x={nodeX(0, index)}
                    y="285"
                    textAnchor="middle"
                >
                    {index}
                </text>
            ))}
            {view.state && (
                <text className="hs-spent" x={nodeX(0, leaf)} y="296" textAnchor="middle">
                    spent
                </text>
            )}
            <g className="hs-legend" transform={`translate(${TREE_X} 302)`}>
                <g className="hs-node is-chosen">
                    <rect width="9" height="9" rx="2" />
                </g>
                <text x="13" y="8">
                    leaf {leaf}
                </text>
                <g className="hs-node is-path" transform="translate(60 0)">
                    <rect width="9" height="9" rx="2" />
                </g>
                <text x="73" y="8">
                    auth path
                </text>
                <g className="hs-node is-root" transform="translate(134 0)">
                    <rect width="9" height="9" rx="2" />
                </g>
                <text x="147" y="8">
                    recomputed
                </text>
            </g>
        </g>
    );
}

/* --- SLH-DSA schematic ------------------------------------------------------ */

const STACK_X = 310;
const STACK_TOP = 36;
const STACK_BOTTOM = 232;
const BAR_TOP = 40;
const BAR_HEIGHT = 210;

function SlhDsa({ view, artifacts }) {
    const { message, slh } = artifacts;
    const { set, sizes } = slh;
    const name = `SLH-DSA-${set.id}`;
    const shown = message.length > 14 ? `${message.slice(0, 13)}…` : message;

    // d stacked XMSS trees. Each apex sits on a leaf of the tree above.
    const layerHeight = (STACK_BOTTOM - STACK_TOP) / set.d;
    const half = Math.max(8, Math.min(28, layerHeight * 0.9));
    const layers = Array.from({ length: set.d }, (_, i) => {
        const apexX = STACK_X + (i % 2 === 0 ? 0 : half / 2);
        const nextX = STACK_X + (i % 2 === 0 ? half / 2 : 0);
        const top = STACK_TOP + i * layerHeight;
        const base = top + layerHeight - 2;
        return { i, apexX, nextX, top, base };
    });
    const bottom = layers[layers.length - 1];

    // k FORS trees in one row.
    const forsPitch = Math.min(9, 220 / set.k);
    const forsLeft = STACK_X - (set.k * forsPitch) / 2;

    // Signature bytes as one stacked bar.
    const parts = [
        { id: 'r', name: 'R', bytes: sizes.randomizerBytes, lit: view.randomized },
        { id: 'fors', name: 'FORS', bytes: sizes.forsBytes, lit: true },
        { id: 'ht', name: 'hypertree', bytes: sizes.hypertreeBytes, lit: view.hypertree },
    ];
    let cursor = BAR_TOP;
    const segments = parts.map((part) => {
        const height = Math.max(3, (BAR_HEIGHT * part.bytes) / sizes.signatureBytes);
        const segment = { ...part, y: cursor, height };
        cursor += height;
        return segment;
    });

    const dim = (lit) => (lit ? '' : ' is-dim');

    return (
        <g>
            <text className="hs-caption" x="10" y="13">
                {name}: FORS under a hypertree of {set.d} XMSS layers
            </text>

            <g className="hs-flow">
                <rect className="hs-box" x="12" y="30" width="164" height="24" rx="5" />
                <text className="hs-box-text" x="94" y="46" textAnchor="middle">
                    M = &quot;{shown}&quot;
                </text>
                <line className="hs-link" x1="94" y1="54" x2="94" y2="72" />
                <rect className="hs-box" x="12" y="72" width="164" height="24" rx="5" />
                <text className="hs-box-text" x="94" y="88" textAnchor="middle">
                    H_msg(R, PK, M)
                </text>
                <text className="hs-head" x="94" y="110" textAnchor="middle">
                    digest of {sizes.digestBytes} bytes
                </text>
                <g className={`hs-indices${dim(view.randomized)}`}>
                    <rect className="hs-chip" x="12" y="130" width="164" height="20" rx="10" />
                    <text className="hs-chip-text" x="94" y="144" textAnchor="middle">
                        tree index: {sizes.treeIndexBits} bits
                    </text>
                    <line
                        className="hs-link is-dashed"
                        x1="176"
                        y1="140"
                        x2={STACK_X - half - 8}
                        y2="140"
                    />
                    <rect className="hs-chip" x="12" y="204" width="164" height="20" rx="10" />
                    <text className="hs-chip-text" x="94" y="218" textAnchor="middle">
                        leaf index: {sizes.leafIndexBits} bits
                    </text>
                    <line
                        className="hs-link is-dashed"
                        x1="176"
                        y1="214"
                        x2={STACK_X - half - 8}
                        y2="214"
                    />
                </g>
                <rect className="hs-chip" x="12" y="244" width="164" height="20" rx="10" />
                <text className="hs-chip-text" x="94" y="258" textAnchor="middle">
                    FORS indices: {sizes.forsBits} bits
                </text>
                <line className="hs-link is-dashed" x1="176" y1="254" x2={forsLeft - 6} y2="254" />
            </g>

            <g className={`hs-stack${dim(view.hypertree)}`}>
                {layers.map((layer) => (
                    <g key={layer.i}>
                        <path
                            className={`hs-xmss${layer.i === 0 ? ' is-top' : ''}`}
                            d={
                                `M ${layer.apexX} ${layer.top} L ${layer.apexX - half} ${layer.base} ` +
                                `L ${layer.apexX + half} ${layer.base} z`
                            }
                        />
                        <circle className="hs-leaf-dot" cx={layer.nextX} cy={layer.base} r="1.8" />
                    </g>
                ))}
                <line
                    className="hs-link"
                    x1={bottom.nextX}
                    y1={bottom.base}
                    x2={bottom.nextX}
                    y2="246"
                />
                <text className="hs-note" x="352" y="46">
                    layer {set.d - 1}: root = public key
                </text>
                <text className="hs-note" x="352" y="128">
                    {set.d} layers × height {sizes.hPrime} = {set.h}
                </text>
                <text className="hs-note" x="352" y="144">
                    {sizes.len} WOTS+ chains per layer
                </text>
                <text className="hs-note" x="352" y="228">
                    layer 0: a leaf key signs FORS
                </text>
            </g>

            <g className="hs-fors">
                {Array.from({ length: set.k }, (_, i) => {
                    const x = forsLeft + i * forsPitch + forsPitch / 2;
                    const halfTree = (forsPitch - 1.5) / 2;
                    return (
                        <path
                            key={i}
                            className="hs-fors-tree"
                            d={`M ${x} 248 L ${x - halfTree} 264 L ${x + halfTree} 264 z`}
                        />
                    );
                })}
                <text className="hs-note" x={STACK_X} y="282" textAnchor="middle">
                    FORS: {set.k} trees, 2^{set.a} leaves each
                </text>
                <text className="hs-head" x={STACK_X} y="296" textAnchor="middle">
                    the digest opens one leaf per tree
                </text>
            </g>

            <g className="hs-bytes">
                <text className="hs-head" x="584" y="30">
                    signature bytes
                </text>
                {segments.map((segment) => (
                    <g
                        key={segment.id}
                        className={`hs-segment is-${segment.id}${dim(segment.lit)}`}
                    >
                        <rect x="584" y={segment.y} width="28" height={segment.height} />
                        <text x="620" y={Math.max(segment.y + segment.height / 2 + 3.5, 49)}>
                            {segment.name} {num(segment.bytes)}
                        </text>
                    </g>
                ))}
                <g className={`hs-totals${dim(view.parameters)}`}>
                    <text className="hs-note is-strong" x="584" y="270">
                        total {num(sizes.signatureBytes)} bytes
                    </text>
                    <text className="hs-note" x="584" y="286">
                        public key {sizes.publicKeyBytes} bytes
                    </text>
                    <text className="hs-note" x="584" y="302">
                        private key {sizes.privateKeyBytes} bytes
                    </text>
                </g>
            </g>
        </g>
    );
}

/* --- Stage ------------------------------------------------------------------ */

export default function HashsigStage({ steps, stepIndex, artifacts }) {
    const reached = new Set(steps.slice(0, stepIndex + 1).map((step) => step.id));
    const view = {
        current: steps[stepIndex].id,
        chain: reached.has('hash-chain'),
        keygen: reached.has('keygen'),
        digits: reached.has('digits'),
        sign: reached.has('sign'),
        verify: reached.has('verify-ots'),
        tree: reached.has('merkle-tree'),
        path: reached.has('auth-path'),
        root: reached.has('verify-root'),
        state: reached.has('state'),
        slh: reached.has('fors'),
        hypertree: reached.has('hypertree'),
        randomized: reached.has('randomized-leaf'),
        parameters: reached.has('parameters'),
    };
    const { leaf, slh } = artifacts;
    const ariaLabel = view.slh
        ? `SLH-DSA-${slh.set.id} schematic: ${slh.set.d} layers of XMSS trees of height ` +
          `${slh.sizes.hPrime} above ${slh.set.k} FORS trees, with signature bytes by part.`
        : `Hash-based signature diagram: the 10 Winternitz chains of one-time key ${leaf}, ` +
          `and an 8-leaf Merkle tree with leaf ${leaf}, its authentication path and the root.`;

    return (
        <svg
            className="hs-stage"
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            role="img"
            aria-label={ariaLabel}
        >
            {view.slh ? (
                <SlhDsa view={view} artifacts={artifacts} />
            ) : (
                <>
                    <Chains view={view} artifacts={artifacts} />
                    <MerkleTree view={view} artifacts={artifacts} />
                </>
            )}
        </svg>
    );
}
