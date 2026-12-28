import { pick, seededRandom, shuffled } from './random';

/**
 * How difficult a case is.
 * normal: Some quotes, most of them needed.
 * hard: Many similar quotes, of which some are needed. Quotes also have
 * numbers that could be confused with numeric ids.
 * extreme: Like hard, but with more of everything than is realistic. This is
 * for finding differences between models that make no mistakes in the others.
 */
export const LEVELS = ['normal', 'hard', 'extreme'] as const;
export type Level = (typeof LEVELS)[number];

interface LevelConfig {
    companies: number;
    metrics: number;
    years: number[];
    askedCompanies: number;
    askedMetrics: number;
    /** Whether to have quotes that are easy to confuse with each other. */
    confusing: boolean;
    firstSeed: number;
}

const LEVEL_CONFIGS: Record<Level, LevelConfig> = {
    normal: {
        companies: 3,
        metrics: 2,
        years: [2022, 2023],
        askedCompanies: 2,
        askedMetrics: 2,
        confusing: false,
        firstSeed: 0,
    },
    hard: {
        companies: 5,
        metrics: 3,
        years: [2021, 2022, 2023],
        askedCompanies: 3,
        askedMetrics: 2,
        confusing: true,
        firstSeed: 1_000_000,
    },
    extreme: {
        companies: 8,
        metrics: 3,
        years: [2019, 2020, 2021, 2022, 2023],
        askedCompanies: 4,
        askedMetrics: 3,
        confusing: true,
        firstSeed: 2_000_000,
    },
};

const STYLES = ['prose', 'bullets', 'table', 'analysis'] as const;
type Style = (typeof STYLES)[number];

/**
 * Something that a quote says. All facts are made up, so that models can't
 * know them, and each has a value that no other fact of the case has.
 */
export interface Fact {
    company: string;
    metric: string;
    year: number;
    /** Part of the company that this is about, if not all of it. */
    segment?: string;
    /** Value as it is written in the quote, e.g. 412.7 or 3,418. */
    value: string;
    quote: string;
}

export interface Case {
    id: string;
    level: Level;
    style: Style;
    seed: number;
    /** All facts; index of a fact is also index of its citation id. */
    facts: Fact[];
    /** How many of the facts, from the first one, an earlier reply cited. */
    earlier: number;
    /** Indices of facts that the answer should have. */
    requested: number[];
    /** Question that the earlier reply answered, if there is one. */
    earlierQuestion?: string;
    question: string;
}

const COMPANIES = [
    'Velmora',
    'Kestrane',
    'Ostravik',
    'Lumeris',
    'Tarnholt',
    'Brisca',
    'Quillon',
    'Saltmere',
    'Nordhaven',
    'Pellworth',
    'Iskander',
    'Dovrefors',
];

const METRICS = [
    { name: 'revenue', unit: (v: string) => `€${v} million`, decimal: true },
    {
        name: 'order intake',
        unit: (v: string) => `€${v} million`,
        decimal: true,
    },
    { name: 'headcount', unit: (v: string) => `${v} people`, decimal: false },
];

const SEGMENTS = ['Nordic unit', 'logistics arm', 'retail division'];

const TEMPLATES = [
    (s: string, m: string, v: string, y: number) =>
        `${s} ${m} was ${v} in ${y}`,
    (s: string, m: string, v: string, y: number) =>
        `In ${y}, ${s} ${m} came to ${v}, according to the annual report`,
    (s: string, m: string, v: string, y: number) =>
        `For ${y}, the company put ${s} ${m} at ${v}`,
    (s: string, m: string, v: string, y: number) =>
        `${s} ${m} reached ${v} by the end of ${y}`,
];

const STYLE_REQUESTS: Record<Style, string> = {
    prose: 'Write it as a few paragraphs of flowing text.',
    bullets: 'Write it as a bulleted list, grouped however makes sense.',
    table: 'Put the figures in a Markdown table, and add a short comment after it.',
    analysis:
        'Write a short analysis: start with the most interesting changes, comparing companies with each other rather than going through them one at a time.',
};

function list(items: (string | number)[]): string {
    return items.length > 1
        ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`
        : String(items[0]);
}

/**
 * Creates a value that has not been used yet.
 * @param near Value that the new one should be plausible with, e.g. that of
 * previous year. Otherwise, models would suspect that the data is wrong.
 */
function newValue(
    decimal: boolean,
    near: number,
    used: Set<string>,
    random: () => number,
): number {
    // Integers are large enough to not look like years or ids
    const [min, max] = decimal ? [100, 999] : [3000, 9999];
    for (;;) {
        const value = Math.min(
            max,
            Math.max(min, Math.floor(near * (0.85 + random() * 0.35))),
        );
        const exact = decimal
            ? value + (1 + Math.floor(random() * 9)) / 10
            : value;
        const key = formatValue(exact);
        if (!used.has(key)) {
            used.add(key);
            return exact;
        }
        near = min + random() * (max - min);
    }
}

function formatValue(value: number): string {
    return value.toLocaleString('en-US');
}

export function createCase(level: Level, index: number): Case {
    const config = LEVEL_CONFIGS[level];
    const seed = config.firstSeed + index;
    const random = seededRandom(seed);
    const { years, confusing } = config;
    const style = STYLES[index % STYLES.length] as Style;
    // Half of cases are second turns of a conversation
    const followUp = index % 8 >= 4;

    const companies = shuffled(COMPANIES, random).slice(0, config.companies);
    const metrics = shuffled(METRICS, random).slice(0, config.metrics);

    const used = new Set<string>();
    const facts: Fact[] = [];
    for (const company of companies) {
        for (const metric of metrics) {
            const segment = pick(SEGMENTS, random);
            let previous: number | undefined;
            const initial = metric.decimal
                ? 200 + random() * 600
                : 4000 + random() * 4000;
            for (const year of years) {
                const add = (near: number, segment?: string) => {
                    const number = newValue(metric.decimal, near, used, random);
                    const value = formatValue(number);
                    const subject = segment
                        ? `${company}'s ${segment}'s`
                        : `${company}'s`;
                    let quote = pick(TEMPLATES, random)(
                        subject,
                        metric.name,
                        metric.unit(value),
                        year,
                    );
                    if (confusing && !segment && previous && random() < 0.4) {
                        quote += `, compared to ${metric.unit(formatValue(previous))} a year earlier`;
                    } else if (confusing && random() < 0.5) {
                        quote += `, across its ${2 + Math.floor(random() * 58)} locations`;
                    }
                    facts.push({
                        company,
                        metric: metric.name,
                        year,
                        segment,
                        value,
                        quote: `${quote}.`,
                    });
                    return number;
                };
                previous = add(previous ?? initial);
                if (confusing && year === years.at(-1)) {
                    add(previous / 2, segment);
                }
            }
        }
    }

    const askedCompanies = shuffled(companies, random).slice(
        0,
        config.askedCompanies,
    );
    const askedMetrics = shuffled(metrics, random).slice(
        0,
        config.askedMetrics,
    );
    const isAsked = (fact: Fact) =>
        !fact.segment &&
        askedCompanies.includes(fact.company) &&
        askedMetrics.some((metric) => metric.name === fact.metric);
    const metricNames = list(askedMetrics.map((metric) => metric.name));

    // In follow-ups, facts of all but the last year were in the earlier reply
    const lastYear = years.at(-1) as number;
    const old = followUp
        ? facts.filter((fact) => isAsked(fact) && fact.year !== lastYear)
        : [];
    const ordered = [
        ...old,
        ...shuffled(
            facts.filter((fact) => !old.includes(fact)),
            random,
        ),
    ];
    const exact = 'Give the exact figure for every company and year.';
    return {
        id: `${level}-${index}`,
        level,
        style,
        seed,
        facts: ordered,
        earlier: old.length,
        requested: ordered.flatMap((fact, i) => (isAsked(fact) ? [i] : [])),
        earlierQuestion: followUp
            ? `What were ${metricNames} of ${list(askedCompanies)} in ${list(years.slice(0, -1))}?`
            : undefined,
        question: followUp
            ? `Now look up the same for ${lastYear}, and summarize how ${metricNames} of these companies developed from ${years[0]} to ${lastYear}. ${exact} ${STYLE_REQUESTS[style]}`
            : `How did ${metricNames} of ${list(askedCompanies)} develop from ${years[0]} to ${lastYear}? ${exact} ${STYLE_REQUESTS[style]}`,
    };
}
