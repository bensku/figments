/**
 * Asks models questions that need citations, and saves their answers. See
 * README.md. This calls real models, which costs money!
 */
import { parseArgs } from 'node:util';
import { generateText, isStepCount, tool } from 'ai';
import z from 'zod';
import { featureCallOptions } from '@/llm/feature/adapter';
import { MODEL_MAP, type Model } from '@/llm/model';
import { type Case, createCase, LEVELS, type Level } from './cases';
import { type CitationFormat, FORMATS } from './formats';
import { createPrompt, modelFeatures, type Prompt, promptHash } from './prompt';
import {
    appendResult,
    DEFAULT_RESULTS,
    isComplete,
    type Result,
    readResults,
} from './results';

const { values: args } = parseArgs({
    options: {
        model: { type: 'string', multiple: true, default: [] },
        format: { type: 'string', multiple: true, default: [] },
        level: { type: 'string', multiple: true, default: [...LEVELS] },
        cases: { type: 'string', default: '20' },
        concurrency: { type: 'string', default: '4' },
        results: { type: 'string', default: DEFAULT_RESULTS },
        'dry-run': { type: 'boolean', default: false },
    },
});

interface Job {
    model: Model;
    format: CitationFormat;
    testCase: Case;
    prompt: Prompt;
    hash: string;
}

/**
 * Finds a model. Discovery of models may still be in progress.
 */
async function getModel(id: string): Promise<Model> {
    for (let i = 0; i < 60; i++) {
        const model = MODEL_MAP.get(id);
        if (model) {
            return model;
        }
        await Bun.sleep(500);
    }
    throw new Error(`model ${id} not found`);
}

function createJobs(models: Model[]): Job[] {
    const formats = FORMATS.filter(
        ({ name }) => args.format.length === 0 || args.format.includes(name),
    );
    const cases = args.level.flatMap((level) =>
        Array.from({ length: Number(args.cases) }, (_, i) =>
            createCase(level as Level, i),
        ),
    );
    return models.flatMap((model) =>
        // Case by case, so that an interrupted run has all formats of a case
        cases.flatMap((testCase) =>
            formats.map((format) => {
                const prompt = createPrompt(testCase, format);
                const hash = promptHash(model.id, prompt);
                return { model, format, testCase, prompt, hash };
            }),
        ),
    );
}

async function run({ model, format, testCase, prompt, hash }: Job) {
    let toolCalls = 0;
    const result = await generateText({
        model: model.model,
        ...featureCallOptions(model.config, modelFeatures(model.id)),
        system: prompt.system,
        messages: prompt.messages,
        tools: {
            find_quotes: tool({
                description:
                    'Finds all quotes that are relevant to the question from web pages, and registers them so that you can cite them.',
                inputSchema: z.object({}),
                execute: async () => {
                    toolCalls++;
                    return toolCalls === 1
                        ? prompt.quotes
                        : 'The first call already returned all quotes.';
                },
            }),
        },
        stopWhen: isStepCount(4),
        maxOutputTokens: 24_000,
        maxRetries: 5,
    });
    const output: Result = {
        model: model.id,
        format: format.name,
        case: testCase.id,
        hash,
        answer: result.steps
            .map((step) => step.text)
            .filter(Boolean)
            .join('\n\n'),
        finishReason: result.finishReason,
        toolCalls,
        inputTokens: result.totalUsage.inputTokens,
        outputTokens: result.totalUsage.outputTokens,
    };
    appendResult(args.results, output);
    if (!isComplete(output)) {
        throw new Error(`incomplete answer: ${output.finishReason}`);
    }
}

const models = await Promise.all(args.model.map(getModel));
const done = new Set(
    readResults(args.results)
        .filter(isComplete)
        .map(({ hash }) => hash),
);
const jobs = createJobs(models).filter(({ hash }) => !done.has(hash));

for (const model of models) {
    const own = jobs.filter((job) => job.model === model);
    // Prompt is sent twice: before and after the tool call
    const chars = own.reduce(
        (sum, { prompt }) =>
            sum +
            2 * (prompt.system + JSON.stringify(prompt.messages)).length +
            prompt.quotes.length,
        0,
    );
    console.log(
        `${model.id}: ${own.length} answers to get, about ${Math.round(chars / 4000)}k input tokens`,
    );
}
if (args['dry-run']) {
    process.exit(0);
}

let failed = 0;
// Models have separate rate limits, so each has its own workers
await Promise.all(
    models.map(async (model) => {
        const queue = jobs.filter((job) => job.model === model);
        const worker = async () => {
            for (let job = queue.shift(); job; job = queue.shift()) {
                try {
                    await run(job);
                } catch (e) {
                    failed++;
                    console.warn(
                        `${model.id} ${job.format.name} ${job.testCase.id} failed:`,
                        e instanceof Error ? e.message : e,
                    );
                }
            }
        };
        await Promise.all(
            Array.from({ length: Number(args.concurrency) }, worker),
        );
        console.log(`${model.id} done`);
    }),
);
if (failed > 0) {
    console.log(`${failed} failed; run again to retry them`);
}
process.exit(failed > 0 ? 1 : 0);
