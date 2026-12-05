// Citation database for hash-based signatures. Every trace step references
// at least one of these keys, and the shared evidence gate enforces it.
// Provenance classes are shared site-wide (../provenance.js).

export { PROVENANCE } from '../provenance';

export const SOURCES = {
    LAMPORT79: {
        key: 'LAMPORT79',
        authors: 'L. Lamport',
        title: 'Constructing Digital Signatures from a One Way Function',
        venue: 'SRI International Technical Report CSL-98',
        year: 1979,
        url: 'https://www.microsoft.com/en-us/research/publication/constructing-digital-signatures-one-way-function/',
    },
    MERKLE89: {
        key: 'MERKLE89',
        authors: 'R. C. Merkle',
        title: 'A Certified Digital Signature',
        venue: 'CRYPTO ’89, LNCS 435',
        year: 1989,
        url: 'https://doi.org/10.1007/0-387-34805-0_21',
    },
    HULSING13: {
        key: 'HULSING13',
        authors: 'A. Hülsing',
        title: 'W-OTS+: Shorter Signatures for Hash-Based Signature Schemes',
        venue: 'AFRICACRYPT 2013, LNCS 7918',
        year: 2013,
        url: 'https://doi.org/10.1007/978-3-642-38553-7_10',
    },
    SPHINCS15: {
        key: 'SPHINCS15',
        authors:
            'D. J. Bernstein, D. Hopwood, A. Hülsing, T. Lange, R. Niederhagen, L. Papachristodoulou, M. Schneider, P. Schwabe, Z. Wilcox-O’Hearn',
        title: 'SPHINCS: Practical Stateless Hash-Based Signatures',
        venue: 'EUROCRYPT 2015, LNCS 9056',
        year: 2015,
        url: 'https://doi.org/10.1007/978-3-662-46800-5_15',
    },
    SPHINCSPLUS19: {
        key: 'SPHINCSPLUS19',
        authors: 'D. J. Bernstein, A. Hülsing, S. Kölbl, R. Niederhagen, J. Rijneveld, P. Schwabe',
        title: 'The SPHINCS+ Signature Framework',
        venue: 'ACM CCS 2019',
        year: 2019,
        url: 'https://doi.org/10.1145/3319535.3363229',
    },
    FIPS205: {
        key: 'FIPS205',
        authors: 'National Institute of Standards and Technology',
        title: 'Stateless Hash-Based Digital Signature Standard',
        venue: 'NIST FIPS 205',
        year: 2024,
        url: 'https://doi.org/10.6028/NIST.FIPS.205',
    },
    SP800208: {
        key: 'SP800208',
        authors: 'D. A. Cooper, D. C. Apon, Q. H. Dang, M. S. Davidson, M. J. Dworkin, C. A. Miller',
        title: 'Recommendation for Stateful Hash-Based Signature Schemes',
        venue: 'NIST Special Publication 800-208',
        year: 2020,
        url: 'https://doi.org/10.6028/NIST.SP.800-208',
    },
    RFC8391: {
        key: 'RFC8391',
        authors: 'A. Hülsing, D. Butin, S. Gazdag, J. Rijneveld, A. Mohaisen',
        title: 'XMSS: eXtended Merkle Signature Scheme',
        venue: 'IRTF RFC 8391',
        year: 2018,
        url: 'https://www.rfc-editor.org/rfc/rfc8391',
    },
    RFC8554: {
        key: 'RFC8554',
        authors: 'D. McGrew, M. Curcio, S. Fluhrer',
        title: 'Leighton-Micali Hash-Based Signatures',
        venue: 'IRTF RFC 8554',
        year: 2019,
        url: 'https://www.rfc-editor.org/rfc/rfc8554',
    },
    FIPS1804: {
        key: 'FIPS1804',
        authors: 'National Institute of Standards and Technology',
        title: 'Secure Hash Standard (SHS)',
        venue: 'NIST FIPS 180-4',
        year: 2015,
        url: 'https://doi.org/10.6028/NIST.FIPS.180-4',
    },
};
