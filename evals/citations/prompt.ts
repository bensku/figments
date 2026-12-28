import type { ModelMessage } from 'ai';
import type { FeatureConfig } from '@/config/schema';
import type { Case } from './cases';
import { type CitationFormat, convertInstructions } from './formats';

const SKILL_PATH = `${import.meta.dir}/../../skills/web-search/SKILL.md`;

/**
 * Gets features to use a model with: as little thinking as it allows. This is
 * cheap, and citations are the most difficult to get right without thinking.
 */
export function modelFeatures(modelId: string): FeatureConfig[] {
    // API of these claims to support disabling thinking, but then rejects it
    const mustThink = modelId.startsWith('mistral:mistral-5-');
    return [
        { feature: 'thinking', value: mustThink },
        { feature: 'thinkingEffort', value: 'low' },
    ];
}

/**
 * Everything that is sent to a model, except for definition of the tool.
 */
export interface Prompt {
    system: string;
    messages: ModelMessage[];
    /** What the tool that finds quotes returns. */
    quotes: string;
    /** Citation ids, in same order as facts of the case. */
    ids: string[];
}

/**
 * Gets the part of web-search skill that tells how to write citations. The
 * rest is about how to get them, which this eval does not test.
 */
export function citingInstructions(skill: string): string {
    const start = skill.indexOf('Then, write the answer');
    const end = skill.indexOf('Only excerpts from `webSearch`');
    if (start === -1 || end < start) {
        throw new Error(
            'citing instructions not found; has the skill changed?',
        );
    }
    return skill
        .slice(start, end)
        .replace('Then, write', 'Write')
        .replaceAll('`cite`', '`find_quotes`')
        .trim();
}

const SKILL = citingInstructions(await Bun.file(SKILL_PATH).text());

export function createPrompt(testCase: Case, format: CitationFormat): Prompt {
    const { facts, earlier, earlierQuestion, question, seed } = testCase;
    const ids = format.ids(facts.length, seed);
    const messages: ModelMessage[] = [];
    if (earlierQuestion) {
        const lines = facts
            .slice(0, earlier)
            .map(({ quote }, i) => `- ${quote}${format.marker(ids[i] ?? '')}`);
        messages.push(
            { role: 'user', content: earlierQuestion },
            { role: 'assistant', content: lines.join('\n') },
        );
    }
    messages.push({ role: 'user', content: question });

    // Like what js tool prints for results of cite tool. Quotes are printed one
    // by one, because Bun leaves out items after the 100th from arrays.
    const quotes = facts
        .map(({ quote }, i) => ({ id: ids[i], quote }))
        .slice(earlier)
        .map((quote) => Bun.inspect(quote));
    const note = earlier
        ? 'Quotes that you have not cited earlier in this conversation:\n'
        : '';
    return {
        system: `You are a helpful assistant. Before you answer, call \`find_quotes\` once to get quotes from web pages about the topic. They are the only source you have, and they are correct.

# Citing sources
${convertInstructions(SKILL, format)}`,
        messages,
        quotes: `${note}[\n${quotes.join(',\n')}\n]`,
        ids,
    };
}

/**
 * Hashes everything that affects what a model answers. Saved answers with
 * other hashes are from older versions of this eval.
 */
export function promptHash(modelId: string, prompt: Prompt): string {
    return Bun.hash(
        JSON.stringify([modelId, modelFeatures(modelId), prompt]),
    ).toString(36);
}
