import { getKey, type Row, upsert } from '@bensku/y-query';
import type { HocuspocusProvider } from '@hocuspocus/provider';
import * as Y from 'yjs';
import { sendMessage } from '@/sync/hocuspocus';
import { FragmentTable, NodeTable } from '@/tables/node';
import type { PersonaTable } from '@/tables/persona';

export type FileAttachment = {
    id: string;
    mediaType: string;
    filename: string;
};

/**
 * Creates a user node with given content under a parent, and LLM nodes
 * that reply to it as each of the given personas, then asks the server to
 * generate them.
 * @param parentId Key of parent node, or 'root'.
 * @param personaKeys Keys of personas that will reply.
 * @returns Key of the user node, and keys of its replies.
 */
export function submitUserMessage(
    doc: Y.Doc,
    provider: HocuspocusProvider,
    parentId: string,
    text: string,
    files: FileAttachment[],
    personaKeys: string[],
): { nodeKey: string; replyKeys: string[] } {
    let offset = 0;

    // Submit user message
    const nodeKey = crypto.randomUUID();
    upsert(doc, NodeTable, {
        key: nodeKey,
        parentId,
        role: 'user',
        createdAt: Date.now(),
        author: '',
        summary: text,
        completed: true,
    });

    // Create text fragment (if there's text)
    const fragmentKey = crypto.randomUUID();
    if (text.trim()) {
        upsert(doc, FragmentTable, {
            key: fragmentKey,
            node: nodeKey,
            role: 'main',
            offset: offset++,
            createdAt: Date.now(),
            data: {
                type: 'text',
                text: new Y.Text(),
            },
        });

        const userFragment = getKey(doc, FragmentTable, fragmentKey);
        if (userFragment?.data.type === 'text') {
            userFragment.data.text.insert(0, text);
        }
    }

    // Create file fragments with incrementing timestamps
    for (const file of files) {
        upsert(doc, FragmentTable, {
            key: crypto.randomUUID(),
            node: nodeKey,
            role: 'main',
            offset: offset++,
            createdAt: Date.now(),
            data: {
                type: 'file',
                attachmentId: file.id,
                mediaType: file.mediaType,
                filename: file.filename,
            },
        });
    }

    // Request LLM nodes to be generated as replies
    const replyKeys: string[] = [];
    for (const personaKey of personaKeys) {
        const replyKey = crypto.randomUUID();
        upsert(doc, NodeTable, {
            key: replyKey,
            parentId: nodeKey,
            role: 'llm',
            createdAt: Date.now(),
            author: personaKey,
            summary: '',
            completed: false,
        });

        // Request generation via stateless message
        sendMessage(provider, {
            type: 'generate',
            node: replyKey,
            role: 'main',
            force: false,
        });
        replyKeys.push(replyKey);
    }

    return { nodeKey, replyKeys };
}

export function useSendMessage(
    doc: Y.Doc,
    provider: HocuspocusProvider | null,
    parentNode: Row<typeof NodeTable> | null,
    personas: Row<typeof PersonaTable>[],
    selectNode: (id: string | null) => void,
) {
    const sendReply = (text: string, files?: FileAttachment[]) => {
        if (!provider) return;
        if (!text.trim() && (!files || files.length === 0)) return;
        // Reply would not see sandbox of parent until it completes
        if (parentNode && !parentNode.completed) return;

        const { nodeKey, replyKeys } = submitUserMessage(
            doc,
            provider,
            parentNode?.key ?? 'root',
            text,
            files ?? [],
            personas.map((persona) => persona.key),
        );

        selectNode(
            replyKeys.length === 1 ? (replyKeys[0] ?? nodeKey) : nodeKey,
        );
        return nodeKey;
    };

    return sendReply;
}
