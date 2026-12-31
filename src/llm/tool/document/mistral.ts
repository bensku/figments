import z from 'zod';
import { postJson, requireApiKey } from '../http';
import type { OcrProvider } from './api';

// See https://docs.mistral.ai/api/endpoint/ocr
// AI SDK doesn't support this; it can only show documents to chat models

const DEFAULT_BASE_URL = 'https://api.mistral.ai/v1';
const MODEL = 'mistral-ocr-latest';

const OcrResponse = z.object({
    pages: z.array(
        z.object({
            index: z.number(), // Starts from 0
            markdown: z.string(),
            images: z.array(z.object({ id: z.string() })),
        }),
    ),
});

export function mistralOcr(baseUrl = DEFAULT_BASE_URL): OcrProvider {
    const apiKey = requireApiKey('MISTRAL_API_KEY', '[tools.extract]');
    return {
        maxBytes: 50_000_000,
        extract: async (document, pages, signal) => {
            const base64 = Buffer.from(
                document.buffer,
                document.byteOffset,
                document.byteLength,
            ).toString('base64');
            const response = await postJson({
                api: 'Mistral OCR API',
                url: `${baseUrl.replace(/\/+$/, '')}/ocr`,
                headers: { Authorization: `Bearer ${apiKey}` },
                body: {
                    model: MODEL,
                    document: {
                        type: 'document_url',
                        // Actual type is detected from content, and may be
                        // anything, even an image. But this must have some type
                        // that is supported.
                        document_url: `data:application/pdf;base64,${base64}`,
                    },
                    pages: pages?.map((number) => number - 1),
                    include_blocks: false,
                },
                response: OcrResponse,
                signal,
                // Must be less than how long code in sandbox can run
                timeoutMs: 240_000,
            });
            return response.pages.map(({ index, markdown, images }) => ({
                number: index + 1,
                // We don't have the images, so links to them would be broken
                content: images.reduce(
                    (text, { id }) =>
                        text.replaceAll(`![${id}](${id})`, '[image]'),
                    markdown,
                ),
            }));
        },
    };
}
