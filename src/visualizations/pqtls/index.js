import { defineVisualization } from '../registry';
import { buildPqtlsTrace } from './trace';
import { SOURCES } from './sources';
import PqtlsVisualizer from './PqtlsVisualizer';

export default defineVisualization({
    id: 'pqtls',
    Visualizer: PqtlsVisualizer,
    buildTrace: buildPqtlsTrace,
    sources: SOURCES,
    gateFixtures: () => [
        // Classical baseline.
        { group: 'X25519', signature: 'ecdsa-p256', transport: 'tcp' },
        // Hybrid key exchange, classical certificates: the common deployment.
        { group: 'X25519MLKEM768', signature: 'ecdsa-p256', transport: 'tcp' },
        // Pure ML-KEM.
        { group: 'MLKEM768', signature: 'rsa-2048', transport: 'quic' },
        // Post-quantum signatures.
        { group: 'X25519MLKEM768', signature: 'ml-dsa-44', transport: 'tcp' },
        { group: 'SecP384r1MLKEM1024', signature: 'slh-dsa-sha2-128s', transport: 'quic' },
        { group: 'SecP256r1MLKEM768', signature: 'fn-dsa-512', transport: 'quic' },
    ],
});
