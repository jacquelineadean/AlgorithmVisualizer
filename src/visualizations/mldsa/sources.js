// Citation database for ML-DSA. Fiat and Shamir turn an identification
// protocol into a signature. Lyubashevsky adds the abort step that makes the
// idea work over lattices. Bai and Galbraith hash only the high bits of the
// commitment. Dilithium combines these, and FIPS 204 standardizes the result.

export { PROVENANCE } from '../provenance';

export const SOURCES = {
    FIPS204: {
        key: 'FIPS204',
        authors: 'National Institute of Standards and Technology',
        title: 'Module-Lattice-Based Digital Signature Standard',
        venue: 'NIST Federal Information Processing Standards Publication 204',
        year: 2024,
        url: 'https://doi.org/10.6028/NIST.FIPS.204',
    },
    DKLLSS18: {
        key: 'DKLLSS18',
        authors: 'L. Ducas, E. Kiltz, T. Lepoint, V. Lyubashevsky, P. Schwabe, G. Seiler, D. Stehlé',
        title: 'CRYSTALS-Dilithium: A Lattice-Based Digital Signature Scheme',
        venue: 'IACR Transactions on Cryptographic Hardware and Embedded Systems 2018(1), 238-268',
        year: 2018,
        url: 'https://doi.org/10.13154/tches.v2018.i1.238-268',
    },
    LYU09: {
        key: 'LYU09',
        authors: 'V. Lyubashevsky',
        title: 'Fiat-Shamir with Aborts: Applications to Lattice and Factoring-Based Signatures',
        venue: 'ASIACRYPT 2009, LNCS 5912, 598-616',
        year: 2009,
        url: 'https://doi.org/10.1007/978-3-642-10366-7_35',
    },
    LYU12: {
        key: 'LYU12',
        authors: 'V. Lyubashevsky',
        title: 'Lattice Signatures without Trapdoors',
        venue: 'EUROCRYPT 2012, LNCS 7237, 738-755',
        year: 2012,
        url: 'https://doi.org/10.1007/978-3-642-29011-4_43',
    },
    BG14: {
        key: 'BG14',
        authors: 'S. Bai, S. D. Galbraith',
        title: 'An Improved Compression Technique for Signatures Based on Learning with Errors',
        venue: 'CT-RSA 2014, LNCS 8366, 28-47',
        year: 2014,
        url: 'https://doi.org/10.1007/978-3-319-04852-9_2',
    },
    FS86: {
        key: 'FS86',
        authors: 'A. Fiat, A. Shamir',
        title: 'How to Prove Yourself: Practical Solutions to Identification and Signature Problems',
        venue: 'CRYPTO ’86, LNCS 263, 186-194',
        year: 1986,
        url: 'https://doi.org/10.1007/3-540-47721-7_12',
    },
    FIPS1804: {
        key: 'FIPS1804',
        authors: 'National Institute of Standards and Technology',
        title: 'Secure Hash Standard (SHS)',
        venue: 'NIST Federal Information Processing Standards Publication 180-4',
        year: 2015,
        url: 'https://doi.org/10.6028/NIST.FIPS.180-4',
    },
};
