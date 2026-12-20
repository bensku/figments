/**
 * Error response from Figments API.
 */
export class ApiError extends Error {
    constructor(
        readonly status: number,
        message: string,
    ) {
        super(message);
        this.name = 'ApiError';
    }
}

/**
 * Makes a request to Figments API. Bodies are always JSON, which server
 * requires to be slightly safer against CSRF.
 * @param method HTTP method.
 * @param path Path of endpoint, e.g. /api/projects.
 * @param body Request body, for POST.
 * @returns Response body, or undefined if there is none.
 * @throws ApiError if the server responded with an error.
 */
export async function apiRequest<T = undefined>(
    method: 'POST' | 'DELETE',
    path: string,
    body?: unknown,
): Promise<T> {
    const response = await fetch(path, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
    });
    if (!response.ok) {
        let message = `request failed with status ${response.status}`;
        try {
            const data = (await response.json()) as { error?: string };
            message = data.error ?? message;
        } catch {
            // Not from our API, e.g. a proxy error page
        }
        throw new ApiError(response.status, message);
    }
    if (response.status === 202 || response.status === 204) {
        return undefined as T;
    }
    return (await response.json()) as T;
}
