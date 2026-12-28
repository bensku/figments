import z from 'zod';

/**
 * Request to an API of a web search provider.
 */
export interface ApiRequest<T extends z.ZodType> {
    /**
     * Name of the API, for error messages.
     */
    api: string;
    url: string;
    headers: Record<string, string>;
    body: unknown;

    /**
     * What a successful response should have. Only what is needed, because
     * providers may add or change other things.
     */
    response: T;

    /**
     * Aborted when the request should stop.
     */
    signal: AbortSignal;

    /**
     * How long to wait for the response.
     */
    timeoutMs: number;
}

/**
 * Sends a JSON POST request to an API.
 * @returns Validated response.
 * @throws Error If the request failed. Message is safe to show to the model.
 */
export async function postJson<T extends z.ZodType>({
    api,
    url,
    headers,
    body,
    response: schema,
    signal,
    timeoutMs,
}: ApiRequest<T>): Promise<z.output<T>> {
    const timeout = AbortSignal.timeout(timeoutMs);
    let response: Response;
    let text: string;
    try {
        response = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...headers },
            body: JSON.stringify(body),
            signal: AbortSignal.any([signal, timeout]),
        });
        text = await response.text();
    } catch (e) {
        if (timeout.aborted && !signal.aborted) {
            throw new Error(
                `${api} did not respond in ${timeoutMs / 1000} seconds`,
            );
        }
        throw e;
    }

    let json: unknown;
    try {
        json = JSON.parse(text);
    } catch {
        json = undefined; // E.g. HTML error page of a proxy
    }
    if (!response.ok) {
        const reason = errorMessage(json);
        throw new Error(
            `${api} failed with HTTP ${response.status}${reason ? `: ${reason}` : ''}`,
        );
    }
    const result = schema.safeParse(json);
    if (!result.success) {
        throw new Error(
            `${api} returned an unexpected response:\n${z.prettifyError(result.error)}`,
        );
    }
    return result.data;
}

// Staan has one or more messages at top level. Parallel has them there or in
// error, depending on what went wrong.
const ErrorBody = z.union([
    z.object({ error: z.object({ message: z.string() }) }),
    z.object({ message: z.union([z.string(), z.array(z.string())]) }),
]);

function errorMessage(body: unknown): string | undefined {
    const { data } = ErrorBody.safeParse(body);
    if (!data) {
        return undefined;
    }
    const message = 'error' in data ? data.error.message : data.message;
    return Array.isArray(message) ? message.join('; ') : message;
}

/**
 * Reads API key of a provider from environment.
 * @throws Error If it is not set.
 */
export function requireApiKey(env: string): string {
    const key = process.env[env];
    if (!key) {
        throw new Error(
            `${env} is not set, but [tools.web] in configuration needs it`,
        );
    }
    return key;
}
