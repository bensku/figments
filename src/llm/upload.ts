import { and, eq, getKey, type Row, select } from '@bensku/y-query';
import type * as Y from 'yjs';
import type { Sandbox } from '@/sandbox/api';
import { FragmentTable, NodeTable } from '@/tables/node';
import { loadAttachment } from './attachment';

/**
 * Directory inside sandbox where files that user has attached to messages
 * are. System prompt tells this to the model.
 */
export const UPLOAD_DIR = '/uploads';

/**
 * Where sandbox keeps track of uploads it has: a JSON object of file names
 * in UPLOAD_DIR, by attachment id. Checkpoints preserve it.
 */
const MANIFEST_PATH = '/var/lib/figments/uploads.json';

/**
 * File that user attached to a message.
 */
export interface UploadFile {
    attachmentId: string;
    mediaType: string;
    /**
     * Name that user's file had.
     */
    filename: string;
}

/**
 * File that user attached to a message, which model accesses in its sandbox.
 */
export interface Upload extends UploadFile {
    /**
     * Where the file is in sandbox.
     */
    path: string;
}

/**
 * Gets files that user has attached to messages of a conversation.
 * @param doc Document of the conversation.
 * @param targetNode Node whose ancestors are the conversation.
 * @returns Files in the order they were attached. Use installUploads() to
 * put them to a sandbox.
 */
export function conversationUploads(
    doc: Y.Doc,
    targetNode: Row<typeof NodeTable>,
): UploadFile[] {
    const nodes = [];
    for (
        let node = getKey(doc, NodeTable, targetNode.parentId);
        node;
        node = getKey(doc, NodeTable, node.parentId)
    ) {
        nodes.push(node);
    }
    return nodes.reverse().flatMap((node) =>
        select(
            doc,
            FragmentTable,
            and(eq('node', node.key), eq('role', 'main')),
        )
            .sort((a, b) => a.offset - b.offset)
            .flatMap((fragment) =>
                fragment.data.type === 'file'
                    ? [
                          {
                              attachmentId: fragment.data.attachmentId,
                              mediaType: fragment.data.mediaType,
                              filename: fragment.data.filename,
                          },
                      ]
                    : [],
            ),
    );
}

/**
 * Chooses where uploads are in sandbox.
 * @param filenames Names from user, in the order files were attached. They
 * are not trusted, and may have duplicates.
 * @param used File names that are already taken in UPLOAD_DIR. Names chosen
 * here are added to it.
 * @returns Unique path for each file.
 */
export function uploadPaths(
    filenames: string[],
    used = new Set<string>(),
): string[] {
    return filenames.map((filename) => {
        // No directories or names that are a pain to use in shell
        const name =
            truncateStart(
                filename.replace(/[/\\\p{Cc}\s]+/gu, '_').replace(/^[.-]+/, ''),
                MAX_NAME_BYTES,
            ).replace(/^[.-]+/, '') || 'file';
        const dot = name.lastIndexOf('.');
        const [stem, extension] =
            dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
        let unique = name;
        for (let i = 2; used.has(unique); i++) {
            unique = `${stem}-${i}${extension}`;
        }
        used.add(unique);
        return `${UPLOAD_DIR}/${unique}`;
    });
}

/**
 * Maximum length of an upload's file name in sandbox, before a suffix that
 * makes it unique is added. File systems limit names to 255 bytes.
 */
const MAX_NAME_BYTES = 200;

/**
 * Removes characters from start of text until it fits in given number of
 * bytes as UTF-8. The end, e.g. file extension, is kept.
 */
function truncateStart(text: string, maxBytes: number): string {
    const chars = Array.from(text); // Code points; doesn't split surrogates
    let bytes = Buffer.byteLength(text);
    let start = 0;
    while (bytes > maxBytes) {
        bytes -= Buffer.byteLength(chars[start++] as string);
    }
    return chars.slice(start).join('');
}

/**
 * Writes uploads to sandbox, except for those that it already has, e.g.
 * because it was forked from a sandbox that had them. An upload keeps its
 * path for as long as the conversation continues from the same sandbox.
 * Uploads never replace other files, e.g. those that model has created;
 * they get another name instead.
 * @param sandbox Sandbox.
 * @param projectId Project that the space is in.
 * @param spaceId Space where the attachments are used.
 * @param files Files that the sandbox should have, see conversationUploads().
 * @returns Uploads by attachment id, with their paths in this sandbox.
 */
export async function installUploads(
    sandbox: Sandbox,
    projectId: string,
    spaceId: string,
    files: UploadFile[],
): Promise<Map<string, Upload>> {
    const decoder = new TextDecoder();
    const manifestDir = MANIFEST_PATH.slice(0, MANIFEST_PATH.lastIndexOf('/'));
    const listing = await sandbox.runShell(
        `mkdir -p ${UPLOAD_DIR} ${manifestDir} && ls -1A ${UPLOAD_DIR}`,
    );
    const existing = new Set(decoder.decode(listing).split('\n'));
    const installed = parseManifest(
        decoder.decode(
            await sandbox.runShell(`cat ${MANIFEST_PATH} 2>/dev/null || true`),
        ),
    );

    // Names of uploads that model has moved or deleted are not reused either
    const used = new Set([...existing, ...installed.values()]);
    const uploads = new Map<string, Upload>();
    const missing: Upload[] = [];
    let changed = false;
    for (const file of files) {
        if (uploads.has(file.attachmentId)) {
            continue; // Same file attached again
        }
        let name = installed.get(file.attachmentId);
        if (name === undefined) {
            const [path] = uploadPaths([file.filename], used);
            name = (path as string).slice(UPLOAD_DIR.length + 1);
            installed.set(file.attachmentId, name);
            changed = true;
        }
        const upload = { ...file, path: `${UPLOAD_DIR}/${name}` };
        uploads.set(file.attachmentId, upload);
        if (!existing.has(name)) {
            missing.push(upload);
        }
    }

    await Promise.all(
        missing.map(async (upload) => {
            const content = await loadAttachment(
                projectId,
                spaceId,
                upload.attachmentId,
                upload.mediaType,
            );
            if (!content) {
                // Model is told about the file, and finds it missing
                console.warn('Missing attachment', upload.attachmentId);
                return;
            }
            await sandbox.writeFile(upload.path, new Uint8Array(content));
        }),
    );
    if (changed) {
        await sandbox.writeFile(
            MANIFEST_PATH,
            new TextEncoder().encode(
                JSON.stringify(Object.fromEntries(installed)),
            ),
        );
    }
    return uploads;
}

/**
 * Parses content of MANIFEST_PATH. Model can change it, so it is not trusted.
 * @returns File names in UPLOAD_DIR by attachment id; empty if the manifest
 * is missing or broken.
 */
function parseManifest(json: string): Map<string, string> {
    let entries: unknown;
    try {
        entries = JSON.parse(json);
    } catch {
        return new Map();
    }
    if (typeof entries !== 'object' || entries === null) {
        return new Map();
    }
    return new Map(
        Object.entries(entries).filter(
            (entry): entry is [string, string] =>
                typeof entry[1] === 'string' &&
                /^[^/\p{Cc}]+$/u.test(entry[1]) &&
                entry[1] !== '.' &&
                entry[1] !== '..',
        ),
    );
}

/**
 * Tells the model about an upload, in place of its content.
 */
export function uploadNote(upload: Upload): string {
    // Also given when the model is shown the file itself, see toPart() in context.ts
    return `<file>
<name>${upload.filename}</name>
<path>${upload.path}</path>
<type>${upload.mediaType}</type>
</file>`;
}
