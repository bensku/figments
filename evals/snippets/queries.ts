export interface Query {
    query: string;
    /**
     * Matches text that answers the query. Left out if the answer changes over
     * time or the query is not a simple question.
     */
    answer?: RegExp;
}

/**
 * Queries like those that models write: mostly simple facts, because those are
 * what could be answered without fetching pages.
 */
export const QUERIES: Query[] = [
    { query: 'Kalevala first published year', answer: /\b1835\b/ },
    {
        query: 'Mount Everest height 2020 survey',
        answer: /8[,. ]?848[.,]86/,
    },
    {
        query: 'Voyager 1 launch date',
        answer: /Sept?(ember|\.)? 5,? 1977|5 Sept?(ember|\.)? 1977/i,
    },
    // Replaced RFC 8446 in July 2026, so old pages have the wrong answer
    { query: 'TLS 1.3 RFC number', answer: /\b9846\b/ },
    {
        query: 'PostgreSQL max_connections default value',
        answer: /(default|max_connections).{0,60}\b100\b/is,
    },
    { query: 'HTTP 418 teapot original RFC', answer: /\b2324\b/ },
    {
        query: 'SQLite maximum database size',
        answer: /\b281 (TB|terabytes)/i,
    },
    {
        query: 'Rust 1.0 release date',
        answer: /May 15,? 2015|15 May 2015|2015-05-15/i,
    },
    {
        query: 'ethanol boiling point celsius',
        answer: /\b78([.,]\d+)? ?(°|º|degrees|C\b)/i,
    },
    {
        query: 'caesium-137 half-life years',
        answer: /\b30([.,]\d+)? ?(years|yr?\b|a\b)/i,
    },
    {
        query: 'GDPR maximum fine percent turnover',
        answer: /\b4 ?(%|percent|per cent)/i,
    },
    { query: 'bun sqlite enable WAL mode', answer: /journal_mode/i },
    { query: 'Helsingin metro avattiin vuonna', answer: /\b1982\b/ },
    // 1328 m is a common mistake; that point is in Norway
    {
        query: 'Halti korkeus Suomen korkein kohta',
        answer: /\b1\s?32(4|3[.,]6)\b/,
    },
    {
        query: 'arvonlisäverokanta 25,5 prosenttia voimaan',
        answer: /\b1\.9\.2024|syyskuu\p{L}* (alusta )?2024/iu,
    },
    { query: 'ECB interest rate decision December 2026' },
    { query: 'latest stable Linux kernel release' },
    { query: 'Yjs garbage collection deleted content' },
    { query: 'heat pump efficiency cold climate study' },
    { query: 'EU:n tekoälyasetus soveltaminen aikataulu' },
];
