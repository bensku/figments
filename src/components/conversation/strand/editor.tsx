import { eq, select } from '@bensku/y-query';
import { useQuery, useRow } from '@bensku/y-query-react';
import { File as FileIcon, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/input';
import { useSpace, useSpaceDoc } from '@/context/space';
import { useAutoExpandingTextarea } from '@/hooks/useAutoExpandingTextarea';
import { useAvailablePersonas } from '@/hooks/useAvailablePersonas';
import { useUserSettings } from '@/hooks/useUserSettings';
import { FragmentTable, NodeTable } from '@/tables/node';
import {
    type FileAttachment,
    submitUserMessage,
} from '../hooks/useSendMessage';

/**
 * Reads what user wrote in a node: its text and attached files.
 */
function readUserContent(doc: ReturnType<typeof useSpaceDoc>, nodeId: string) {
    const fragments = select(doc, FragmentTable, eq('node', nodeId)).sort(
        (a, b) => a.offset - b.offset,
    );
    const texts: string[] = [];
    const files: FileAttachment[] = [];
    for (const { data } of fragments) {
        if (data.type === 'text') {
            texts.push(data.text.toString());
        } else if (data.type === 'file') {
            files.push({
                id: data.attachmentId,
                mediaType: data.mediaType,
                filename: data.filename,
            });
        }
    }
    return { text: texts.join('\n\n'), files };
}

/**
 * Lets user edit a message that they sent. The message itself is never
 * changed: sending the edit creates a new message next to it, as a sibling
 * that the same personas reply to.
 */
export function MessageEditor({
    nodeId,
    onClose,
    focusNode,
}: {
    nodeId: string;
    onClose: () => void;
    focusNode: (id: string | null) => void;
}) {
    const doc = useSpaceDoc();
    const { provider } = useSpace();
    const node = useRow(doc, NodeTable, nodeId, 'content');
    const parent = useRow(doc, NodeTable, node?.parentId ?? '', 'content');
    const replies = useQuery(
        doc,
        NodeTable,
        () => eq('parentId', nodeId),
        [nodeId],
        'content',
    );
    const { enabledPersonas } = useAvailablePersonas(doc);
    const { sendMessageOn } = useUserSettings();

    // Content when editing started; later changes by others don't reset it
    const [original] = useState(() => readUserContent(doc, nodeId));
    const [text, setText] = useState(original.text);
    const [files, setFiles] = useState(original.files);
    const { ref: textareaRef, adjustHeight } = useAutoExpandingTextarea();

    useEffect(() => {
        const textarea = textareaRef.current;
        if (!textarea) return;
        adjustHeight();
        textarea.focus();
        textarea.setSelectionRange(
            textarea.value.length,
            textarea.value.length,
        );
    }, [textareaRef, adjustHeight]);

    if (!node) {
        return null;
    }

    // Edit is answered by those who answered the original, if anyone did
    const replyPersonas = [
        ...new Set(
            replies.filter((r) => r.role === 'llm').map((r) => r.author),
        ),
    ];
    const personaKeys =
        replyPersonas.length > 0
            ? replyPersonas
            : enabledPersonas.map((p) => p.key);

    const changed =
        text !== original.text || files.length !== original.files.length;
    // Reply would not see sandbox of parent until it completes
    const parentCompleted = node.parentId === 'root' || !!parent?.completed;
    const canSend =
        changed &&
        (text.trim() !== '' || files.length > 0) &&
        parentCompleted &&
        personaKeys.length > 0 &&
        provider !== null;

    const handleSend = () => {
        if (!canSend || !provider) return;
        const { nodeKey, replyKeys } = submitUserMessage(
            doc,
            provider,
            node.parentId,
            text,
            files,
            personaKeys,
        );
        onClose();
        focusNode(replyKeys.length === 1 ? (replyKeys[0] ?? nodeKey) : nodeKey);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
        } else if (e.key === 'Enter') {
            const isModified = e.ctrlKey || e.metaKey;
            const shouldSend =
                sendMessageOn === 'enter' ? !e.shiftKey : isModified;
            if (shouldSend) {
                e.preventDefault();
                handleSend();
            }
        }
    };

    return (
        <div className="py-2 pl-3 border-l-4 border-tint-solid">
            <div className="flex items-center gap-2 mb-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-tint-fg">
                    <span className="w-1.5 h-1.5 rounded-full bg-tint-solid" />
                    You
                </span>
                <span className="text-xs text-fg-subtle">editing</span>
            </div>

            {files.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-2">
                    {files.map((file) => (
                        <div
                            key={file.id}
                            className="flex items-center gap-2 px-2 py-1 rounded-control text-xs bg-fill text-fg"
                        >
                            <FileIcon className="w-4 h-4" aria-hidden="true" />
                            <span
                                className="max-w-[200px] truncate"
                                title={file.filename}
                            >
                                {file.filename}
                            </span>
                            <button
                                type="button"
                                onClick={() =>
                                    setFiles((prev) =>
                                        prev.filter((f) => f !== file),
                                    )
                                }
                                className="p-0.5 rounded-inner hover:bg-hover focus-visible:focus-ring"
                                title="Remove"
                                aria-label={`Remove ${file.filename}`}
                            >
                                <X className="w-3 h-3" aria-hidden="true" />
                            </button>
                        </div>
                    ))}
                </div>
            )}

            <Textarea
                ref={textareaRef}
                value={text}
                onChange={(e) => {
                    setText(e.target.value);
                    adjustHeight();
                }}
                onKeyDown={handleKeyDown}
                aria-label="Edit message"
                className="w-full resize-none overflow-hidden"
                rows={2}
            />

            <div className="mt-2 flex justify-end gap-2">
                <Button variant="ghost" size="sm" onClick={onClose}>
                    Cancel
                </Button>
                <Button
                    variant="primary"
                    size="sm"
                    onClick={handleSend}
                    disabled={!canSend}
                    title={
                        sendMessageOn === 'enter'
                            ? 'Send (Enter)'
                            : 'Send (Ctrl+Enter)'
                    }
                >
                    Send
                </Button>
            </div>
        </div>
    );
}
