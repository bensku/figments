import z from 'zod';

export const AuthConfig = z.discriminatedUnion('type', [
    // Single-user mode for e.g. local development
    z.object({
        type: z.literal('none'),
        userId: z.string(),
        userName: z.string(),
    }),
    // Trusted proxy handles authentication and passes it on with HTTP headers
    z.object({
        type: z.literal('proxy'),
        userIdHeader: z.string(),
        userNameHeader: z.string(),
    }),
    // Demo authentication - demoToken and demoUserId cookies
    // Prevents literally everyone in Internet from accessing the environment
    // but doesn't really offer much security otherwise
    z.object({
        type: z.literal('demo'),
    }),
]);

export const ModelProvider = z.enum([
    'anthropic',
    'openai',
    'openaiCompatible',
    'openrouter',
    'vertex',
    'vertexAnthropic',
    'baseten',
    'bedrock',
    'bedrockAnthropic',
    'mistral',
]);

// Ordered from most to least private
export const ModelPrivacy = z.enum([
    'zdr', // Zero data retention (except for short-lived in-memory caches)
    'flagged', // Only prompts flagged by in-flight safety monitoring may be stored AND a human might inspect those
    'machine-check', // Prompts may be routinely saved, but a human will NEVER inspect them
    'human-check', // Prompts may be routinely saved and a human might inspect them
    'training', // Prompts may be saved and the provider might train on or otherwise use them (e.g. sell them)
]);

/**
 * Where prompts are processed. Models without region may process them
 * anywhere.
 */
export const ModelRegion = z.enum(['eu', 'us']);

export const ModelConfig = z.object({
    /**
     * Internal ID for referencing this model in Figments (e.g. in personas).
     */
    id: z.string(),

    /**
     * AI SDK provider to use.
     */
    provider: ModelProvider,

    /**
     * The model ID as understood by the provider.
     */
    model: z.string(),

    /**
     * Human-readable name shown in UI.
     */
    displayName: z.string(),

    /**
     * Who made the model, e.g. anthropic, google or moonshotai. Used to show
     * vendor icon in UI. By default, this is detected from provider and
     * model id; set this for e.g. openaiCompatible models with ids that
     * don't start with vendor/.
     */
    vendor: z.string().optional(),

    /**
     * Custom base URL for the provider API.
     * Useful for proxies like LiteLLM or self-hosted endpoints.
     */
    baseUrl: z.string().optional(),

    /**
     * Environment variable name to read the API key from.
     * Defaults to e.g. ANTHROPIC_API_KEY or OPENAI_API_KEY based on provider.
     */
    apiKeyEnv: z.string().optional(),

    /**
     * Media types that this model can and should ingest natively
     * Figments will try process those not included here, not necessarily successfully.
     */
    supportedMediaTypes: z.array(z.string()),

    /**
     * Whether files (of supported media types) can be sent to this model in
     * tool results, which lets the model view files in its sandbox. Only
     * for openaiCompatible and openrouter providers; others always support
     * this or never do. OpenAI's API doesn't have this, but some compatible
     * APIs take content parts, e.g. images, in tool messages. Whether that
     * works may also depend on the model. Defaults to true for openrouter
     * and false for openaiCompatible.
     */
    toolResultFiles: z.boolean().optional(),

    /**
     * Features supported by and enabled for this model.
     */
    features: z.array(z.string()),

    /**
     * Expected prompt and completion privacy. This is presented to the user,
     * Figments obviously cannot enforce this. If not set, privacy is shown
     * as unknown.
     */
    privacy: ModelPrivacy.optional(),

    /**
     * Only route requests to zero data retention endpoints. Only for
     * openrouter provider, where this is needed to back privacy better than
     * what the account's routing settings allow. Note that OpenRouter may
     * also route to endpoints with safety retention, depending on account
     * settings.
     */
    requireZdr: z.boolean().optional(),

    /**
     * Where prompts are processed. By default, this is detected for
     * openrouter and mistral (regional API endpoints), bedrock (AWS_REGION
     * and inference profile) and vertex (GOOGLE_VERTEX_LOCATION). If not set and not
     * detected, prompts are assumed to be processed anywhere (global).
     */
    region: ModelRegion.optional(),
});

export const DiscoverConfig = z.object({
    /**
     * Provider to autodiscover models for. Note that there may be multiple
     * instances of same provider, provided that baseUrl is different.
     *
     * Discovered models are superseded by entries in models that have the
     * same provider, model and baseUrl (or id). The discovered id remains
     * usable as an alias of the configured model.
     */
    provider: ModelProvider.extract([
        'anthropic',
        'baseten',
        'mistral',
        'openrouter',
    ]),

    /**
     * If non-empty, only discover models whose provider model ids match at
     * least one of these patterns. `*` matches any characters, including
     * slashes. For example, `anthropic/*` or `openai/gpt-5*`.
     */
    include: z.array(z.string()).default([]),

    /**
     * Don't discover models whose provider model ids match any of these
     * patterns, e.g. `*:free`. Takes precedence over include.
     */
    exclude: z.array(z.string()).default([]),

    /**
     * Prefix discovered model's ids with this text.
     * Defaults to `${provider}:`.
     */
    idPrefix: z.string().optional(),

    /**
     * Prefix discovered model's UI names with this text.
     * Defaults to no prefix.
     */
    namePrefix: z.string().optional(),

    /**
     * Custom base URL for the provider API.
     * Useful for proxies like LiteLLM or self-hosted endpoints.
     */
    baseUrl: z.string().optional(),

    /**
     * Environment variable name to read the API key from.
     * Defaults to ANTHROPIC_API_KEY, BASETEN_API_KEY, MISTRAL_API_KEY or
     * OPENROUTER_API_KEY based on provider.
     */
    apiKeyEnv: z.string().optional(),

    /**
     * Expected privacy of discovered models. This depends on the account,
     * so set it to match what your agreements and settings guarantee.
     *
     * Default is conservative estimate of what information was available
     * at the time Figments was built. It is therefore HIGHLY recommended
     * that you set this explicitly.
     */
    privacy: ModelPrivacy.optional(),

    /**
     * Where prompts sent to discovered models are processed, e.g. us if your
     * Anthropic workspace's default inference geography is US. If not set,
     * this is detected like for configured models.
     */
    region: ModelRegion.optional(),
});

export const FeatureConfig = z.object({
    /**
     * Feature id.
     */
    feature: z.string(),

    /**
     * Value for the feature configuration.
     */
    value: z.union([z.boolean(), z.number(), z.string()]),
});

export const ToolConfig = z.object({
    /**
     * Id of tool to enable.
     */
    tool: z.string(),

    /**
     * Tool options.
     */
    options: z.record(z.string(), z.unknown()),
});

export const SkillsConfig = z.object({
    /**
     * How to determine what skills this persona can discover.
     * opt-in has no skills discoverable by default. opt-out has all skills
     * discoverable by default. This does not affect when skills are actually
     * loaded!
     */
    discovery: z.enum(['opt-in', 'opt-out']).default('opt-in'),

    /**
     * Make these skills discoverable.
     */
    allow: z.array(z.string()).default([]),

    /**
     * Make these skills undiscoverable in opt-out mode.
     */
    deny: z.array(z.string()).default([]),

    /**
     * Automatically load these skills to context (system prompt).
     */
    autoload: z.array(z.string()).default([]),

    /**
     * If true, automatically enable tools used by skills with their default
     * configurations. User can allow the tools manually to change the
     * configuration. This is the default and recommended.
     *
     * If false, user MUST allow tools manually for skills using tools to
     * work correctly.
     */
    enableTools: z.boolean().default(true),
});

export const PersonaConfig = z.object({
    key: z.string(),

    /**
     * Title of the persona to show on UI.
     */
    title: z.string(),

    /**
     * Id of model this persona should use.
     */
    model: z.string(),

    /**
     * What kind of persona this is. Users chat with presets, which themself
     * might chat with agents via tool calls.
     */
    type: z.enum(['preset', 'agent']).default('preset'),

    /**
     * System prompt of this persona (or part of it, anyway).
     */
    systemPrompt: z.string().nullish(),

    /**
     * If non-empty, append this to last user message's prompt when generating.
     * Not applied to node content.
     */
    promptSuffix: z.string().nullish(),

    /**
     * If set and true, and this persona is defined in project database, it gets
     * auto-imported to newly created spaces.
     */
    importByDefault: z.boolean().nullish(),

    /**
     * Configurations for model features that this persona enables.
     */
    features: z.array(FeatureConfig).default([]),

    /**
     * Local (Figments-provided) tools that are enabled for this persona.
     */
    tools: z.array(ToolConfig).default([]),

    /**
     * Agents that this persona can call. Agents are exposed to models as
     * tools, but require no new code to Figments unlike "normal" tools.
     */
    agents: z.array(z.string()).default([]),

    skills: SkillsConfig.prefault({}),

    /**
     * Sandbox that is given to this persona. By default, absent/no sandbox.
     * A persona without sandbox cannot currently call ANY local tools!
     */
    sandbox: z.optional(z.string()),

    /**
     * Maximum tool calls per message generated by this persona.
     * If this is exceeded, the generation is immediately terminated. This
     * can be useful to catch models caught in loops.
     */
    maxToolCalls: z.int().default(25),

    /**
     * How this persona calls agents. 'tool' exposes them as tools, which may
     * be suboptimal if you have many agents.
     */
    agentCallMode: z.enum(['tool']).default('tool'),

    /**
     * If this persona IS an agent, its agent-specific configuration.
     */
    agentConfig: z
        .object({
            /**
             * Agent description and usage instructions.
             */
            description: z.string(),

            /**
             * Type of agent/tool loop to use.
             */
            loopType: z
                .enum(['interleavedThinking'])
                .default('interleavedThinking'),
        })
        .optional(),
});

export const InstanceSkillsConfig = z.object({
    /**
     * Load skills from the listed directories. Default is to check
     * skills directory in current workdir.
     */
    loadDirectories: z.array(z.string()).default(['skills']),
});

export const SandboxType = z.enum(['microvm']);
export type SandboxType = z.output<typeof SandboxType>;

export const SandboxConfig = z.object({
    /**
     * Unique id of the sandbox. Do not change this, it will reset sandboxes
     * in existing personas.
     */
    id: z.string(),

    /**
     * Display name of sandbox. Can be freely changed.
     */
    displayName: z.string(),

    /**
     * Description of sandbox, shown to users when they pick a sandbox for
     * a persona. For example, what software it has.
     */
    description: z.optional(z.string()),

    /**
     * How this sandbox has been implemented.
     */
    type: SandboxType,

    /**
     * Type-specific options. These are passed into SandboxRuntime's create(...).
     */
    options: z.optional(z.looseObject({})),
});

export const WebConfig = z.object({
    /**
     * Provider for searching the web. API keys are read from STAAN_API_KEY
     * and PARALLEL_API_KEY environment variables.
     */
    searchProvider: z.enum(['staan', 'parallel']),

    /**
     * Provider for fetching individual pages. 'local' fetches them directly
     * from the machine that Figments runs on, but can't read PDFs or pages that
     * need JavaScript.
     *
     * Files are always downloaded directly, no matter what this is. Direct
     * connections are only made to public addresses outside networks of this
     * machine. If you do IP whitelisting, don't whitelist the server running
     * Figments!
     */
    fetchProvider: z.enum(['local', 'parallel']),

    /**
     * Provider for pages that fetchProvider can't read, e.g. PDFs and pages
     * that block it or need JavaScript. URLs of those pages are sent to it.
     * Not used for URLs whose redirects must be checked; see trustedHosts.
     */
    fallbackFetchProvider: z.enum(['parallel']).optional(),

    /**
     * Hosts whose all pages can be fetched. "*.example.com" means all
     * subdomains of example.com. From other hosts, the model can only fetch
     * URLs that it has seen (in user messages, search results or previously
     * fetched pages). This provides some protection against data exfiltration
     * via prompt injections, though this is imperfect.
     *
     * Do not add hosts that show to others what was requested from them, e.g.
     * with forms or public logs, or that redirect to any URL. Redirects are only
     * checked by local fetchProvider!
     */
    trustedHosts: z
        .array(z.string().regex(/^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/))
        .default([
            'github.com',
            'api.github.com',
            'raw.githubusercontent.com',
            // Downloads from GitHub redirect to these
            'codeload.github.com',
            'objects.githubusercontent.com',
            'release-assets.githubusercontent.com',
            '*.wikipedia.org',
            'www.npmjs.com',
            'registry.npmjs.org',
            'developer.mozilla.org',
        ]),

    /**
     * How many searches, fetches and downloads the model can do in total
     * while writing one reply. This serves as additional safeguard against
     * prompt injection.
     */
    maxRequests: z.int().positive().default(80),
});

export const ExtractConfig = z.object({
    /**
     * OCR provider for extracting content of documents, e.g. scanned PDFs.
     * The documents are sent to it, except for PDFs when their own text is
     * enough. API key is read from MISTRAL_API_KEY environment variable.
     */
    provider: z.enum(['mistral']),

    /**
     * Custom base URL for API of the provider, e.g. for a regional endpoint.
     */
    baseUrl: z.string().optional(),
});

export const ToolsConfig = z.object({
    /**
     * Web search and fetch configuration. If not set, web tools and the
     * web-search skill are not available.
     */
    web: WebConfig.optional(),

    /**
     * Document extraction (OCR) configuration. If not set, extract tool and
     * the documents skill are not available.
     */
    extract: ExtractConfig.optional(),
});

export const Config = z.object({
    auth: AuthConfig,
    summarizer: z.object({
        model: z.string(),
        /**
         * Configurations of model features, like for personas. Applies to
         * node titles and space digests. If not set, provider defaults are
         * used.
         */
        features: z.array(FeatureConfig).optional(),
    }),
    choices: z.object({
        enabled: z.boolean(),
        model: z.string().optional(),
        /**
         * Configurations of model features, like for personas. If not set,
         * provider defaults are used.
         */
        features: z.array(FeatureConfig).optional(),
    }),
    /**
     * Models this instance has access to.
     */
    models: z.array(ModelConfig).default([]),
    /**
     * Model autodiscovery sources.
     */
    discover: z.array(DiscoverConfig).default([]),
    /**
     * Personas built-in into this Figments instance.
     */
    personas: z.array(PersonaConfig),
    /**
     * Instance-level skill configuration.
     */
    skills: InstanceSkillsConfig.default({
        loadDirectories: ['skills'],
    }),
    /**
     * Instance sandbox configuration.
     */
    sandboxes: z.array(SandboxConfig).default([]),
    /**
     * Instance tool configuration.
     */
    tools: ToolsConfig.default({}),
});

export type Config = z.output<typeof Config>;
export type ModelPrivacy = z.output<typeof ModelPrivacy>;
export type ModelRegion = z.output<typeof ModelRegion>;
export type ModelConfig = z.output<typeof ModelConfig>;
export type DiscoverConfig = z.output<typeof DiscoverConfig>;
export type FeatureConfig = z.output<typeof FeatureConfig>;
export type ToolConfig = z.output<typeof ToolConfig>;
export type WebConfig = z.output<typeof WebConfig>;
export type ExtractConfig = z.output<typeof ExtractConfig>;
export type SkillsConfig = z.output<typeof SkillsConfig>;
