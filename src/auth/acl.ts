import type { Session } from './user';

/**
 * Action that an user can perform
 */
export type ActionType =
    | 'read-user'
    | 'write-user'
    | 'read-project'
    | 'write-project'
    | 'admin-project'
    | 'read-space'
    | 'write-space'
    | 'read-upload'
    | 'write-upload';

export interface Action {
    type: ActionType;
    resource: string;
}

/**
 * Thrown when a session does not allow an action.
 */
export class AccessDenied extends Error {
    constructor(message = 'policy does not allow access') {
        super(message);
        this.name = 'AccessDenied';
    }
}

export function checkAccess(session: Session, actions: Action[]) {
    for (const request of actions) {
        let allowRequest = false;
        for (const allow of session.access) {
            if (allow.type === request.type) {
                // TODO maybe try caching Glob objects, unsure if this matters for performance
                const resources = new Bun.Glob(allow.resource);
                if (resources.match(request.resource)) {
                    allowRequest = true;
                    break; // inner
                }
            }
        }
        if (!allowRequest) {
            throw new AccessDenied();
        }
    }
    // If we reach here, policy allows all of requested actions
}

/**
 * Checks whether a session allows all of the actions.
 */
export function allows(session: Session, actions: Action[]): boolean {
    try {
        checkAccess(session, actions);
        return true;
    } catch (_e) {
        return false;
    }
}
