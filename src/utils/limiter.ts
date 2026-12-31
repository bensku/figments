/**
 * Creates a function that runs other functions, but only so many at once.
 * Others wait for their turn.
 * @param maxRunning How many functions can be running.
 * @returns Runs a function when there are not too many others running, unless
 * the signal has been aborted by then.
 */
export function limiter(maxRunning: number) {
    let running = 0;
    const waiting: (() => void)[] = [];

    return async <T>(
        signal: AbortSignal,
        run: () => Promise<T>,
    ): Promise<T> => {
        if (running >= maxRunning) {
            // Whoever finishes gives its place to us
            await new Promise<void>((resolve) => waiting.push(resolve));
        } else {
            running++;
        }
        try {
            signal.throwIfAborted();
            return await run();
        } finally {
            const next = waiting.shift();
            if (next) {
                next();
            } else {
                running--;
            }
        }
    };
}
