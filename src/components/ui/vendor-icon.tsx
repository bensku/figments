import ai21 from '@lobehub/icons-static-svg/icons/ai21.svg';
import aionlabs from '@lobehub/icons-static-svg/icons/aionlabs-color.svg';
import anthropic from '@lobehub/icons-static-svg/icons/anthropic.svg';
import arcee from '@lobehub/icons-static-svg/icons/arcee-color.svg';
import aws from '@lobehub/icons-static-svg/icons/aws-color.svg';
import baidu from '@lobehub/icons-static-svg/icons/baidu-color.svg';
import bytedance from '@lobehub/icons-static-svg/icons/bytedance-color.svg';
import cohere from '@lobehub/icons-static-svg/icons/cohere-color.svg';
import deepseek from '@lobehub/icons-static-svg/icons/deepseek-color.svg';
import fireworks from '@lobehub/icons-static-svg/icons/fireworks-color.svg';
import google from '@lobehub/icons-static-svg/icons/google-color.svg';
import ibm from '@lobehub/icons-static-svg/icons/ibm.svg';
import inception from '@lobehub/icons-static-svg/icons/inception.svg';
import ling from '@lobehub/icons-static-svg/icons/ling-color.svg';
import liquid from '@lobehub/icons-static-svg/icons/liquid.svg';
import meta from '@lobehub/icons-static-svg/icons/meta-color.svg';
import microsoft from '@lobehub/icons-static-svg/icons/microsoft-color.svg';
import minimax from '@lobehub/icons-static-svg/icons/minimax-color.svg';
import mistral from '@lobehub/icons-static-svg/icons/mistral-color.svg';
import moonshot from '@lobehub/icons-static-svg/icons/moonshot.svg';
import morph from '@lobehub/icons-static-svg/icons/morph-color.svg';
import nousresearch from '@lobehub/icons-static-svg/icons/nousresearch.svg';
import nvidia from '@lobehub/icons-static-svg/icons/nvidia-color.svg';
import openai from '@lobehub/icons-static-svg/icons/openai.svg';
import openrouter from '@lobehub/icons-static-svg/icons/openrouter.svg';
import perceptron from '@lobehub/icons-static-svg/icons/perceptron.svg';
import perplexity from '@lobehub/icons-static-svg/icons/perplexity-color.svg';
import qwen from '@lobehub/icons-static-svg/icons/qwen-color.svg';
import reflection from '@lobehub/icons-static-svg/icons/reflection-color.svg';
import reka from '@lobehub/icons-static-svg/icons/reka.svg';
import relace from '@lobehub/icons-static-svg/icons/relace.svg';
import sakana from '@lobehub/icons-static-svg/icons/sakana-color.svg';
import stepfun from '@lobehub/icons-static-svg/icons/stepfun-color.svg';
import tencent from '@lobehub/icons-static-svg/icons/tencent-color.svg';
import upstage from '@lobehub/icons-static-svg/icons/upstage-color.svg';
import xai from '@lobehub/icons-static-svg/icons/xai.svg';
import xiaomi from '@lobehub/icons-static-svg/icons/xiaomimimo.svg';
import zai from '@lobehub/icons-static-svg/icons/zai.svg';
import { cn } from '@/utils/cn';

/**
 * Vendor ids (as used by OpenRouter, Bedrock, etc.) mapped to their icons.
 */
const VENDOR_ICONS: Record<string, string> = {
    ai21,
    'aion-labs': aionlabs,
    amazon: aws,
    anthropic,
    'arcee-ai': arcee,
    baidu,
    bytedance,
    'bytedance-seed': bytedance,
    cohere,
    deepseek,
    'deepseek-ai': deepseek,
    fireworks,
    google,
    'ibm-granite': ibm,
    inception,
    inclusionai: ling,
    liquid,
    meta,
    'meta-llama': meta,
    'meta-models': meta,
    microsoft,
    minimax,
    mistral,
    mistralai: mistral,
    moonshotai: moonshot,
    morph,
    nousresearch,
    nvidia,
    openai,
    openrouter,
    perceptron,
    perplexity,
    qwen,
    rekaai: reka,
    reflection,
    relace,
    sakana,
    stepfun,
    tencent,
    upstage,
    'x-ai': xai,
    xiaomi,
    'z-ai': zai,
    'zai-org': zai,
};

/**
 * Icons that are black shapes without colors of their own. Themes may
 * filter them to keep them visible.
 */
const MONO_ICONS = new Set<string>([
    ai21,
    anthropic,
    ibm,
    inception,
    liquid,
    moonshot,
    nousresearch,
    openai,
    openrouter,
    perceptron,
    reka,
    relace,
    xai,
    xiaomi,
    zai,
]);

interface VendorIconProps {
    vendor?: string;
    className?: string;
}

/**
 * Shows logo of model's vendor, or its first letter if we don't have a logo.
 */
export function VendorIcon({ vendor, className }: VendorIconProps) {
    const icon = vendor ? VENDOR_ICONS[vendor] : undefined;
    if (icon) {
        return (
            <img
                src={icon}
                alt={vendor}
                title={vendor}
                className={cn(
                    'w-4 h-4 shrink-0',
                    MONO_ICONS.has(icon) &&
                        '[filter:var(--mono-icon-filter,none)]',
                    className,
                )}
            />
        );
    }
    return (
        <span
            title={vendor}
            className={cn(
                'w-4 h-4 shrink-0 rounded-full bg-fill text-fg-muted',
                'flex items-center justify-center text-2xs font-semibold uppercase',
                className,
            )}
        >
            {vendor?.[0] ?? '?'}
        </span>
    );
}
