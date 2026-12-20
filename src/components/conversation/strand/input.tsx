import { eq, type Row, update } from '@bensku/y-query';
import { useQuery, useRow } from '@bensku/y-query-react';
import { File as FileIcon, Paperclip, Send, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { useSpace, useSpaceDoc } from '@/context/space';
import { useOptionalUser } from '@/context/user';
import { useAutoExpandingTextarea } from '@/hooks/useAutoExpandingTextarea';
import { useAvailablePersonas } from '@/hooks/useAvailablePersonas';
import { ChoiceTable, NodeTable } from '@/tables/node';
import { UserSettingsTable } from '@/tables/user';
import { normalizeMediaType } from '@/utils/media-type';
import { type FileAttachment, useSendMessage } from '../hooks/useSendMessage';
import { PersonaBar } from './persona-bar';

async function uploadFile(
    projectId: string,
    spaceId: string,
    file: File,
): Promise<{ id: string }> {
    const formData = new FormData();
    formData.append('file', file);
    const response = await fetch(
        `/api/attachment/${projectId}/${spaceId}/upload`,
        {
            method: 'POST',
            body: formData,
        },
    );
    if (!response.ok) {
        throw new Error(`Upload failed: ${response.status}`);
    }
    return response.json();
}

interface PendingFile {
    file: File;
    id?: string;
    uploading: boolean;
    error?: string;
}

export function MessageInput({
    node: nodeSnapshot,
    selectNode,
}: {
    node: Row<typeof NodeTable> | null;
    selectNode: (id: string | null) => void;
}) {
    const doc = useSpaceDoc();
    // Caller's row may not update when its content changes (e.g. completed)
    // Hooks can't be conditional, so watch an empty key when there's no node
    const liveNode = useRow(doc, NodeTable, nodeSnapshot?.key ?? '', 'content');
    const node = nodeSnapshot ? (liveNode ?? nodeSnapshot) : null;
    const { projectId, spaceId, provider, readOnly } = useSpace();
    const [inputText, setInputText] = useState('');
    const [pendingFiles, setPendingFiles] = useState<PendingFile[]>([]);
    const [isDragging, setIsDragging] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const {
        ref: textareaRef,
        adjustHeight,
        resetHeight,
    } = useAutoExpandingTextarea();

    // Get choices for the current node (if any)
    const choices = useQuery(
        doc,
        ChoiceTable,
        () => (node ? eq('node', node.key) : eq('node', '')),
        [node?.key],
        'content',
    );

    // Get all personas (instance + space + user) and user's selection
    const {
        allPersonasWithSource,
        importablePersonas,
        slots,
        selectedPersonas,
        enabledPersonas,
    } = useAvailablePersonas(doc);
    const user = useOptionalUser();
    const userDoc = user?.userDoc ?? null;

    // Load user settings (with defaults)
    // Note: React hooks must be called unconditionally, so we query spaceDoc as
    // fallback when userDoc is null. The result is discarded in that case.
    const userSettingsQuery = useRow(
        userDoc ?? doc,
        UserSettingsTable,
        'settings',
        'content',
    );
    const userSettings = userDoc
        ? (userSettingsQuery ??
          UserSettingsTable.type.parse({ key: 'settings' }))
        : UserSettingsTable.type.parse({ key: 'settings' });
    const sendMessageOn = userSettings.sendMessageOn ?? 'ctrl+enter';
    const showReplySuggestions = userSettings.showReplySuggestions ?? true;

    const sendReply = useSendMessage(
        doc,
        provider,
        node,
        enabledPersonas,
        selectNode,
    );

    const addFiles = (files: FileList | File[]) => {
        if (!spaceId) return;
        const newFiles: PendingFile[] = Array.from(files).map((file) => ({
            file,
            uploading: true,
        }));
        setPendingFiles((prev) => [...prev, ...newFiles]);

        // Upload each file
        for (const pendingFile of newFiles) {
            uploadFile(projectId, spaceId, pendingFile.file)
                .then((result) => {
                    setPendingFiles((prev) =>
                        prev.map((f) =>
                            f.file === pendingFile.file
                                ? { ...f, id: result.id, uploading: false }
                                : f,
                        ),
                    );
                })
                .catch(() => {
                    setPendingFiles((prev) =>
                        prev.map((f) =>
                            f.file === pendingFile.file
                                ? {
                                      ...f,
                                      uploading: false,
                                      error: 'Upload failed',
                                  }
                                : f,
                        ),
                    );
                });
        }
    };

    const removeFile = (file: File) => {
        setPendingFiles((prev) => prev.filter((f) => f.file !== file));
    };

    const handleSend = async (text: string) => {
        // Wait for all uploads to complete
        const stillUploading = pendingFiles.some((f) => f.uploading);
        if (stillUploading) return;

        const files: FileAttachment[] = pendingFiles
            .filter(
                (f): f is PendingFile & { id: string } => !!f.id && !f.error,
            )
            .map((f) => ({
                id: f.id,
                // Same as what the server stored it as
                mediaType: normalizeMediaType(f.file.type),
                filename: f.file.name,
            }));

        const nodeKey = sendReply(text, files.length > 0 ? files : undefined);
        if (nodeKey) {
            setInputText('');
            setPendingFiles([]);
            resetHeight();
        }
    };

    const handleDragOver = (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragging(true);
    };

    const handleDragLeave = (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragging(false);
    };

    const handleDrop = (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragging(false);
        if (e.dataTransfer.files.length > 0) {
            addFiles(e.dataTransfer.files);
        }
    };

    const selectChoice = (choice: Row<typeof ChoiceTable>) => {
        if (choice.takesTo) {
            selectNode(choice.takesTo);
        } else {
            const nodeId = sendReply(choice.value);
            if (!nodeId) return;
            update(doc, ChoiceTable, {
                key: choice.key,
                takesTo: nodeId,
            });
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === 'Enter') {
            const isModified = e.ctrlKey || e.metaKey;
            const shouldSend =
                sendMessageOn === 'enter' ? !e.shiftKey : isModified;

            if (shouldSend) {
                e.preventDefault();
                if (enabledPersonas.length > 0) {
                    handleSend(inputText);
                }
            }
        }
    };

    const hasContent = inputText.trim() || pendingFiles.length > 0;
    // Node may have finished writing, but not yet saved its sandbox
    const parentCompleted = node?.completed ?? true;
    const canSend =
        hasContent &&
        parentCompleted &&
        enabledPersonas.length > 0 &&
        !pendingFiles.some((f) => f.uploading) &&
        provider !== null;

    if (readOnly) {
        return null;
    }

    return (
        <div className="flex gap-3">
            {/* Draft-style container */}
            {/* biome-ignore lint/a11y/noStaticElementInteractions: Drop zone for file uploads */}
            <div
                className={`flex-1 min-w-0 py-3 px-3 rounded-lg border border-dashed transition-colors ${
                    isDragging
                        ? 'border-blue-400 bg-blue-50/50'
                        : 'border-gray-300 bg-gray-50/50'
                }`}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
            >
                {/* Header */}
                <div className="flex items-start gap-2 mb-3">
                    <span className="inline-flex items-center gap-1.5 py-1 text-xs font-medium text-gray-500 shrink-0">
                        <span className="w-1.5 h-1.5 rounded-full bg-gray-400" />
                        Draft
                    </span>
                    <span className="py-1 text-xs text-gray-400">→</span>
                    <PersonaBar
                        spaceDoc={doc}
                        slots={slots}
                        selectedPersonas={selectedPersonas}
                        allPersonasWithSource={allPersonasWithSource}
                        importablePersonas={importablePersonas}
                    />
                </div>

                {/* Choices */}
                {showReplySuggestions && choices.length > 0 && (
                    <ChoiceButtons
                        choices={choices}
                        selectChoice={selectChoice}
                        disabled={!parentCompleted}
                    />
                )}

                {/* Pending file previews */}
                {pendingFiles.length > 0 && (
                    <div className="mb-3 flex flex-wrap gap-2">
                        {pendingFiles.map((pf, index) => (
                            <div
                                key={`${pf.file.name}-${index}`}
                                className={`relative group flex items-center gap-2 px-2 py-1 rounded-md text-xs ${
                                    pf.error
                                        ? 'bg-red-100 text-red-700'
                                        : pf.uploading
                                          ? 'bg-gray-200 text-gray-500'
                                          : 'bg-blue-100 text-blue-700'
                                }`}
                            >
                                {pf.file.type.startsWith('image/') ? (
                                    <img
                                        src={URL.createObjectURL(pf.file)}
                                        alt={pf.file.name}
                                        className="w-6 h-6 object-cover rounded"
                                    />
                                ) : (
                                    <FileIcon
                                        className="w-4 h-4"
                                        aria-hidden="true"
                                    />
                                )}
                                <span className="max-w-[100px] truncate">
                                    {pf.file.name}
                                </span>
                                {pf.uploading && (
                                    <span className="animate-pulse">...</span>
                                )}
                                <button
                                    type="button"
                                    onClick={() => removeFile(pf.file)}
                                    className="ml-1 p-0.5 rounded hover:bg-black/10"
                                    title="Remove"
                                >
                                    <X className="w-3 h-3" aria-hidden="true" />
                                </button>
                            </div>
                        ))}
                    </div>
                )}

                {/* Textarea with integrated buttons */}
                <div className="relative">
                    <input
                        ref={fileInputRef}
                        type="file"
                        multiple
                        className="hidden"
                        onChange={(e) => {
                            if (e.target.files) {
                                addFiles(e.target.files);
                                e.target.value = '';
                            }
                        }}
                    />
                    <textarea
                        ref={textareaRef}
                        value={inputText}
                        onChange={(e) => {
                            setInputText(e.target.value);
                            adjustHeight();
                        }}
                        onKeyDown={handleKeyDown}
                        placeholder={
                            sendMessageOn === 'enter'
                                ? 'Type a message... (Enter to send)'
                                : 'Type a message... (Ctrl+Enter to send)'
                        }
                        className="w-full resize-none rounded-lg bg-gray-50 border-0 px-3 py-2 pr-20 text-sm placeholder-gray-400 focus:outline-none focus:ring-1 focus:ring-gray-300 focus:bg-white transition-colors"
                        rows={2}
                    />
                    <div className="absolute right-2 bottom-2 flex items-center gap-1">
                        <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="p-1.5 rounded-md text-gray-400 hover:text-gray-600 hover:bg-gray-200 transition-colors"
                            title="Attach file"
                        >
                            <Paperclip className="w-5 h-5" aria-hidden="true" />
                        </button>
                        <button
                            type="button"
                            onClick={() => handleSend(inputText)}
                            disabled={!canSend}
                            className="p-1.5 rounded-md text-blue-500 hover:bg-blue-100 disabled:text-gray-300 disabled:hover:bg-transparent transition-colors"
                            title={
                                sendMessageOn === 'enter'
                                    ? 'Send (Enter)'
                                    : 'Send (Ctrl+Enter)'
                            }
                        >
                            <Send className="w-5 h-5" aria-hidden="true" />
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}

function ChoiceButtons({
    choices,
    selectChoice,
    disabled,
}: {
    choices: Row<typeof ChoiceTable>[];
    selectChoice: (choice: Row<typeof ChoiceTable>) => void;
    disabled: boolean;
}) {
    return (
        <div className="mb-3 space-y-1">
            {choices.map((choice, index) => {
                const isTaken = !!choice.takesTo;
                return (
                    <button
                        key={choice.key}
                        type="button"
                        onClick={() => selectChoice(choice)}
                        // Visited choices only navigate, so they still work
                        disabled={disabled && !isTaken}
                        className={`w-full text-left px-3 py-1.5 text-sm rounded-lg transition-colors flex items-center overflow-hidden disabled:opacity-50 disabled:cursor-not-allowed ${
                            isTaken
                                ? 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                                : 'bg-blue-50 text-blue-700 hover:bg-blue-100'
                        }`}
                    >
                        <span className="font-medium mr-2 flex-shrink-0">
                            {index + 1}.
                        </span>
                        <span className="truncate min-w-0">{choice.value}</span>
                        {isTaken && (
                            <span className="ml-2 text-xs text-gray-400 flex-shrink-0">
                                (visited)
                            </span>
                        )}
                    </button>
                );
            })}
        </div>
    );
}
