import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import z from 'zod';
import { CONFIG } from '@/config';
import {
    type DiscoverConfig,
    type ModelConfig,
    ModelPrivacy,
} from '@/config/schema';

/**
 * A model found from provider's API, before discovery source specific
 * configuration (filters, prefixes) has been applied.
 */
const DiscoveredModel = z.object({
    model: z.string(),
    displayName: z.string(),
    supportedMediaTypes: z.array(z.string()),
    features: z.array(z.string()),

    /**
     * Privacy of the model based on provider's metadata, if known.
     * If requireZdr is set, this replaces privacy of the source; otherwise,
     * it is the best privacy that the model can have.
     */
    privacy: ModelPrivacy.optional(),

    /**
     * Whether requests to this model must be routed to zero data retention
     * endpoints for it to have the privacy.
     */
    requireZdr: z.boolean().optional(),
});
type DiscoveredModel = z.output<typeof DiscoveredModel>;

type DiscoverProvider = DiscoverConfig['provider'];

/**
 * Base URLs that AI SDK uses when none have been configured.
 */
const DEFAULT_BASE_URLS: Record<string, string> = {
    anthropic: 'https://api.anthropic.com/v1',
    baseten: 'https://inference.baseten.co/v1',
    mistral: 'https://api.mistral.ai/v1',
    openrouter: 'https://openrouter.ai/api/v1',
};

/**
 * Anthropic models that require 30-day data retention, even with zero data
 * retention agreements ("covered models").
 */
const ANTHROPIC_RETENTION_REQUIRED = /^claude-(fable|mythos)-/;

/**
 * Applies a cap to privacy level, picking the less private of the two.
 * @param privacy Privacy level, or undefined if unknown.
 * @param cap Best privacy level allowed, or undefined for no cap.
 * @returns Capped privacy level, or undefined if it is unknown.
 */
function capPrivacy(
    privacy: ModelPrivacy | undefined,
    cap: ModelPrivacy | undefined,
): ModelPrivacy | undefined {
    if (!privacy || !cap) {
        return privacy;
    }
    return ModelPrivacy.options.indexOf(privacy) >
        ModelPrivacy.options.indexOf(cap)
        ? privacy
        : cap;
}

/**
 * Privacy of discovered models when source doesn't configure it.
 */
const DEFAULT_PRIVACY: Partial<Record<DiscoverProvider, ModelPrivacy>> = {
    // 30-day retention and human review are the default (ZDR may be possible for enterprise users)
    anthropic: 'human-check',
    // Baseten doesn't store inputs or outputs of synchronous Model API requests
    baseten: 'zdr',
    // 30-day retention for abuse monitoring (ZDR may be possible on request)
    mistral: 'human-check',
};

const DEFAULT_API_KEY_ENVS: Record<DiscoverProvider, string> = {
    anthropic: 'ANTHROPIC_API_KEY',
    baseten: 'BASETEN_API_KEY',
    mistral: 'MISTRAL_API_KEY',
    openrouter: 'OPENROUTER_API_KEY',
};

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const PDF_TYPE = 'application/pdf';

const FETCH_TIMEOUT_MS = 15_000;

/**
 * Gets the base URL of provider's API, normalized for comparisons.
 * @param provider Model provider.
 * @param baseUrl Configured base URL, if any.
 * @returns Base URL without trailing slashes.
 */
export function baseUrlOf(
    provider: string,
    baseUrl: string | undefined,
): string {
    return (baseUrl ?? DEFAULT_BASE_URLS[provider] ?? '').replace(/\/+$/, '');
}

const Supported = z.object({ supported: z.boolean() });

const AnthropicModel = z.object({
    id: z.string(),
    display_name: z.string(),
    capabilities: z
        .object({
            image_input: Supported.optional(),
            pdf_input: Supported.optional(),
            effort: Supported.optional(),
            server_tools: z
                .object({ web_search: Supported.optional() })
                .optional(),
            thinking: Supported.extend({
                types: z
                    .object({
                        enabled: Supported.optional(),
                        adaptive: Supported.optional(),
                        disabled: Supported.optional(),
                    })
                    .optional(),
            }).optional(),
        })
        .nullish(),
});

const AnthropicModelPage = z.object({
    data: z.array(z.unknown()),
    has_more: z.boolean().optional(),
    last_id: z.string().nullish(),
});

/**
 * Converts Anthropic model to discovered model, mapping its capabilities
 * to Figments features.
 */
function fromAnthropic(
    model: z.output<typeof AnthropicModel>,
): DiscoveredModel {
    const caps = model.capabilities;
    const mediaTypes: string[] = [];
    if (caps?.image_input?.supported) {
        mediaTypes.push(...IMAGE_TYPES);
    }
    if (caps?.pdf_input?.supported) {
        mediaTypes.push(PDF_TYPE);
    }

    const features: string[] = [];
    const thinking = caps?.thinking;
    const adaptive = thinking?.types?.adaptive?.supported === true;
    if (thinking?.supported) {
        features.push(
            thinking.types?.disabled?.supported === false
                ? 'alwaysThinking'
                : 'thinking',
        );
        // Budget-based thinking models need interleaved thinking beta and budget
        // Adaptive thinking is always interleaved, and AI SDK picks it over budgets
        if (!adaptive && thinking.types?.enabled?.supported) {
            features.push('interleavedThinking', 'thinkingBudget');
        }
        if (caps?.effort?.supported) {
            features.push('thinkingEffort');
        }
    }
    if (caps?.server_tools?.web_search?.supported) {
        // Models API doesn't list web fetch, but models with search have it
        features.push('webSearch', 'webFetch');
    }
    if (caps && !adaptive) {
        // Prefill was removed along with introduction of adaptive thinking
        features.push('prefill');
    }

    return {
        model: model.id,
        displayName: model.display_name,
        supportedMediaTypes: mediaTypes,
        features,
        privacy: ANTHROPIC_RETENTION_REQUIRED.test(model.id)
            ? 'human-check'
            : undefined,
    };
}

async function discoverAnthropic(
    source: DiscoverConfig,
    apiKey: string | undefined,
): Promise<DiscoveredModel[]> {
    if (!apiKey) {
        throw new Error('API key is not set');
    }
    const baseUrl = baseUrlOf(source.provider, source.baseUrl);
    const models: DiscoveredModel[] = [];
    let afterId: string | undefined;
    do {
        const url = new URL(`${baseUrl}/models`);
        url.searchParams.set('limit', '1000');
        if (afterId) {
            url.searchParams.set('after_id', afterId);
        }
        const res = await fetch(url, {
            headers: {
                'x-api-key': apiKey,
                'anthropic-version': '2023-06-01',
            },
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (!res.ok) {
            throw new Error(`HTTP ${res.status}: ${await res.text()}`);
        }
        const page = AnthropicModelPage.parse(await res.json());
        for (const entry of page.data) {
            const model = AnthropicModel.safeParse(entry);
            if (model.success) {
                models.push(fromAnthropic(model.data));
            }
        }
        afterId = page.has_more && page.last_id ? page.last_id : undefined;
    } while (afterId);
    return models;
}

const OpenRouterModel = z.object({
    id: z.string(),
    name: z.string(),
    architecture: z.object({
        input_modalities: z.array(z.string()),
        output_modalities: z.array(z.string()),
    }),
    supported_parameters: z.array(z.string()).nullish(),
    reasoning: z
        .object({
            mandatory: z.boolean().nullish(),
            supported_efforts: z.array(z.string()).nullish(),
        })
        .nullish(),
});

const OpenRouterZdrEndpoint = z.object({
    model_id: z.string(),
    safety_retention: z.boolean().nullish(),
});

/**
 * Zero data retention endpoints of an OpenRouter model.
 */
interface OpenRouterZdrInfo {
    /**
     * Whether any of the endpoints keeps data for abuse prevention.
     * OpenRouter may route to these too, depending on account settings.
     */
    safetyRetention: boolean;
}

/**
 * Converts OpenRouter model to discovered model, mapping its capabilities
 * to Figments features. Returns undefined for models that Figments can't use.
 */
function fromOpenRouter(
    model: z.output<typeof OpenRouterModel>,
    zdr: OpenRouterZdrInfo | undefined,
): DiscoveredModel | undefined {
    const { input_modalities: input, output_modalities: output } =
        model.architecture;
    if (!input.includes('text') || !output.includes('text')) {
        return undefined; // Figments needs text in, text out
    }

    const mediaTypes: string[] = [];
    if (input.includes('image')) {
        mediaTypes.push(...IMAGE_TYPES);
    }
    if (input.includes('file')) {
        mediaTypes.push(PDF_TYPE);
    }

    const features: string[] = [];
    const reasoning =
        model.reasoning ??
        (model.supported_parameters?.includes('reasoning') ? {} : undefined);
    if (reasoning) {
        features.push(reasoning.mandatory ? 'alwaysThinking' : 'thinking');
        if (reasoning.supported_efforts?.some((effort) => effort !== 'none')) {
            features.push('thinkingEffort');
        }
    }

    return {
        model: model.id,
        displayName: model.name,
        supportedMediaTypes: mediaTypes,
        features,
        // OpenRouter screens all requests for certain abuse and will send flagged ones for human review
        privacy: zdr
            ? zdr.safetyRetention
                ? 'human-check'
                : 'flagged'
            : undefined,
        requireZdr: zdr ? true : undefined,
    };
}

async function discoverOpenRouter(
    source: DiscoverConfig,
    apiKey: string | undefined,
): Promise<DiscoveredModel[]> {
    const baseUrl = baseUrlOf(source.provider, source.baseUrl);
    const fetchList = async (path: string) => {
        const res = await fetch(`${baseUrl}${path}`, {
            // Listing models doesn't need authentication, but proxies might
            headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (!res.ok) {
            throw new Error(`HTTP ${res.status}: ${await res.text()}`);
        }
        return z.object({ data: z.array(z.unknown()) }).parse(await res.json())
            .data;
    };
    const [modelList, zdrEndpoints] = await Promise.all([
        fetchList('/models'),
        fetchList('/endpoints/zdr'),
    ]);

    const zdrModels = new Map<string, OpenRouterZdrInfo>();
    for (const entry of zdrEndpoints) {
        const parsed = OpenRouterZdrEndpoint.safeParse(entry);
        if (parsed.success) {
            const { model_id, safety_retention } = parsed.data;
            const info = zdrModels.get(model_id) ?? { safetyRetention: false };
            // Assume safety retention if OpenRouter doesn't tell
            info.safetyRetention ||= safety_retention !== false;
            zdrModels.set(model_id, info);
        }
    }

    const models: DiscoveredModel[] = [];
    for (const entry of modelList) {
        const parsed = OpenRouterModel.safeParse(entry);
        const model = parsed.success
            ? fromOpenRouter(parsed.data, zdrModels.get(parsed.data.id))
            : undefined;
        if (model) {
            models.push(model);
        }
    }
    return models;
}

const BasetenModel = z.object({
    id: z.string(),
    name: z.string().nullish(),
    supported_features: z.array(z.string()).nullish(),
    input_modalities: z.array(z.string()).nullish(),
    output_modalities: z.array(z.string()).nullish(),
});

/**
 * Converts Baseten model to discovered model, mapping its capabilities
 * to Figments features. Returns undefined for models that Figments can't use.
 */
function fromBaseten(
    model: z.output<typeof BasetenModel>,
): DiscoveredModel | undefined {
    const supported = model.supported_features ?? [];
    const input = model.input_modalities ?? ['text'];
    const output = model.output_modalities ?? ['text'];
    // Decision models (classifiers) claim text output, but don't generate
    // text or support tools
    if (
        !supported.includes('tools') ||
        !input.includes('text') ||
        !output.includes('text')
    ) {
        return undefined;
    }

    const mediaTypes: string[] = [];
    if (input.includes('image')) {
        mediaTypes.push(...IMAGE_TYPES);
    }

    const features: string[] = [];
    if (supported.includes('reasoning')) {
        // Toggled with chat template args; Baseten doesn't tell if reasoning
        // can actually be disabled. Effort isn't configurable through it.
        features.push('thinking');
    }

    return {
        model: model.id,
        displayName: model.name || model.id,
        supportedMediaTypes: mediaTypes,
        features,
    };
}

async function discoverBaseten(
    source: DiscoverConfig,
    apiKey: string | undefined,
): Promise<DiscoveredModel[]> {
    if (!apiKey) {
        throw new Error('API key is not set');
    }
    const baseUrl = baseUrlOf(source.provider, source.baseUrl);
    const res = await fetch(`${baseUrl}/models`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${await res.text()}`);
    }
    const list = z
        .object({ data: z.array(z.unknown()) })
        .parse(await res.json()).data;

    const models: DiscoveredModel[] = [];
    for (const entry of list) {
        const parsed = BasetenModel.safeParse(entry);
        const model = parsed.success ? fromBaseten(parsed.data) : undefined;
        if (model) {
            models.push(model);
        }
    }
    return models;
}

const MistralModel = z.object({
    id: z.string(),
    name: z.string().nullish(),
    aliases: z.array(z.string()).nullish(),
    deprecation: z.string().nullish(),
    capabilities: z.object({
        completion_chat: z.boolean().nullish(),
        function_calling: z.boolean().nullish(),
        reasoning: z.boolean().nullish(),
        vision: z.boolean().nullish(),
    }),
});
type MistralModel = z.output<typeof MistralModel>;

/**
 * Mistral models that always reason, but let effort be chosen. Mistral's API
 * only tells if models reason; others can toggle it, without effort levels.
 * Effort levels are mapped by AI SDK, which knows what each model takes.
 */
const MISTRAL_EFFORT_MODELS = /^(mistral-large-4|zai-glm-|glm-)/;

/**
 * Mistral models that are not generally available. Mistral may train on
 * prompts sent to Labs and Public Preview models, regardless of account's
 * data settings or zero data retention. Labs models have labs- prefix, but
 * Mistral's API doesn't tell which models are in Public Preview; those are
 * listed here based on Mistral's documentation.
 */
const MISTRAL_NON_GA_MODELS = /^(labs-|deepseek-v4-1-flash-1017$)/;

/**
 * Converts Mistral model to discovered model, mapping its capabilities
 * to Figments features. Returns undefined for models that Figments can't use.
 */
function fromMistral(model: MistralModel): DiscoveredModel | undefined {
    const caps = model.capabilities;
    // Figments needs chat with tools; this skips e.g. OCR and embedding models
    if (!caps.completion_chat || !caps.function_calling) {
        return undefined;
    }

    const features: string[] = [];
    if (caps.reasoning) {
        if (MISTRAL_EFFORT_MODELS.test(model.id)) {
            features.push('alwaysThinking', 'thinkingEffort');
        } else {
            features.push('thinking');
        }
    }
    if (!features.includes('alwaysThinking')) {
        // Chat completions API continues last assistant message as prefix
        features.push('prefill');
    }

    return {
        model: model.id,
        displayName: model.name || model.id,
        supportedMediaTypes: caps.vision ? IMAGE_TYPES : [],
        features,
        privacy: [model.id, ...(model.aliases ?? [])].some((id) =>
            MISTRAL_NON_GA_MODELS.test(id),
        )
            ? 'training'
            : undefined,
    };
}

async function discoverMistral(
    source: DiscoverConfig,
    apiKey: string | undefined,
): Promise<DiscoveredModel[]> {
    if (!apiKey) {
        throw new Error('API key is not set');
    }
    const baseUrl = baseUrlOf(source.provider, source.baseUrl);
    const res = await fetch(`${baseUrl}/models`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${await res.text()}`);
    }
    const list = z
        .object({ data: z.array(z.unknown()) })
        .parse(await res.json()).data;

    const byId = new Map<string, MistralModel>();
    for (const entry of list) {
        const parsed = MistralModel.safeParse(entry);
        if (parsed.success) {
            byId.set(parsed.data.id, parsed.data);
        }
    }

    // Aliases (e.g. mistral-large-latest) are listed as models of their own
    // Keep one model of each group, preferring the one the group is named after
    const seen = new Set<string>();
    const models: DiscoveredModel[] = [];
    for (const entry of byId.values()) {
        if (seen.has(entry.id)) {
            continue;
        }
        const aliases = entry.aliases ?? [];
        const group = [
            entry,
            ...aliases.flatMap((alias) => byId.get(alias) ?? []),
        ];
        for (const member of group) {
            seen.add(member.id);
            for (const alias of member.aliases ?? []) {
                seen.add(alias);
            }
        }
        const canonical =
            group.find((member) => member.id === member.name) ?? entry;
        if (
            canonical.deprecation &&
            Date.parse(canonical.deprecation) <= Date.now()
        ) {
            continue; // Retired
        }
        const model = fromMistral(canonical);
        if (model) {
            models.push(model);
        }
    }
    return models;
}

const DISCOVERERS: Record<
    DiscoverProvider,
    (
        source: DiscoverConfig,
        apiKey: string | undefined,
    ) => Promise<DiscoveredModel[]>
> = {
    anthropic: discoverAnthropic,
    baseten: discoverBaseten,
    mistral: discoverMistral,
    openrouter: discoverOpenRouter,
};

/**
 * Converts a glob-like pattern, where `*` matches anything, to regex.
 */
function patternToRegex(pattern: string): RegExp {
    const escaped = pattern
        .split('*')
        .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('.*');
    return new RegExp(`^${escaped}$`);
}

/**
 * Applies source's filters and prefixes to discovered models.
 */
function toModelConfigs(
    source: DiscoverConfig,
    models: DiscoveredModel[],
): ModelConfig[] {
    const include = source.include.map(patternToRegex);
    const exclude = source.exclude.map(patternToRegex);
    const idPrefix = source.idPrefix ?? `${source.provider}:`;
    return models
        .filter(
            ({ model }) =>
                (include.length === 0 ||
                    include.some((regex) => regex.test(model))) &&
                !exclude.some((regex) => regex.test(model)),
        )
        .map((model) => ({
            id: `${idPrefix}${model.model}`,
            provider: source.provider,
            model: model.model,
            displayName: `${source.namePrefix ?? ''}${model.displayName}`,
            baseUrl: source.baseUrl,
            apiKeyEnv: source.apiKeyEnv,
            supportedMediaTypes: model.supportedMediaTypes,
            features: model.features,
            privacy:
                model.requireZdr && model.privacy
                    ? model.privacy
                    : capPrivacy(
                          source.privacy ?? DEFAULT_PRIVACY[source.provider],
                          model.privacy,
                      ),
            requireZdr: model.requireZdr,
            region: source.region,
        }));
}

/**
 * Identifies the API that a discovery source uses. Sources that differ only
 * by filters or prefixes share their discovered models in cache.
 */
function sourceKey(source: DiscoverConfig): string {
    return `${source.provider} ${baseUrlOf(source.provider, source.baseUrl)}`;
}

const DiscoveryCache = z.record(z.string(), z.array(DiscoveredModel));
type DiscoveryCache = z.output<typeof DiscoveryCache>;

function cachePath(): string | undefined {
    const dataDir = process.env.FIGMENTS_DATA_DIR;
    return dataDir ? join(dataDir, 'discovered-models.json') : undefined;
}

let cache: DiscoveryCache | undefined;

function readCache(): DiscoveryCache {
    if (cache) {
        return cache;
    }
    const path = cachePath();
    cache = {};
    if (path) {
        try {
            cache = DiscoveryCache.parse(
                JSON.parse(readFileSync(path, 'utf-8')),
            );
        } catch (e) {
            if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
                console.warn('Failed to read discovered model cache:', e);
            }
        }
    }
    return cache;
}

async function writeCache(newCache: DiscoveryCache) {
    cache = newCache;
    const path = cachePath();
    if (path) {
        try {
            mkdirSync(dirname(path), { recursive: true });
            await Bun.write(path, JSON.stringify(newCache));
        } catch (e) {
            console.warn('Failed to write discovered model cache:', e);
        }
    }
}

/**
 * Gets models discovered previously, if they have been cached to disk.
 * This allows using discovered models immediately on startup, and when
 * provider APIs are down.
 * @returns Model configurations.
 */
export function cachedModels(): ModelConfig[] {
    const current = readCache();
    return CONFIG.discover.flatMap((source) =>
        toModelConfigs(source, current[sourceKey(source)] ?? []),
    );
}

/**
 * Discovers models from all configured sources. If discovery from a source
 * fails, its previously discovered models are used instead.
 * @returns Model configurations.
 */
export async function discoverModels(): Promise<ModelConfig[]> {
    const previous = readCache();
    const sources = new Map(
        CONFIG.discover.map((source) => [sourceKey(source), source]),
    );
    const results = await Promise.all(
        [...sources].map(async ([key, source]) => {
            const apiKey =
                process.env[
                    source.apiKeyEnv ?? DEFAULT_API_KEY_ENVS[source.provider]
                ];
            try {
                const models = await DISCOVERERS[source.provider](
                    source,
                    apiKey,
                );
                console.info(`Discovered ${models.length} models from ${key}`);
                return [key, models] as const;
            } catch (e) {
                console.warn(
                    `Model discovery from ${key} failed, using cached models:`,
                    e,
                );
                return [key, previous[key] ?? []] as const;
            }
        }),
    );
    await writeCache(Object.fromEntries(results));
    return cachedModels();
}
