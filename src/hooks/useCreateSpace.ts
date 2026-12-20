import { getKey, upsert } from '@bensku/y-query';
import { navigate } from 'wouter/use-browser-location';
import { useProject } from '@/context/project';
import { useSpace } from '@/context/space';
import { isSpaceUnused, SpaceTable } from '@/tables/project';

/**
 * Returns a function that opens a new space in the open project, or
 * undefined while the project is still loading or if it can't be changed.
 * If the open space has never been used, it stays open instead, so that
 * clicking repeatedly does not pile up empty spaces.
 *
 * Other unused spaces are not reused: they may have state that their
 * entries in project do not show, such as selected personas.
 */
export function useCreateSpace(): (() => void) | undefined {
    const { projectId, projectDoc, projectSynced, readOnly } = useProject();
    const { spaceId: openSpace } = useSpace();
    if (!projectDoc || !projectSynced || readOnly) {
        return undefined;
    }
    return () => {
        const open = openSpace
            ? getKey(projectDoc, SpaceTable, openSpace)
            : null;
        if (open && isSpaceUnused(open)) {
            // Leave any node that was focused
            navigate(`/p/${projectId}/space/${open.key}`);
            return;
        }
        const spaceId = crypto.randomUUID();
        upsert(projectDoc, SpaceTable, {
            key: spaceId,
            title: '',
            createdAt: Date.now(),
            lastActiveAt: Date.now(),
            titleGenerated: true,
        });
        navigate(`/p/${projectId}/space/${spaceId}`);
    };
}
