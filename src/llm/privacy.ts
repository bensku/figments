import { ModelPrivacy } from '@/config/schema';

/**
 * Minimum privacy level of users who haven't chosen one: models that may
 * train on prompts (or whose privacy is unknown) are not used by default.
 */
export const DEFAULT_MIN_PRIVACY: ModelPrivacy = 'human-check';

/**
 * Gets the minimum privacy level that a user's setting stands for.
 * @param setting Stored setting: a level, any for no requirement, or
 * undefined if user hasn't chosen.
 * @returns Minimum level, or undefined if there is no requirement.
 */
export function resolveMinPrivacy(
    setting: ModelPrivacy | 'any' | undefined,
): ModelPrivacy | undefined {
    if (setting === 'any') {
        return undefined;
    }
    return setting ?? DEFAULT_MIN_PRIVACY;
}

/**
 * Ranks a privacy level; lower is more private.
 */
function privacyRank(privacy: ModelPrivacy): number {
    return ModelPrivacy.options.indexOf(privacy);
}

/**
 * Checks if a model's privacy meets user's minimum privacy level. Models with
 * unknown privacy never meet a minimum, since nothing guarantees them.
 * @param privacy Privacy of the model, or undefined if unknown.
 * @param minimum Least private level that is acceptable, or undefined if
 * there is no requirement.
 * @returns Whether the model may be used.
 */
export function meetsPrivacy(
    privacy: ModelPrivacy | undefined,
    minimum: ModelPrivacy | undefined,
): boolean {
    if (!minimum) {
        return true;
    }
    return (
        privacy !== undefined && privacyRank(privacy) <= privacyRank(minimum)
    );
}

/**
 * Combines minimum privacy levels of several users, e.g. space's owner and
 * whoever requests generation in it.
 * @param minimums Minimum levels, undefined where there is no requirement.
 * @returns The strictest of them, or undefined if there are no requirements.
 */
export function strictestPrivacy(
    minimums: (ModelPrivacy | undefined)[],
): ModelPrivacy | undefined {
    let strictest: ModelPrivacy | undefined;
    for (const minimum of minimums) {
        if (
            minimum &&
            (!strictest || privacyRank(minimum) < privacyRank(strictest))
        ) {
            strictest = minimum;
        }
    }
    return strictest;
}
