import { useShareToken } from '@/context/share-token';
import { useSpace } from '@/context/space';

/**
 * Returns a function that gets URL of an attachment in the open space.
 * Share links are passed along, since browsers load attachments without
 * the headers that would otherwise carry them.
 */
export function useAttachmentUrl(): (
    attachmentId: string,
    mediaType: string,
) => string {
    const { projectId, spaceId } = useSpace();
    const shareToken = useShareToken();
    return (attachmentId, mediaType) => {
        const params = new URLSearchParams({ type: mediaType });
        if (shareToken) {
            params.set('shareToken', shareToken);
        }
        return `/api/attachment/${projectId}/${spaceId}/${attachmentId}?${params}`;
    };
}
