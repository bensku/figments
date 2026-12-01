import { validateId } from '@/auth/user';
import { BLOBS } from '@/utils/blob';
import { isTextMediaType, normalizeMediaType } from '@/utils/media-type';

/**
 * Gets where an attachment is stored. Media type is part of the path, so
 * that an attachment can't be loaded as a different type than it was saved
 * as; blob storage has no metadata to keep it in.
 */
function blobPath(
    userId: string,
    spaceId: string,
    attachmentId: string,
    mimeType: string,
): string {
    validateId(userId, 'user id');
    validateId(spaceId, 'space id');
    validateId(attachmentId, 'attachment id');
    // Normalized types have no characters that are unsafe in paths
    return `uploads/${userId}/${spaceId}/${attachmentId}.${normalizeMediaType(mimeType)}`;
}

/**
 * Saves an attachment, e.g. one that user provided.
 * @param spaceId Space where the attachment is used.
 * @param userId Owner of the attachment.
 * @param mimeType Media type of the data. Any type is allowed; it is
 * normalized, see normalizeMediaType().
 * @param data The actual data from e.g. form upload. Its type is not checked
 * against the media type.
 * @returns Id of the attachment once it has been saved.
 */
export async function saveAttachment(
    userId: string,
    spaceId: string,
    mimeType: string,
    data: File | Uint8Array,
) {
    const attachmentId = crypto.randomUUID();
    await BLOBS.write(blobPath(userId, spaceId, attachmentId, mimeType), data);
    return attachmentId;
}

/**
 * Loads a previously saved attachment to memory.
 * @param userId Owner of the attachment.
 * @param spaceId Space where the attachment is used.
 * @param attachmentId Attachment id returned by saveAttachment(...)
 * @param mimeType Media type of the data. This must match the media type
 * given to saveAttachment(...).
 * @returns Attachment content, or null if the attachment does not exist.
 */
export async function loadAttachment(
    userId: string,
    spaceId: string,
    attachmentId: string,
    mimeType: string,
): Promise<ArrayBuffer | null> {
    return BLOBS.read(blobPath(userId, spaceId, attachmentId, mimeType));
}

export function tryConvertToText(
    data: ArrayBuffer,
    mimeType: string,
    name: string,
) {
    if (isTextMediaType(mimeType)) {
        return wrap(new TextDecoder().decode(data), name);
    }
    // For unsupported file types, let the model know metadata and that it couldn't process the file
    return wrap(`Error! File is of unsupported type ${mimeType}.`, name);
}

function wrap(content: string, fileName: string): string {
    return `<file>
<name>${fileName}</name>
<content>
${content}
</content>
</file>`;
}

/**
 * Deletes all attachments of a space.
 * @param userId Owner of the attachments.
 * @param spaceId Space where the attachments were used.
 */
export async function deleteAttachments(userId: string, spaceId: string) {
    validateId(userId, 'user id');
    validateId(spaceId, 'space id');
    await BLOBS.deleteDir(`uploads/${userId}/${spaceId}`);
}
