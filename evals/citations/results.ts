import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * Answer of a model, with enough details to score it later.
 */
export interface Result {
    model: string;
    format: string;
    case: string;
    /** Hash of everything that affects the answer; see prompt.ts. */
    hash: string;
    answer: string;
    finishReason: string;
    /** How many times the model called the tool. */
    toolCalls: number;
    inputTokens?: number;
    outputTokens?: number;
}

/**
 * Checks if the model finished its answer. It may also have e.g. run out of
 * tokens or answered nothing, which tells nothing about citations.
 */
export function isComplete({ finishReason, answer }: Result): boolean {
    return finishReason === 'stop' && answer.trim() !== '';
}

export const DEFAULT_RESULTS = `${import.meta.dir}/results/results.jsonl`;

export function readResults(path: string): Result[] {
    if (!existsSync(path)) {
        return [];
    }
    return readFileSync(path, 'utf-8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Result);
}

export function appendResult(path: string, result: Result): void {
    mkdirSync(dirname(path), { recursive: true });
    appendFileSync(path, `${JSON.stringify(result)}\n`);
}
