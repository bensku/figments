import { getKey, upsert } from '@bensku/y-query';
import { navigate } from 'wouter/use-browser-location';
import { useSpace } from '@/context/space';
import { useUser } from '@/context/user';
import { isSpaceUnused, SpaceTable } from '@/tables/user';

/**
 * Returns a function that opens a new space, or undefined while user's
 * config is still loading. If the open space has never been used, it stays
 * open instead, so that clicking repeatedly does not pile up empty spaces.
 *
 * Other unused spaces are not reused: they may have state that their
 * entries in user's config do not show, such as selected personas.
 */
export function useCreateSpace(): (() => void) | undefined {
    const { userDoc } = useUser();
    const { spaceId: openSpace } = useSpace();
    if (!userDoc) {
        return undefined;
    }
    return () => {
        const open = openSpace ? getKey(userDoc, SpaceTable, openSpace) : null;
        if (open && isSpaceUnused(open)) {
            navigate(`/space/${open.key}`); // Leave any node that was focused
            return;
        }
        const spaceId = crypto.randomUUID();
        upsert(userDoc, SpaceTable, {
            key: spaceId,
            title: '',
            createdAt: Date.now(),
            lastActiveAt: Date.now(),
            titleGenerated: true,
        });
        navigate(`/space/${spaceId}`);
    };
}
