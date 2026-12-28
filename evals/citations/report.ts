/**
 * Scores saved answers and prints a report as Markdown. See README.md.
 */
import { parseArgs } from 'node:util';
import { createCase, LEVELS, type Level } from './cases';
import { BASELINE, FORMATS, LENIENT_FORMATS } from './formats';
import { createPrompt, promptHash } from './prompt';
import { seededRandom } from './random';
import {
    DEFAULT_RESULTS,
    isComplete,
    type Result,
    readResults,
} from './results';
import { type Score, scoreAnswer } from './score';

const { values: args } = parseArgs({
    options: {
        results: { type: 'string', default: DEFAULT_RESULTS },
        // Prints answers that have problems, for checking the scoring
        problems: { type: 'boolean', default: false },
    },
});

interface Scored extends Result {
    level: Level;
    score: Score;
}

function scoreResult(result: Result): Scored[] {
    const [level, index] = result.case.split('-') as [Level, string];
    const format = FORMATS.find(({ name }) => name === result.format);
    if (!format) {
        return [];
    }
    const testCase = createCase(level, Number(index));
    const prompt = createPrompt(testCase, format);
    if (result.hash !== promptHash(result.model, prompt)) {
        return []; // Cases or instructions have changed since
    }
    const { ids } = prompt;
    const lenient = LENIENT_FORMATS.get(format.name);
    return [format, ...(lenient ? [lenient] : [])].map((scoring) => ({
        ...result,
        format: scoring.name,
        level,
        score: scoreAnswer(result.answer, testCase, ids, scoring),
    }));
}

const sum = (scores: Score[], keys: (keyof Score)[]) =>
    scores.reduce(
        (total, score) => total + keys.reduce((s, key) => s + score[key], 0),
        0,
    );

/**
 * Share of facts that have the right citation, in a place where the reader
 * can tell what it is for. This is an average of answers, because models tend
 * to get the format right or wrong for an entire answer.
 */
function correctRate(scores: Score[]): number {
    const rates = scores
        .filter(({ facts }) => facts > 0)
        .map(({ facts, correct, misplaced }) => (correct + misplaced) / facts);
    return rates.reduce((a, b) => a + b, 0) / (rates.length || 1);
}

/**
 * Estimates 95% confidence interval by resampling. Errors of one answer are
 * not independent of each other, so entire cases are resampled.
 */
function interval<T>(
    items: T[],
    statistic: (items: T[]) => number,
): [number, number] {
    const random = seededRandom(1);
    const samples = Array.from({ length: 2000 }, () =>
        statistic(
            items.map(() => items[Math.floor(random() * items.length)] as T),
        ),
    ).sort((a, b) => a - b);
    return [samples[50] ?? 0, samples[1949] ?? 0];
}

/**
 * What Figments has now; others are compared to it.
 */
const SHIPPED = LENIENT_FORMATS.get(BASELINE.name)?.name;

const percent = (value: number) => (value * 100).toFixed(1);
const range = ([low, high]: [number, number]) =>
    `${percent(low)} to ${percent(high)}`;

function table(header: string[], rows: (string | number)[][]) {
    for (const row of [header, header.map(() => '---'), ...rows]) {
        console.log(`| ${row.join(' | ')} |`);
    }
    console.log();
}

const latest = new Map(
    readResults(args.results)
        .filter(isComplete)
        .map((result) => [result.hash, result]),
);
const results = latest.values().toArray().flatMap(scoreResult);

const models = [...new Set(results.map(({ model }) => model))];
for (const level of ['all levels', ...LEVELS]) {
    const rows: (string | number)[][] = [];
    for (const model of models) {
        const ofModel = results.filter(
            (r) =>
                r.model === model &&
                (level === 'all levels' || r.level === level),
        );
        const baseline = new Map(
            ofModel
                .filter((r) => r.format === SHIPPED)
                .map((r) => [r.case, r.score]),
        );
        const formats = FORMATS.flatMap((format) => {
            const lenient = LENIENT_FORMATS.get(format.name);
            return lenient ? [format, lenient] : [format];
        });
        for (const { name } of formats) {
            const own = ofModel.filter((r) => r.format === name);
            if (own.length === 0) {
                continue;
            }
            const scores = own.map((r) => r.score);
            const pairs = own.flatMap((r) => {
                const other = baseline.get(r.case);
                return other ? [[r.score, other] as const] : [];
            });
            const difference = (items: typeof pairs) =>
                correctRate(items.map(([score]) => score)) -
                correctRate(items.map(([, other]) => other));
            const facts = sum(scores, ['facts']);
            const share = (key: keyof Score) =>
                percent(facts ? sum(scores, [key]) / facts : 0);
            rows.push([
                model.replace(/^.*[:/]/, ''),
                name,
                scores.length,
                scores.filter((s) => s.correct + s.misplaced === s.facts)
                    .length,
                facts,
                `**${percent(correctRate(scores))}** (${range(interval(scores, correctRate))})`,
                name === SHIPPED
                    ? ''
                    : `${percent(difference(pairs))} (${range(interval(pairs, difference))})`,
                scores.filter(({ wrong }) => wrong > 0).length,
                sum(scores, ['wrong']),
                sum(scores, ['invalid']),
                scores.filter(({ malformed }) => malformed > 0).length,
                sum(scores, ['stray']),
                share('misplaced'),
                share('missing'),
                sum(scores, ['omitted']),
                sum(scores, ['definitions']),
            ]);
        }
    }
    if (rows.length > 0) {
        console.log(`## ${level}\n`);
        table(
            [
                'Model',
                'Format',
                'Answers',
                'Perfect',
                'Facts',
                'Correct % (95% CI)',
                'vs. random (lenient), pp',
                'Answers with wrong',
                'Wrong',
                'Invalid',
                'Answers with malformed',
                'Stray',
                'Misplaced %',
                'Missing %',
                'Omitted',
                'Definitions',
            ],
            rows,
        );
    }
}

if (args.problems) {
    for (const { model, format, case: id, score, answer } of results) {
        const { wrong, invalid, malformed, stray, missing } = score;
        if (wrong + invalid + malformed + stray + missing > 0) {
            console.log(
                `### ${model} ${format} ${id}\n${JSON.stringify(score)}\n\n${answer}\n`,
            );
        }
    }
}
