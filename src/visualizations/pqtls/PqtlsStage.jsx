import ProtocolStage from '../protocol/ProtocolStage';
import './PqtlsStage.css';

// The handshake on the shared protocol stage, with a byte budget band below.
// Top: client, server and Eve, with key share tokens that carry byte counts.
// Bottom: the server's first flight drawn against the transport's send limit.
// Both parts read trace artifacts and the reached step ids. Neither computes.

const n = (value) => value.toLocaleString('en-US');

const CLIENT_STEPS = ['client-hello', 'component-secrets', 'concatenate', 'key-schedule', 'one-unbroken'];
const SERVER_STEPS = [
    'server-selects',
    'server-hello',
    'component-secrets',
    'concatenate',
    'key-schedule',
    'one-unbroken',
    'certificate',
    'flight-budget',
];

// Band geometry (viewBox 760×96): the bar spans x = 20 … 740 at y = 26 … 46.
const BAR_X = 20;
const BAR_WIDTH = 720;
const BAR_Y = 26;
const BAR_HEIGHT = 20;

function BudgetBand({ has, flight, budget }) {
    const scaleMax = Math.max(flight.bytes, budget.limitBytes) * 1.02;
    const toX = (byteCount) => BAR_X + (byteCount / scaleMax) * BAR_WIDTH;

    let offset = 0;
    const segments = [
        { id: 'keyshare', label: 'key share', bytes: flight.keyShareBytes, on: has('server-hello') },
        { id: 'signatures', label: 'signatures', bytes: flight.signaturesBytes, on: has('certificate') },
        { id: 'publickeys', label: 'public keys', bytes: flight.publicKeysBytes, on: has('certificate') },
        {
            id: 'other',
            label: 'other',
            bytes: flight.serverHelloBytes + flight.otherBytes,
            on: has('flight-budget'),
        },
    ].map((segment) => {
        const placed = { ...segment, x: toX(offset), width: toX(offset + segment.bytes) - toX(offset) };
        offset += segment.bytes;
        return placed;
    });

    const judged = has('flight-budget');
    const shownBytes = segments.filter((segment) => segment.on).reduce((sum, s) => sum + s.bytes, 0);
    const trips = `${budget.extraRoundTrips} extra round trip${budget.extraRoundTrips === 1 ? '' : 's'}`;
    // The verdict text stays empty until the budget step. Its space is reserved.
    const verdict = !judged
        ? ''
        : budget.fits
          ? `fits the ${budget.limitName}, ${trips}`
          : `over by ${n(budget.overBytes)} B, ${trips}`;

    // One marker per send boundary the flight reaches: the limit itself, then
    // the total sendable after each extra round trip. A label sits right of
    // its tick, or left when the frame edge is too close. One 10px mono
    // character is about 6.1 units wide.
    const placeLabel = (x, text) =>
        x + 4 + text.length * 6.1 <= BAR_X + BAR_WIDTH
            ? { x: x + 4, anchor: 'start' }
            : { x: x - 4, anchor: 'end' };
    const markers = budget.boundaries
        .map((bytes, trip) => ({
            bytes,
            trip,
            x: toX(bytes),
            text:
                trip === 0
                    ? `${budget.limitName} ${n(bytes)} B`
                    : `+${trip} round trip${trip === 1 ? '' : 's'}: ${n(bytes)} B`,
        }))
        .filter((marker) => marker.trip === 0 || marker.bytes < flight.bytes)
        .map((marker) => ({ ...marker, label: placeLabel(marker.x, marker.text) }));

    return (
        <svg
            className="pqtls-budget"
            viewBox="0 0 760 96"
            role="img"
            aria-label={`Byte budget: the server's first flight is ${n(flight.bytes)} bytes against a ${budget.limitName} of ${n(budget.limitBytes)} bytes, ${trips}.`}
        >
            <text className="budget-caption" x={BAR_X} y="14">
                Server first flight
            </text>
            <text className="budget-total" x={BAR_X + 150} y="14">
                {judged ? `${n(flight.bytes)} B` : `${n(shownBytes)} B so far`}
            </text>
            <text
                className={`budget-verdict${judged ? (budget.fits ? ' fits' : ' over') : ''}`}
                x={BAR_X + BAR_WIDTH}
                y="14"
                textAnchor="end"
            >
                {verdict}
            </text>

            <rect className="budget-track" x={BAR_X} y={BAR_Y} width={BAR_WIDTH} height={BAR_HEIGHT} rx="3" />
            {segments.map((segment) => (
                <rect
                    key={segment.id}
                    className={`budget-seg ${segment.id}${segment.on ? '' : ' pending'}`}
                    x={segment.x}
                    y={BAR_Y}
                    width={Math.max(segment.width, 1)}
                    height={BAR_HEIGHT}
                />
            ))}

            {markers.map((marker) => (
                <g key={marker.trip}>
                    <line
                        className={marker.trip === 0 ? 'budget-limit' : 'budget-boundary'}
                        x1={marker.x}
                        y1={BAR_Y - 6}
                        x2={marker.x}
                        y2={BAR_Y + BAR_HEIGHT + 6}
                    />
                    <text
                        className="budget-label"
                        x={marker.label.x}
                        y={BAR_Y + BAR_HEIGHT + 18}
                        textAnchor={marker.label.anchor}
                    >
                        {marker.text}
                    </text>
                </g>
            ))}

            {segments.map((segment, index) => (
                <g key={segment.id} transform={`translate(${BAR_X + index * 180} 78)`}>
                    <rect className={`budget-swatch ${segment.id}`} width="10" height="10" rx="2" />
                    <text className="budget-legend" x="16" y="9">
                        {`${segment.label} ${n(segment.bytes)} B`}
                    </text>
                </g>
            ))}
        </svg>
    );
}

export default function PqtlsStage({ steps, stepIndex, artifacts }) {
    const reached = new Set(steps.slice(0, stepIndex + 1).map((step) => step.id));
    const has = (id) => reached.has(id);
    const currentId = steps[stepIndex].id;

    const { group, signature, transport, keyShare, secret, auth, flight, budget } = artifacts;
    const { recordNow, impersonation } = artifacts;
    const kem = secret.parts.find((part) => part.family === 'kem');
    const ecdh = secret.parts.find((part) => part.family === 'ecdh');
    const code = `0x${group.codepoint.toString(16).toUpperCase().padStart(4, '0')}`;

    const secretRows = (side) =>
        has('component-secrets')
            ? secret.parts.map((part) => ({
                  id: `${side}-secret-${part.id}`,
                  text: `${part.name} secret: ${part.bytes} B`,
              }))
            : [];
    const sharedRows = (side) => [
        ...(has('concatenate')
            ? [{ id: `${side}-shared`, text: `shared_secret: ${secret.bytes} B`, tone: 'shared' }]
            : []),
        ...(has('key-schedule')
            ? [{ id: `${side}-keys`, text: 'handshake keys derived', tone: 'shared' }]
            : []),
    ];

    const clientRows = [
        ...(has('client-hello')
            ? [{ id: 'client-sent', text: `sent key_share: ${n(keyShare.client)} B` }]
            : []),
        ...(has('server-hello')
            ? [{ id: 'client-got', text: `got key_share: ${n(keyShare.server)} B` }]
            : []),
        ...secretRows('client'),
        ...sharedRows('client'),
        ...(has('certificate')
            ? [{ id: 'client-verify', text: `checks ${auth.signatureCount} signatures` }]
            : []),
    ];

    const serverRows = [
        ...(has('server-selects')
            ? [{ id: 'server-picked', text: kem ? `${code}: key check passed` : `picked group ${code}` }]
            : []),
        ...(has('server-hello')
            ? [{ id: 'server-sent', text: `sent key_share: ${n(keyShare.server)} B` }]
            : []),
        ...secretRows('server'),
        ...sharedRows('server'),
        ...(has('certificate')
            ? [{ id: 'server-auth', text: `sent ${n(auth.bytes)} B of auth` }]
            : []),
    ];

    const badge = (label) => ({ label, width: Math.round(label.length * 6.2 + 20) });
    const serverBadge = has('certificate')
        ? badge(`cert key: ${signature.name}`)
        : has('server-selects') && ecdh
          ? badge('keeps private key')
          : undefined;

    const tokens = [];
    if (has('client-hello')) {
        tokens.push({
            id: 'client-share',
            tone: 'public',
            label: `share ${n(keyShare.client)} B →`,
            width: 120,
            x: has('server-selects') ? 396 : 252,
            y: 66,
        });
    }
    if (has('server-hello')) {
        tokens.push({
            id: 'server-share',
            tone: 'public',
            label: `← share ${n(keyShare.server)} B`,
            width: 120,
            x: has('component-secrets') ? 252 : 396,
            y: 98,
        });
    }
    if (has('certificate')) {
        tokens.push({
            id: 'auth',
            tone: 'cipher',
            label: `← auth ${n(auth.bytes)} B`,
            width: 120,
            x: has('flight-budget') ? 252 : 396,
            y: 164,
        });
    }

    let eveSees = 'recording every packet';
    if (has('client-hello')) eveSees = `recorded ${n(keyShare.client)} B key share`;
    if (has('server-hello')) {
        eveSees = `recorded shares: ${n(keyShare.client)} B + ${n(keyShare.server)} B`;
    }
    if (has('record-now')) {
        eveSees = recordNow.sessionKeysRecovered
            ? `later: Shor recovers the ${ecdh.name} secret`
            : ecdh
              ? `later: ${ecdh.name} falls, ${kem.name} holds`
              : `later: ${kem.name} holds against Shor`;
    }
    if (currentId === 'live-impersonation') {
        eveSees = impersonation.possibleWithQuantumComputer
            ? `forging ${signature.name} needs a quantum computer`
            : `cannot forge ${signature.name} with Shor`;
    }

    return (
        <div className="pqtls-stage">
            <ProtocolStage
                ariaLabel={`Protocol diagram: a TLS 1.3 handshake with ${group.name} key exchange and ${signature.name} certificates over ${transport.name}, recorded by Eve.`}
                channelLabel={`public network (${transport.name})`}
                left={{
                    name: 'CLIENT',
                    role: 'offers groups, sends a key share',
                    rows: clientRows,
                    current: CLIENT_STEPS.includes(currentId),
                    badge: has('client-hello') ? badge('keeps private keys') : undefined,
                }}
                right={{
                    name: 'SERVER',
                    role: 'picks a group, signs the handshake',
                    rows: serverRows,
                    current: SERVER_STEPS.includes(currentId),
                    badge: serverBadge,
                }}
                eve={{ sees: eveSees }}
                tokens={tokens}
            />
            <BudgetBand has={has} flight={flight} budget={budget} />
        </div>
    );
}
