import { ZodError, type z } from 'zod';
import { AccessDenied } from '@/auth/acl';
import { NotAuthenticated } from '@/auth/hook';
import { InvalidId } from '@/auth/user';

/**
 * Error that is sent to client as a response with given status.
 */
export class HttpError extends Error {
    constructor(
        readonly status: number,
        message: string,
    ) {
        super(message);
        this.name = 'HttpError';
    }
}

/**
 * Wraps an API route handler, so that errors become responses with
 * appropriate status codes, with their message as `{ error }` JSON.
 */
export function api<R extends Request>(
    handler: (req: R) => Promise<Response>,
): (req: R) => Promise<Response> {
    return async (req) => {
        try {
            return await handler(req);
        } catch (e) {
            if (e instanceof HttpError) {
                return Response.json(
                    { error: e.message },
                    { status: e.status },
                );
            }
            if (e instanceof NotAuthenticated) {
                console.warn('Authentication failed', e.cause);
                return Response.json({ error: e.message }, { status: 401 });
            }
            if (e instanceof AccessDenied) {
                return Response.json({ error: e.message }, { status: 403 });
            }
            if (e instanceof InvalidId) {
                return Response.json({ error: e.message }, { status: 400 });
            }
            if (e instanceof ZodError || e instanceof SyntaxError) {
                // Invalid JSON or request body
                return Response.json(
                    { error: 'invalid request' },
                    { status: 400 },
                );
            }
            console.error('Request to', new URL(req.url).pathname, 'failed', e);
            return Response.json({ error: 'internal error' }, { status: 500 });
        }
    };
}

/**
 * Reads JSON body of a request. content-type must also be JSON!
 * @param req The request.
 * @param schema Schema of the body.
 */
export async function readJson<T extends z.ZodType>(
    req: Request,
    schema: T,
): Promise<z.output<T>> {
    const type = req.headers.get('content-type')?.split(';')[0]?.trim();
    if (type !== 'application/json') {
        throw new HttpError(415, 'expected JSON');
    }
    return schema.parse(await req.json());
}
