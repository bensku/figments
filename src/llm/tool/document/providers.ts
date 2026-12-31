import type { ExtractConfig } from '@/config/schema';
import type { OcrProvider } from './api';
import { mistralOcr } from './mistral';

// To add a provider, add its id to ExtractConfig and implementation here
const OCR_PROVIDERS: Record<
    ExtractConfig['provider'],
    (baseUrl?: string) => OcrProvider
> = {
    mistral: mistralOcr,
};

/**
 * Creates the OCR provider that is configured.
 * @param config Document extraction configuration of the instance.
 * @returns The provider.
 * @throws Error If API key of the provider is missing.
 */
export function ocrProvider(config: ExtractConfig): OcrProvider {
    return OCR_PROVIDERS[config.provider](config.baseUrl);
}
