import type { ModelConfig, ModelRegion } from '@/config/schema';

/**
 * Bedrock cross-region inference profile prefixes, e.g. us.anthropic.claude...
 */
export const BEDROCK_GEO_PREFIXES = new Set([
    'us',
    'us-gov',
    'eu',
    'apac',
    'jp',
    'au',
    'ca',
    'global',
]);

/**
 * AWS and Google Cloud regions in EU member states. This is an allowlist,
 * because some European regions (e.g. London, Zurich) are not in the EU.
 */
const EU_CLOUD_REGIONS = new Set([
    // AWS
    'eu-central-1', // Frankfurt
    'eu-west-1', // Ireland
    'eu-west-3', // Paris
    'eu-north-1', // Stockholm
    'eu-south-1', // Milan
    'eu-south-2', // Spain
    // Google Cloud
    'eu', // Multi-region
    'europe-west1', // Belgium
    'europe-west3', // Frankfurt
    'europe-west4', // Netherlands
    'europe-west8', // Milan
    'europe-west9', // Paris
    'europe-west10', // Berlin
    'europe-west12', // Turin
    'europe-north1', // Finland
    'europe-north2', // Stockholm
    'europe-central2', // Warsaw
    'europe-southwest1', // Madrid
]);

/**
 * Determines whether an AWS or Google Cloud region is in EU or US.
 * @param location Region, e.g. eu-north-1 or us-central1.
 * @returns Region, or undefined if it is neither (or unknown).
 */
function cloudRegion(location: string | undefined): ModelRegion | undefined {
    if (!location) {
        return undefined;
    }
    if (EU_CLOUD_REGIONS.has(location)) {
        return 'eu';
    }
    // Both AWS (incl. GovCloud) and Google Cloud US regions start with us-
    if (location === 'us' || location.startsWith('us-')) {
        return 'us';
    }
    return undefined;
}

/**
 * Determines where prompts sent to a model are processed.
 * @param config Model configuration.
 * @returns eu or us, or undefined if they may be processed anywhere.
 */
export function modelRegion(config: ModelConfig): ModelRegion | undefined {
    if (config.region) {
        return config.region;
    }
    switch (config.provider) {
        case 'openrouter': {
            // Business and Enterprise plans have regional API endpoints
            const host = config.baseUrl
                ? URL.parse(config.baseUrl)?.hostname
                : undefined;
            return host === 'eu.openrouter.ai'
                ? 'eu'
                : host === 'us.openrouter.ai'
                  ? 'us'
                  : undefined;
        }
        case 'mistral': {
            // Default endpoint has no location commitment; regional ones do
            const host = config.baseUrl
                ? URL.parse(config.baseUrl)?.hostname
                : undefined;
            return host === 'api.eu.mistral.ai'
                ? 'eu'
                : host === 'api.us.mistral.ai'
                  ? 'us'
                  : undefined;
        }
        case 'bedrock':
        case 'bedrockAnthropic': {
            // Without inference profile, requests stay in the AWS_REGION
            // Geographic profiles route to other regions in same geography, but
            // which ones depends on the source region, e.g. eu.* from London may
            // be processed in London and us.* from Canada in Canada
            const source = cloudRegion(process.env.AWS_REGION);
            const prefix = config.model.split('.')[0] ?? '';
            if (!BEDROCK_GEO_PREFIXES.has(prefix)) {
                return source;
            }
            const geo = prefix === 'us-gov' ? 'us' : prefix;
            return geo === source ? source : undefined;
        }
        case 'vertex':
        case 'vertexAnthropic': {
            // API keys (express mode) and custom URLs don't use location
            if (
                config.baseUrl ||
                (config.provider === 'vertex' &&
                    (config.apiKeyEnv || process.env.GOOGLE_VERTEX_API_KEY))
            ) {
                return undefined;
            }
            return cloudRegion(process.env.GOOGLE_VERTEX_LOCATION);
        }
        default:
            return undefined;
    }
}
