import type { ModelConfig } from '@/config/schema';
import { BEDROCK_GEO_PREFIXES } from './region';

/**
 * Determines who made a model. This is NOT the same as the provider; for
 * example, OpenRouter serves models from many vendors.
 * @param config Model configuration.
 * @returns Vendor id in lowercase, e.g. anthropic or moonshotai, or
 * undefined if it can't be determined.
 */
export function modelVendor(config: ModelConfig): string | undefined {
    if (config.vendor) {
        return config.vendor.toLowerCase();
    }
    switch (config.provider) {
        case 'anthropic':
        case 'vertexAnthropic':
        case 'bedrockAnthropic':
            return 'anthropic';
        case 'openai':
            return 'openai';
        case 'vertex':
            return 'google';
        case 'mistral':
            // Mistral also serves some third-party models
            if (/^(zai-)?glm-/.test(config.model)) {
                return 'z-ai';
            }
            if (config.model.startsWith('deepseek-')) {
                return 'deepseek';
            }
            return 'mistral';
        case 'bedrock': {
            // e.g. amazon.nova-pro-v1:0 or us.meta.llama4-maverick-17b-instruct-v1:0
            const parts = config.model.split('.');
            if (parts.length < 2) {
                return undefined;
            }
            const vendor =
                parts.length > 2 && BEDROCK_GEO_PREFIXES.has(parts[0] ?? '')
                    ? parts[1]
                    : parts[0];
            return vendor?.toLowerCase();
        }
        default: {
            // OpenRouter and most compatible APIs use vendor/model ids
            // OpenRouter has also ~vendor/model aliases and @preset/name presets
            const match = /^~?([\w.-]+)\//.exec(config.model);
            return match?.[1]?.toLowerCase();
        }
    }
}
