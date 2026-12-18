import type { AmazonBedrockLanguageModelOptions } from '@ai-sdk/amazon-bedrock';
import { type AnthropicProviderOptions, anthropic } from '@ai-sdk/anthropic';
import type { GoogleLanguageModelOptions } from '@ai-sdk/google';
import { vertexAnthropic } from '@ai-sdk/google-vertex/anthropic';
import type { OpenAIResponsesProviderOptions } from '@ai-sdk/openai';
import type { JSONObject, LanguageModelV4CallOptions } from '@ai-sdk/provider';
import type { ModelMessage, Tool, ToolSet } from 'ai';
import type z from 'zod';
import type {
    FeatureConfig,
    ModelConfig,
    ModelProvider,
} from '@/config/schema';
import type { Persona } from '@/tables/persona';
import { type FeatureSettings, featureValue } from '.';

/**
 * Converts a persona's feature configurations into AI SDK tool configurations.
 * Note that not all features are tools; those that aren't need to be separately
 * handled in generateFragments(). Similarly, Figments-provided (local) tools
 * are not model features.
 * @param provider Provider that is used.
 * @param persona The persona configuration.
 * @returns Tools to pass for streamText().
 */
export function personaToTools(
    provider: z.output<typeof ModelProvider>,
    persona: Persona,
): ToolSet {
    const tools: ToolSet = {};

    switch (provider) {
        case 'anthropic':
            // AI SDK's types have a bug, but this does work
            if (featureValue(persona, 'webSearch')) {
                tools.web_search = anthropic.tools.webSearch_20250305() as Tool;
            }
            if (featureValue(persona, 'webFetch')) {
                tools.web_fetch = anthropic.tools.webFetch_20250910() as Tool;
            }
            break;
        case 'openai':
            // TODO broken due to schema issue
            // AI_TypeValidationError: Type validation failed: Value: {"action":{"type":"search","query":"weather: Helsinki, Finland"},"sources":[{"type":"api","name":"oai-weather"}]}.
            // if (featureValue(persona, 'webSearch')) {
            //     tools.web_search = openai.tools.webSearch();
            // }
            break;
        case 'vertexAnthropic':
            if (featureValue(persona, 'webSearch')) {
                tools.web_search =
                    vertexAnthropic.tools.webSearch_20250305() as Tool;
            }
            break;
        default:
            break;
    }

    return tools;
}

/**
 * Reasoning level understood by AI SDK's generic reasoning option.
 */
export type ReasoningLevel = NonNullable<
    LanguageModelV4CallOptions['reasoning']
>;

/**
 * Providers whose AI SDK packages map the generic reasoning option to
 * model-specific settings (adaptive vs. budget-based thinking, effort levels
 * the model supports, whether thinking can be disabled at all, etc.).
 * Other providers get reasoning configured through provider options.
 */
const GENERIC_REASONING_PROVIDERS: ReadonlySet<z.output<typeof ModelProvider>> =
    new Set([
        'anthropic',
        'vertexAnthropic',
        'openai',
        'vertex',
        'bedrockAnthropic',
        'mistral',
    ]);

/**
 * Checks whether extended thinking is enabled for persona, either because
 * the model always thinks or because it has been toggled on.
 * @param persona The persona configuration.
 * @returns Whether the model should think.
 */
export function thinkingEnabled(persona: FeatureSettings): boolean {
    return (
        featureValue(persona, 'alwaysThinking') === true ||
        featureValue(persona, 'thinking') === true
    );
}

/**
 * Converts persona's thinking configuration to AI SDK's generic reasoning
 * level. AI SDK maps it to whatever the model actually supports.
 * @param provider Provider that is used.
 * @param persona The persona configuration.
 * @returns reasoning for streamText(), or undefined to use provider defaults.
 */
export function personaToReasoning(
    provider: z.output<typeof ModelProvider>,
    persona: FeatureSettings,
): ReasoningLevel | undefined {
    if (!GENERIC_REASONING_PROVIDERS.has(provider)) {
        return undefined; // Configured with provider options instead
    }
    if (
        featureValue(persona, 'thinking') === undefined &&
        featureValue(persona, 'alwaysThinking') === undefined
    ) {
        return undefined; // Thinking is not configurable for this model
    }
    if (!thinkingEnabled(persona)) {
        return 'none';
    }
    return (
        (featureValue(persona, 'thinkingEffort') as
            | ReasoningLevel
            | undefined) ?? 'medium'
    );
}

/**
 * Gets explicit thinking token budget, if the model uses budget-based thinking
 * and thinking is enabled. This overrides the budget AI SDK would derive from
 * the reasoning level.
 * @param persona The persona configuration.
 * @returns Thinking budget in tokens, or undefined.
 */
function thinkingBudget(persona: FeatureSettings): number | undefined {
    if (!thinkingEnabled(persona)) {
        return undefined;
    }
    return featureValue(persona, 'thinkingBudget') as number | undefined;
}

/**
 * Converts persona's feature configurations into provider-specific
 * options, when needed by the feature. Reasoning is mostly handled by
 * personaToReasoning(), except for providers that AI SDK can't map it for.
 * @param config Configuration of model that is used.
 * @param persona The persona configuration.
 * @returns providerOptions for streamText().
 */
export function personaToProviderOptions(
    config: ModelConfig,
    persona: FeatureSettings,
): Record<string, JSONObject> {
    switch (config.provider) {
        case 'anthropic':
        case 'vertexAnthropic': {
            const budget = thinkingBudget(persona);
            if (budget === undefined) {
                return {}; // Generic reasoning option handles everything
            }
            // Budget-based thinking (pre-4.6 models)
            // Setting thinking ourselves makes AI SDK skip mapping the reasoning level
            // So set effort too, on models that support it
            const options = {
                thinking: { type: 'enabled', budgetTokens: budget },
                effort: featureValue(persona, 'thinkingEffort') as
                    | 'low'
                    | 'medium'
                    | 'high'
                    | 'xhigh'
                    | 'max'
                    | undefined,
            } satisfies AnthropicProviderOptions;
            return {
                anthropic: options,
            };
        }
        case 'openai': {
            const options: OpenAIResponsesProviderOptions = {
                store: false, // We'll do context management on Figments end anyway
                // reasoningSummary defaults to 'detailed' when reasoning is enabled
                promptCacheRetention:
                    featureValue(persona, 'extendedPromptCaching') === true
                        ? '24h'
                        : undefined,
                textVerbosity: featureValue(persona, 'verbosity') as
                    | 'low'
                    | 'medium'
                    | 'high',
                // Everything blows up if we don't include real (encrypted) reasoning, but try to pass just the summaries
                include: ['reasoning.encrypted_content'],
            };
            return {
                openai: options,
            };
        }
        case 'openrouter': {
            // Extra keys of these options are sent to OpenRouter as-is
            const options = {
                reasoning: {
                    enabled: thinkingEnabled(persona),
                    effort: featureValue(persona, 'thinkingEffort'),
                    max_tokens: featureValue(persona, 'thinkingBudget'),
                },
                provider: config.requireZdr ? { zdr: true } : undefined,
            };
            return {
                // Must match name of provider created in createLanguageModel()
                openrouter: options as JSONObject,
            };
        }
        case 'vertex': {
            const options: GoogleLanguageModelOptions = {
                thinkingConfig: {
                    includeThoughts: true,
                    // Only for Gemini 2.5; Gemini 3 uses levels mapped from reasoning
                    thinkingBudget: thinkingBudget(persona),
                },
            };
            return {
                google: options,
            };
        }
        case 'baseten': {
            const options = {
                chat_template_args: {
                    enable_thinking: thinkingEnabled(persona),
                },
            };
            return {
                baseten: options,
            };
        }
        case 'bedrock': {
            // Generic reasoning is not supported for most non-Anthropic models on Bedrock
            const options: AmazonBedrockLanguageModelOptions = {
                additionalModelRequestFields: {
                    // TODO figure out what effort values are actually supported, AWS docs are lacking as usual
                    reasoning_config: thinkingEnabled(persona)
                        ? 'high'
                        : undefined,
                },
            };
            return {
                bedrock: options,
            };
        }
        case 'bedrockAnthropic': {
            const budget = thinkingBudget(persona);
            const options: AmazonBedrockLanguageModelOptions = {
                // Generic reasoning fills in the rest of reasoningConfig
                // Unlike with Anthropic provider, it does not request thinking summaries for us
                reasoningConfig:
                    budget !== undefined
                        ? { type: 'enabled', budgetTokens: budget }
                        : { display: 'summarized' },
                anthropicBeta:
                    thinkingEnabled(persona) &&
                    featureValue(persona, 'interleavedThinking')
                        ? ['interleaved-thinking-2025-05-14']
                        : undefined,
            };
            return {
                bedrock: options,
            };
        }
        default:
            return {};
    }
}

/**
 * Converts persona into custom HTTP headers. This is sometimes needed for
 * enabling provider's beta features.
 * @param provider Provider that is used.
 * @param persona The persona configuration.
 * @returns Extra HTTP headers.
 */
export function personaToHeaders(
    provider: z.output<typeof ModelProvider>,
    persona: FeatureSettings,
) {
    switch (provider) {
        case 'anthropic':
        case 'vertexAnthropic': {
            // Only needed for budget-based thinking; adaptive thinking is always interleaved
            return {
                'anthropic-beta':
                    thinkingEnabled(persona) &&
                    featureValue(persona, 'interleavedThinking')
                        ? 'interleaved-thinking-2025-05-14'
                        : undefined,
            };
        }
        // TODO OpenAI
    }
}

/**
 * Applies prefill to the message context if the model supports it.
 * Must be called before streamText() to modify the messages array.
 * @param provider Provider that is used.
 * @param persona The persona configuration.
 * @param context The message context to potentially modify.
 * @returns Modified context with prefill applied, or original context if not supported.
 */
export function applyPrefill(
    provider: z.output<typeof ModelProvider>,
    persona: Persona,
    context: ModelMessage[],
): ModelMessage[] {
    const prefillText = featureValue(persona, 'prefill') as string | undefined;

    if (!prefillText?.trim()) {
        return context;
    }

    switch (provider) {
        case 'anthropic':
        case 'mistral': {
            // Prefill is not supported when extended thinking is enabled
            if (thinkingEnabled(persona)) {
                return context;
            }
            // Model continues from a partial assistant message
            return [...context, { role: 'assistant', content: prefillText }];
        }
        default:
            // Other providers in general don't support prefill
            return context;
    }
}

/**
 * Call options that apply feature configurations to a model that is used
 * outside of personas, e.g. summarizer. This does NOT use feature
 * defaults, but instead falls back to provider defaults.
 * @param config Configuration of model that is used.
 * @param features Feature configurations, if any were given.
 * @returns Options for generateText().
 */
export function featureCallOptions(
    config: ModelConfig,
    features: FeatureConfig[] | undefined,
) {
    if (!features) {
        return {};
    }
    const settings = { model: config.id, features };
    return {
        reasoning: personaToReasoning(config.provider, settings),
        providerOptions: personaToProviderOptions(config, settings),
        headers: personaToHeaders(config.provider, settings),
    };
}
