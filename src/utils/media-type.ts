/**
 * Media type utilities, shared by server and frontend.
 */

const TEXT_TYPES = [
    'text/plain',
    'text/markdown',
    'application/json',
    'application/x-shellscript',
];

/**
 * Media types that browsers may display as part of Figments, i.e. that can't
 * run scripts. This is why e.g. image/svg+xml and text/html are not here.
 */
const INLINE_TYPES = new Set([
    ...TEXT_TYPES,
    'image/png',
    'image/jpeg',
    'image/webp',
    'application/pdf',
]);

/**
 * Media type of files whose type is unknown or malformed.
 */
export const UNKNOWN_MEDIA_TYPE = 'application/octet-stream';

// type/subtype with characters that RFC 6838 allows
const MEDIA_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/;

/**
 * Normalizes a media type that comes from an untrusted source, e.g. browser
 * or code in sandbox. Parameters (e.g. charset) are dropped.
 * @returns Media type that has valid syntax; UNKNOWN_MEDIA_TYPE if the given
 * one didn't.
 */
export function normalizeMediaType(type: string | null | undefined): string {
    const essence = (type ?? '').split(';', 1)[0]?.trim().toLowerCase() ?? '';
    return MEDIA_TYPE.test(essence) ? essence : UNKNOWN_MEDIA_TYPE;
}

/**
 * Checks if files of given media type can be displayed by browsers (e.g. as
 * images, or by navigating to them) without risk of XSS. Other files must
 * only be offered as downloads.
 */
export function isInlineMediaType(type: string): boolean {
    return INLINE_TYPES.has(type);
}

/**
 * Checks if files of given media type are text that models can read as-is.
 */
export function isTextMediaType(type: string): boolean {
    return TEXT_TYPES.includes(type);
}
