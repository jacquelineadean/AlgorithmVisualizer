import { defineVisualization } from '../registry';
import { buildHashsigTrace } from './trace';
import { SOURCES } from './sources';
import HashsigVisualizer from './HashsigVisualizer';

export default defineVisualization({
    id: 'hashsig',
    Visualizer: HashsigVisualizer,
    buildTrace: buildHashsigTrace,
    sources: SOURCES,
    gateFixtures: () => [
        { message: 'PQC', leaf: 5, seed: 7, forge: false, set: '128s' },
        { message: 'PQC', leaf: 0, seed: 7, forge: true, set: '128f' },
        { message: 'Hash-based signatures, FIPS 205', leaf: 7, seed: 2024, forge: true, set: '256s' },
        { message: 'a', leaf: 3, seed: 0, forge: false, set: '192f' },
    ],
});
