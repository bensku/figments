import { expect, test } from 'bun:test';
import z from 'zod';
import { toolSignature } from './signature';

test('type that JSON schema cannot represent is named with tsType', () => {
    expect(
        toolSignature({
            name: 'download',
            description: 'Downloads a file.',
            input: z.url(),
            output: z.instanceof(Uint8Array).meta({ tsType: 'Uint8Array' }),
            execute: async () => new Uint8Array(),
        }),
    ).toBe(
        '/** Downloads a file. */\ntools.download(input: string): Promise<Uint8Array>',
    );
});
