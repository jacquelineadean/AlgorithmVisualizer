import { defineVisualization } from '../registry';
import { buildMldsaTrace } from './trace';
import { SOURCES } from './sources';
import MldsaVisualizer from './MldsaVisualizer';

export default defineVisualization({
    id: 'mldsa',
    Visualizer: MldsaVisualizer,
    buildTrace: buildMldsaTrace,
    sources: SOURCES,
    gateFixtures: () => [
        { message: 'PQC', keySeed: 3, signSeed: 22, skipRejection: false },
        { message: 'PQC', keySeed: 3, signSeed: 22, skipRejection: true },
        { message: 'Fiat-Shamir with aborts', keySeed: 1, signSeed: 2, skipRejection: false },
        { message: 'Fiat-Shamir with aborts', keySeed: 1, signSeed: 31, skipRejection: true },
        { message: 'sign me', keySeed: 1, signSeed: 3, skipRejection: false },
    ],
});
