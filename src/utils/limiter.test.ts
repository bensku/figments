import { expect, test } from 'bun:test';
import { limiter } from './limiter';

test('runs only so many functions at once', async () => {
    const limited = limiter(2);
    const { signal } = new AbortController();
    let running = 0;
    let most = 0;
    const results = await Promise.allSettled(
        [1, 2, 3, 4, 5].map((i) =>
            limited(signal, async () => {
                most = Math.max(most, ++running);
                await Bun.sleep(1);
                running--;
                if (i === 2) {
                    throw new Error('failed');
                }
                return i;
            }),
        ),
    );
    expect(most).toBe(2);
    // Failures must give their place to others, too
    expect(
        results.map((r) => (r.status === 'fulfilled' ? r.value : 'failed')),
    ).toEqual([1, 'failed', 3, 4, 5]);
});

test('does not run functions that were aborted while waiting', async () => {
    const limited = limiter(1);
    const controller = new AbortController();
    const first = limited(new AbortController().signal, () => Bun.sleep(1));
    let ran = false;
    const second = limited(controller.signal, async () => {
        ran = true;
    });
    controller.abort(new Error('stopped'));
    await expect(second).rejects.toThrow('stopped');
    await first;
    expect(ran).toBe(false);
});
