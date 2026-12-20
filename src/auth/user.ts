import type { Action } from './acl';
import type { ShareToken } from './project';

export interface User {
    id: string;
    displayName: string;
}

/**
 * User as server gives it to frontend.
 */
export interface UserInfo extends User {
    /**
     * Id of user's default project.
     */
    defaultProject: string;
}

export interface Session {
    /**
     * User whose session this is. With share links, the owner of the shared
     * project; see shareLink.
     */
    user: User;

    /**
     * What the session allows. Access to projects is added when they are
     * opened; see loadProjectAccess().
     */
    access: Action[];

    /**
     * Share link that this session is for, if any. Share links replace
     * normal login, and they allow only what the link allows.
     */
    shareLink?: ShareToken;
}

/**
 * Thrown when an id is missing or not valid.
 */
export class InvalidId extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'InvalidId';
    }
}

/**
 * Characters that are not allowed in IDs.
 * Glob metacharacters and path separators must be rejected to prevent
 * ACL bypass and path traversal attacks.
 */
const FORBIDDEN_ID_CHARS = ['/', '\\', '*', '?', '[', '{', ']', '}', '!', '\0'];

/**
 * Validates that an ID (path segment) is safe for use in resource paths and ACL patterns.
 * Rejects empty strings, path traversal components, and glob metacharacters.
 * @param id The ID to validate.
 * @param label Human-readable label for error messages (e.g. "user id", "space id").
 * @returns The validated ID.
 */
export function validateId(
    id: string | null | undefined,
    label: string,
): string {
    if (!id) {
        throw new InvalidId(`missing ${label}`);
    }
    if (id === '.' || id === '..') {
        throw new InvalidId(`invalid ${label}`);
    }
    if (FORBIDDEN_ID_CHARS.some((ch) => id.includes(ch))) {
        throw new InvalidId(`invalid ${label}`);
    }
    return id;
}

export function validateUserId(id: string | null): string {
    return validateId(id, 'user id');
}
