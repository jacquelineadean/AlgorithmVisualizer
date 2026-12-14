import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CRQC_YEARS, MIGRATION_YEARS, PROFILES, getProfile } from './model';
import { buildMigrationMap } from './map';
import { SOURCES } from './sources';
import { STAGE_KINDS } from './stages';
import DrilldownInstrument from '../drilldown/DrilldownInstrument';

// Deep-link params, validated, with fallback to the defaults.
const readInitial = (sp) => {
    const crqcYear = Number(sp.get('break'));
    const migrationYears = Number(sp.get('years'));
    return {
        profile: getProfile(sp.get('profile')) ? sp.get('profile') : 'saas',
        crqcYear: CRQC_YEARS.includes(crqcYear) ? crqcYear : 2032,
        migrationYears: MIGRATION_YEARS.includes(migrationYears) ? migrationYears : 4,
    };
};

export default function PqcMigrationVisualizer() {
    const [searchParams] = useSearchParams();
    const [initial] = useState(() => readInitial(searchParams));
    const [profile, setProfile] = useState(initial.profile);
    const [crqcYear, setCrqcYear] = useState(initial.crqcYear);
    const [migrationYears, setMigrationYears] = useState(initial.migrationYears);

    const built = useMemo(() => {
        try {
            return { map: buildMigrationMap({ profile, crqcYear, migrationYears }) };
        } catch (error) {
            return { error: error.message };
        }
    }, [profile, crqcYear, migrationYears]);

    const controls = (
        <>
            <label className="control">
                <span className="control-label">System</span>
                <select value={profile} onChange={(event) => setProfile(event.target.value)}>
                    {PROFILES.map((item) => (
                        <option key={item.id} value={item.id}>
                            {item.label}
                        </option>
                    ))}
                </select>
            </label>
            <label className="control">
                <span className="control-label">Quantum computer arrives</span>
                <select value={crqcYear} onChange={(event) => setCrqcYear(Number(event.target.value))}>
                    {CRQC_YEARS.map((year) => (
                        <option key={year} value={year}>
                            {year}
                        </option>
                    ))}
                </select>
            </label>
            <label className="control">
                <span className="control-label">Migration takes</span>
                <select
                    value={migrationYears}
                    onChange={(event) => setMigrationYears(Number(event.target.value))}
                >
                    {MIGRATION_YEARS.map((years) => (
                        <option key={years} value={years}>
                            {years} {years === 1 ? 'year' : 'years'}
                        </option>
                    ))}
                </select>
            </label>
            <p className="control-note">
                {getProfile(profile).note} The arrival year is your assumption. Every count and byte
                total below is computed from these three settings.
            </p>
        </>
    );

    return (
        <DrilldownInstrument
            map={built.map}
            error={built.error}
            sources={SOURCES}
            controls={controls}
            stageKinds={STAGE_KINDS}
            urlParams={{ profile, break: crqcYear, years: migrationYears }}
            ariaLabel="Post-quantum migration map"
            evidenceIntro="Every node above cites at least one of these sources, and the per-node gate fails otherwise. Provenance classes:"
        />
    );
}
