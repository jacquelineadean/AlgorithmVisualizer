import { defineVisualization } from '../registry';
import { buildMigrationMap } from './map';
import { SOURCES } from './sources';
import PqcMigrationVisualizer from './PqcMigrationVisualizer';

export default defineVisualization({
    id: 'pqc-migration',
    Visualizer: PqcMigrationVisualizer,
    buildMap: buildMigrationMap,
    sources: SOURCES,
    gateFixtures: () => [
        { profile: 'saas', crqcYear: 2032, migrationYears: 4 },
        { profile: 'bank', crqcYear: 2029, migrationYears: 7 },
        { profile: 'health', crqcYear: 2040, migrationYears: 1 },
        { profile: 'iot', crqcYear: 2035, migrationYears: 10 },
    ],
});
