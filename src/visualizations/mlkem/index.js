import { defineVisualization } from '../registry';
import { buildMlkemTrace } from './trace';
import { SOURCES } from './sources';
import MlkemVisualizer from './MlkemVisualizer';

export default defineVisualization({
    id: 'mlkem',
    Visualizer: MlkemVisualizer,
    buildTrace: buildMlkemTrace,
    sources: SOURCES,
    gateFixtures: () => [
        { q: 3329, eta: 2, seed: 7, tamper: false },
        { q: 3329, eta: 2, seed: 7, tamper: true },
        { q: 97, eta: 6, seed: 3, tamper: false },
        { q: 257, eta: 4, seed: 1234, tamper: true },
    ],
});
