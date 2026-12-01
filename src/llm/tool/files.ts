import { detectMediaType } from '@ai-sdk/provider-utils';
import type { ToolResultPart } from 'ai';
import type z from 'zod';
import type { ModelConfig, ModelProvider } from '@/config/schema';
import type { Model } from '../model';
import { FileToolOutput, type ToolFile } from './file-output';

export { FileToolOutput, type ToolFile };

export function isFileToolOutput(output: unknown): output is FileToolOutput {
    return FileToolOutput.safeParse(output).success;
}

/**
 * Providers whose APIs, as used by AI SDK, always take files in tool results.
 * With others, AI SDK would send the files to the model as base64 text,
 * unless told otherwise; see {@link supportsToolResultFiles}.
 */
const FILE_RESULT_PROVIDERS = new Set<z.infer<typeof ModelProvider>>([
    'anthropic',
    'vertexAnthropic',
    'bedrock',
    'bedrockAnthropic',
    'openai',
    'vertex',
]);

/**
 * Checks if files can be sent to a model in tool results.
 * @param config Model configuration.
 */
export function supportsToolResultFiles(config: ModelConfig): boolean {
    switch (config.provider) {
        case 'openaiCompatible':
            // Not part of original chatcompletions API, so only if configured
            return config.toolResultFiles ?? false;
        case 'openrouter':
            // API schema allows this, but beware, not all models support this (or files at all)
            return config.toolResultFiles ?? true;
        default:
            return FILE_RESULT_PROVIDERS.has(config.provider);
    }
}

/**
 * File types that tools can show to models. These must be safe to serve to
 * browsers, see isInlineMediaType(), and detectMediaType() must know them.
 */
const VIEWABLE_TYPES = [
    'image/png',
    'image/jpeg',
    'image/webp',
    'application/pdf',
];

/**
 * Detects media type of a file from its content. File names are not used,
 * since they are chosen by whoever (e.g. code in sandbox) made the file.
 * @returns Media type, or undefined if tools can't show the file to models.
 */
export function sniffMediaType(data: Uint8Array): string | undefined {
    // Some types that we don't show have signatures that text could start
    // with, e.g. BM of image/bmp; such output must stay text
    const mediaType = detectMediaType({ data });
    return mediaType && VIEWABLE_TYPES.includes(mediaType)
        ? mediaType
        : undefined;
}

/**
 * Gets media types of files that tools can show to a model.
 * @returns Media types, or nothing if tools can't show files to the model.
 */
export function viewableMediaTypes(model: Model): string[] {
    if (!supportsToolResultFiles(model.config)) {
        return [];
    }
    return VIEWABLE_TYPES.filter((mediaType) =>
        model.config.supportedMediaTypes.includes(mediaType),
    );
}

/**
 * Converts tool output with files to what AI SDK sends to the model.
 * @param output Tool output.
 * @param mediaTypes Media types that the model can view, see
 * {@link viewableMediaTypes}. Other files are replaced with a note; the
 * output may be from a different model than the one that gets it now.
 * @param load Loads content of a file. Missing files are replaced with a note.
 */
export async function fileOutputToModel(
    output: FileToolOutput,
    mediaTypes: string[],
    load: (file: ToolFile) => Promise<Uint8Array | ArrayBuffer | null>,
): Promise<ToolResultPart['output']> {
    const files = await Promise.all(
        output.files.map(async (file) => {
            const data = mediaTypes.includes(file.mediaType)
                ? await load(file)
                : null;
            if (!data) {
                return {
                    type: 'text' as const,
                    text: `[${file.filename} (${file.mediaType}) can't be shown to you anymore]`,
                };
            }
            return {
                type: 'file' as const,
                data: { type: 'data' as const, data },
                mediaType: file.mediaType,
                filename: file.filename,
            };
        }),
    );
    return {
        type: 'content',
        value: [{ type: 'text', text: output.text }, ...files],
    };
}
