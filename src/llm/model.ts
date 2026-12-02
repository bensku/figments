import { createAmazonBedrock } from '@ai-sdk/amazon-bedrock';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createBaseten } from '@ai-sdk/baseten';
import { devToolsMiddleware } from '@ai-sdk/devtools';
import { createVertex } from '@ai-sdk/google-vertex';
import { createVertexAnthropic } from '@ai-sdk/google-vertex/anthropic';
import { createMistral } from '@ai-sdk/mistral';
import { createOpenAI } from '@ai-sdk/openai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { type LanguageModel, wrapLanguageModel } from 'ai';
import { MockLanguageModelV3 } from 'ai/test';
import { CONFIG } from '../config';
import type { ModelConfig } from '../config/schema';
import { baseUrlOf, cachedModels, discoverModels } from './discover';
import { supportsToolResultFiles } from './tool/files';

export interface Model {
    id: string;
    model: LanguageModel;
    config: ModelConfig;
}

/**
 * All usable models by their ids. This includes aliases and hidden models.
 */
export const MODEL_MAP: Map<string, Model> = new Map();

/**
 * Models that are shown to users, in order.
 */
export const MODELS: Model[] = [];

function createLanguageModel(config: ModelConfig): LanguageModel {
    const apiKey = config.apiKeyEnv ? process.env[config.apiKeyEnv] : undefined;

    switch (config.provider) {
        // Native Anthropic API
        case 'anthropic': {
            const anthropic = createAnthropic({
                baseURL: config.baseUrl,
                apiKey,
            });
            return anthropic(config.model);
        }
        // OpenAI responses API. OpenAI-compatible providers typically DO NOT support this (at least, not well)
        case 'openai': {
            const openai = createOpenAI({
                baseURL: config.baseUrl,
                apiKey,
            });
            return openai.responses(config.model);
        }
        // OpenAI completions API. You shouldn't use this for OpenAI these days
        // But for everything else, it is as close to a standard as there is
        case 'openaiCompatible': {
            if (!config.baseUrl) {
                throw new Error(
                    'custom openapiCompatible providers need API baseUrl!',
                );
            }
            const custom = createOpenAICompatible({
                name: 'custom',
                baseURL: config.baseUrl,
                apiKey,
                supportsMultiPartToolContent: supportsToolResultFiles(config),
            });
            return custom(config.model);
        }
        // OpenRouter uses completions API, but supports additional configurations
        case 'openrouter': {
            const openrouter = createOpenAICompatible({
                name: 'openrouter',
                baseURL: config.baseUrl ?? 'https://openrouter.ai/api/v1',
                apiKey: apiKey ?? process.env.OPENROUTER_API_KEY,
                supportsMultiPartToolContent: supportsToolResultFiles(config),
            });
            return openrouter(config.model);
        }
        case 'vertex': {
            const vertex = createVertex({
                baseURL: config.baseUrl,
                apiKey,
            });
            return vertex(config.model);
        }
        case 'vertexAnthropic': {
            const vertexAnthropic = createVertexAnthropic({
                baseURL: config.baseUrl,
                googleAuthOptions: {
                    apiKey,
                },
            });
            return vertexAnthropic(config.model);
        }
        case 'baseten': {
            const baseten = createBaseten({
                baseURL: config.baseUrl,
                apiKey,
            });
            return baseten(config.model);
        }
        case 'mistral': {
            const mistral = createMistral({
                baseURL: config.baseUrl,
                apiKey,
            });
            return mistral.chat(config.model);
        }
        case 'bedrock':
        case 'bedrockAnthropic': {
            const bedrock = createAmazonBedrock({
                apiKey,
            });
            return bedrock(config.model);
        }
    }
}

function wrapModel(model: LanguageModel) {
    // Opt-in: devToolsMiddleware persists every run/step to a JSON file via
    // synchronous fs.writeFileSync, which grows unboundedly and can add
    // multiple seconds of TTFT once the DB is large. Only enable when the
    // developer actually wants the devtools UI.
    if (
        process.env.NODE_ENV !== 'production' &&
        process.env.AI_SDK_DEVTOOLS === '1'
    ) {
        return wrapLanguageModel({
            // biome-ignore lint/suspicious/noExplicitAny: this needs LanguageModelV3, which isn't exported
            model: model as any,
            middleware: devToolsMiddleware(),
        });
    }
    return model;
}

function createModel(config: ModelConfig): Model {
    return {
        id: config.id,
        model: wrapModel(createLanguageModel(config)),
        config,
    };
}

// Test model for development
const TEST_MODEL: Model = {
    id: 'test',
    model: new MockLanguageModelV3({
        doStream: async () => ({
            stream: new ReadableStream({
                async start(controller) {
                    const delay = (ms: number) =>
                        new Promise((r) => setTimeout(r, ms));

                    // Reasoning/thinking block
                    const reasoningId = 'reasoning-0';
                    controller.enqueue({
                        type: 'reasoning-start',
                        id: reasoningId,
                    });
                    for (const chunk of [
                        'Let me think about this... ',
                        'The user is asking for a test response. ',
                        'I should provide something helpful and informative.',
                    ]) {
                        controller.enqueue({
                            type: 'reasoning-delta',
                            id: reasoningId,
                            delta: chunk,
                        });
                        await delay(50);
                    }
                    controller.enqueue({
                        type: 'reasoning-end',
                        id: reasoningId,
                    });

                    // Text response block
                    const textId = 'text-0';
                    controller.enqueue({ type: 'text-start', id: textId });
                    for (const chunk of [
                        'Hello! ',
                        'This is a test response ',
                        'from the mock model. ',
                        'It streams text in multiple parts ',
                        'to simulate real LLM behavior.',
                    ]) {
                        controller.enqueue({
                            type: 'text-delta',
                            id: textId,
                            delta: chunk,
                        });
                        await delay(50);
                    }
                    controller.enqueue({ type: 'text-end', id: textId });

                    controller.enqueue({
                        type: 'finish',
                        finishReason: {
                            unified: 'stop',
                            raw: 'stop',
                        },
                        usage: {
                            inputTokens: {
                                total: 25,
                                noCache: 25,
                                cacheRead: undefined,
                                cacheWrite: undefined,
                            },
                            outputTokens: {
                                total: 45,
                                text: 45,
                                reasoning: undefined,
                            },
                        },
                    });
                    controller.close();
                },
            }),
        }),
    }),
    config: {
        id: 'test',
        displayName: 'Test',
        model: 'figments/test',
        provider: 'openai',
        supportedMediaTypes: [],
        features: [],
        privacy: 'zdr', // Never leaves the server
    },
};

const CONFIGURED_MODELS = CONFIG.models.map(createModel);

/**
 * Checks if two model configurations refer to same model of same API.
 */
function isSameModel(a: ModelConfig, b: ModelConfig): boolean {
    // Anthropic API lists dated snapshots, but configs often use aliases
    const modelId = (config: ModelConfig) =>
        config.provider === 'anthropic'
            ? config.model.replace(/-\d{8}$/, '')
            : config.model;
    return (
        a.provider === b.provider &&
        modelId(a) === modelId(b) &&
        baseUrlOf(a.provider, a.baseUrl) === baseUrlOf(b.provider, b.baseUrl)
    );
}

/**
 * Rebuilds the model registry from configured and discovered models.
 * Configured models supersede discovered ones; the superseded models' ids
 * become aliases of the configured models.
 * @param discovered Discovered model configurations.
 */
function buildRegistry(discovered: ModelConfig[]) {
    const map = new Map<string, Model>();
    const listed: Model[] = [];
    for (const model of CONFIGURED_MODELS) {
        map.set(model.id, model);
        listed.push(model);
    }
    for (const config of discovered) {
        const configured = CONFIGURED_MODELS.find((model) =>
            isSameModel(model.config, config),
        );
        if (configured) {
            if (!map.has(config.id)) {
                map.set(config.id, configured);
            }
        } else if (!map.has(config.id)) {
            // Reuse existing model if nothing has changed
            const existing = MODEL_MAP.get(config.id);
            const model =
                existing &&
                JSON.stringify(existing.config) === JSON.stringify(config)
                    ? existing
                    : createModel(config);
            map.set(model.id, model);
            listed.push(model);
        }
    }
    map.set(TEST_MODEL.id, TEST_MODEL);

    // Swap new models in place in one go
    MODEL_MAP.clear();
    for (const [id, model] of map) {
        MODEL_MAP.set(id, model);
    }
    MODELS.splice(0, MODELS.length, ...listed);
}

const DISCOVERY_INTERVAL_MS = 6 * 60 * 60 * 1000;

async function refreshDiscoveredModels() {
    try {
        buildRegistry(await discoverModels());
    } catch (e) {
        console.error('Model discovery failed:', e);
    }
}

// Start with previously discovered models, then refresh them in background
buildRegistry(cachedModels());
if (CONFIG.discover.length > 0) {
    void refreshDiscoveredModels();
    setInterval(refreshDiscoveredModels, DISCOVERY_INTERVAL_MS).unref();
}
