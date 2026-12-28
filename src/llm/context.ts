import { and, eq, getKey, type Row, select } from '@bensku/y-query';
import type { ModelMessage, UserContent } from 'ai';
import type * as Y from 'yjs';
import { FragmentTable, NodeTable } from '@/tables/node';
import {
    tryConvertToText as convertToText,
    loadAttachment,
} from './attachment';
import { stripCitationMarkers } from './cite/marker';
import { citationIds } from './cite/sources';
import type { Model } from './model';
import type { SkillSet } from './skill';
import { renderSkillInstructions, skillDir } from './skill/render';
import type { PersonaTools } from './tool';
import {
    fileOutputToModel,
    isFileToolOutput,
    viewableMediaTypes,
} from './tool/files';
import { UPLOAD_DIR, type Upload, uploadNote } from './upload';

export async function loadContext(
    projectId: string,
    spaceId: string,
    doc: Y.Doc,
    targetNode: Row<typeof NodeTable>,
    model: Model,
    options: {
        includeTarget?: boolean;
        filterReasoning?: boolean;
        filterToolUse?: boolean;
        /**
         * If the model has a sandbox, files that user has attached, by
         * attachment id. The model is told where they are in the sandbox,
         * instead of being given their content; except for images, which
         * it gets both ways.
         */
        uploads?: Map<string, Upload>;
    },
): Promise<ModelMessage[]> {
    // Get a chain of nodes from root to target
    const nodes = [];
    if (options.includeTarget) {
        nodes.push(targetNode);
    }

    let node = targetNode;
    for (;;) {
        const parent = getKey(doc, NodeTable, node.parentId);
        if (!parent) {
            break;
        }
        nodes.push(parent);
        node = parent;
    }
    nodes.reverse();

    // Convert each node into a message
    const futures: Promise<ModelMessage[]>[] = [];
    for (const node of nodes) {
        // For now, only take the main fragments
        const fragments = select(
            doc,
            FragmentTable,
            and(eq('node', node.key), eq('role', 'main')),
        );
        fragments.sort((a, b) => a.offset - b.offset);
        futures.push(
            toMessages(
                projectId,
                spaceId,
                node.role,
                fragments,
                model,
                !!options.filterReasoning,
                !!options.filterToolUse,
                options.uploads,
            ),
        );
    }
    const messages = (await Promise.all(futures)).flat();

    // Replace empty messages with placeholder content so that e.g. Anthropic API will work
    // Normally, empty messages should only occur due to bugs in Figments
    for (const message of messages) {
        if (message.content.length === 0) {
            message.content = [{ type: 'text', text: '(empty)' }];
        }
    }

    return messages;
}

/**
 * Appends persona's prompt suffix to the latest user message. The suffix is
 * intentionally not part of history: later generations don't see it in
 * earlier messages.
 *
 * Some closed models (notably, Opus 5.6 or 5.5, depending on Anthropic account)
 * may reject API calls due to this.
 * @param context Context to modify in place.
 * @param suffix Prompt suffix.
 */
export function appendPromptSuffix(context: ModelMessage[], suffix: string) {
    const prompt = context[context.length - 1];
    if (prompt?.role !== 'user') {
        return;
    }
    const text = `\n---\n${suffix}`;
    if (typeof prompt.content === 'string') {
        prompt.content += text;
        return;
    }
    // Prefer existing text part; not all open models handle many of them well
    const last = prompt.content[prompt.content.length - 1];
    if (last?.type === 'text') {
        last.text += text;
    } else {
        prompt.content.push({ type: 'text', text });
    }
}

async function toMessages(
    projectId: string,
    spaceId: string,
    creator: Row<typeof NodeTable>['role'],
    fragments: Row<typeof FragmentTable>[],
    model: Model,
    filterReasoning: boolean,
    filterToolUse: boolean,
    uploads: Map<string, Upload> | undefined,
): Promise<ModelMessage[]> {
    // A fragment may become several parts, e.g. an image and where it is
    const allParts = (
        await Promise.all(
            fragments.map((f) => toPart(projectId, spaceId, f, model, uploads)),
        )
    ).flat();
    // Text parts may carry signatures tied to reasoning (e.g. Gemini thoughtSignature)
    // When reasoning is filtered out (e.g. for summarizer model), drop those too
    if (filterReasoning) {
        for (const part of allParts) {
            if (part.type === 'text' && 'providerOptions' in part) {
                delete part.providerOptions;
            }
        }
    }
    // Citations can't be used without tools, and would end up in e.g. summaries
    if (filterToolUse) {
        const ids = citationIds(fragments);
        for (const part of allParts) {
            if (part.type === 'text' && part.text !== undefined) {
                part.text = stripCitationMarkers(part.text, (id) =>
                    ids.has(id),
                );
            }
        }
    }
    // Filter out reasoning and/or tool use if requested
    const parts = allParts.filter((part) => {
        if (filterReasoning && part.type === 'reasoning') return false;
        if (
            filterToolUse &&
            (part.type === 'tool-call' ||
                part.type === 'tool-result' ||
                part.type === 'turn_end')
        )
            return false;
        return true;
    });

    switch (creator) {
        case 'user':
            return [
                {
                    role: 'user',
                    content: parts as UserContent,
                },
            ];
        case 'llm': {
            const messages: ModelMessage[] = [
                {
                    role: 'assistant',
                    content: [],
                },
            ];
            let toolInProgress = false;
            for (const part of parts) {
                if (part.type === 'turn_end') {
                    // Begin new message, initially tool call, then assistant response
                    messages.push({
                        role: !toolInProgress ? 'tool' : 'assistant',
                        content: [],
                    });
                    toolInProgress = !toolInProgress;
                } else {
                    // Append to currently processed message
                    (messages[messages.length - 1]?.content as unknown[]).push(
                        part,
                    );
                }
            }
            // turn_end always appends a new message
            // However, after last turn we do NOT want a new empty message, so delete it
            if (messages[messages.length - 1]?.content.length === 0) {
                delete messages[messages.length - 1];
            }

            sortToolResults(messages);
            return messages;
        }
    }
}

/**
 * Sorts results in tool messages to the order that the tools were called in.
 * Fragments have them in the order that the (parallel) calls finished in, but
 * AI SDK sorts them before it sends them to the model. History must be exactly
 * what the model saw, lest some providers return errors.
 *
 * This may also positively affect prompt cache hit rates.
 * @param messages Messages of one node. Modified in place.
 */
function sortToolResults(messages: ModelMessage[]) {
    const callOrder = new Map<string, number>();
    for (const message of messages) {
        if (message?.role === 'assistant' && Array.isArray(message.content)) {
            for (const part of message.content) {
                if (part.type === 'tool-call') {
                    callOrder.set(part.toolCallId, callOrder.size);
                }
            }
        } else if (message?.role === 'tool') {
            const order = (part: (typeof message.content)[number]) =>
                (part.type === 'tool-result'
                    ? callOrder.get(part.toolCallId)
                    : undefined) ?? Number.MAX_SAFE_INTEGER;
            message.content.sort((a, b) => order(a) - order(b));
        }
    }
}

async function toPart(
    projectId: string,
    spaceId: string,
    fragment: Row<typeof FragmentTable>,
    model: Model,
    uploads: Map<string, Upload> | undefined,
) {
    const data = fragment.data;
    if (
        (data.type === 'toolCall' || data.type === 'toolResult') &&
        data.parent !== undefined
    ) {
        // Call made by code in sandbox; model saw only what the code output
        return [];
    }
    switch (data.type) {
        case 'text':
            return {
                type: 'text',
                text: data.text.toString(),
                providerOptions: data.providerOptions,
            };
        case 'thinking':
            return {
                type: 'reasoning',
                text: data.text.toString(),
                providerOptions: data.providerOptions,
            };
        case 'toolCall':
            return {
                type: 'tool-call',
                toolCallId: data.callId,
                toolName: data.toolName,
                input: data.input,
                providerExecuted: data.providerExecuted,
                providerOptions: data.providerOptions,
            };
        case 'toolResult':
            return {
                type: 'tool-result',
                toolCallId: data.callId,
                toolName: data.toolName,
                // Files that tool showed to the model are stored as attachments
                output: isFileToolOutput(data.output)
                    ? await fileOutputToModel(
                          data.output,
                          viewableMediaTypes(model),
                          (file) =>
                              loadAttachment(
                                  projectId,
                                  spaceId,
                                  file.attachmentId,
                                  file.mediaType,
                              ),
                      )
                    : data.output,
                providerOptions: data.providerOptions,
            };
        case 'file': {
            const upload = uploads?.get(data.attachmentId);
            if (upload) {
                // Model reads the file from its sandbox, if it needs to
                const note = {
                    type: 'text' as const,
                    text: uploadNote(upload),
                };
                // Images are also shown as-is, if possible; not all models
                // can view files in sandbox. Other files, e.g. PDFs, would
                // bloat the context, and sandbox has tools for reading them.
                if (
                    !data.mediaType.startsWith('image/') ||
                    !model.config.supportedMediaTypes.includes(data.mediaType)
                ) {
                    return note;
                }
                const image = await loadAttachment(
                    projectId,
                    spaceId,
                    data.attachmentId,
                    data.mediaType,
                );
                if (!image) {
                    return note; // Missing from sandbox too; model finds out
                }
                return [
                    note,
                    {
                        type: 'file' as const,
                        data: image,
                        mediaType: data.mediaType,
                        filename: data.filename,
                    },
                ];
            }
            // TODO optionally use presigned URLs to avoid downloading data in memory
            const content = await loadAttachment(
                projectId,
                spaceId,
                data.attachmentId,
                data.mediaType,
            );
            if (!content) {
                throw new Error(`missing file ${data.attachmentId}`);
            }
            if (model.config.supportedMediaTypes.includes(data.mediaType)) {
                return {
                    type: 'file',
                    data: content,
                    mediaType: data.mediaType,
                    filename: data.filename,
                    // Enable citations for documents (PDFs)
                    providerOptions: {
                        anthropic: {
                            citations: { enabled: true },
                            title: data.filename,
                        },
                    },
                };
            } else {
                const text = convertToText(
                    content,
                    data.mediaType,
                    data.filename,
                );
                return {
                    type: 'text',
                    text,
                };
            }
        }
        case 'citation':
            // Model saw these as output of the code that created them
            return [];
        case 'links':
            // Already in text; only for deciding what can be requested
            return [];
        case 'turn_end':
            return {
                type: 'turn_end',
            };
        case 'error':
        case 'warning':
            return {
                type: 'text',
                text: data.message,
            };
        default:
            throw new Error(
                `unknown fragment type: ${(data as { type: string }).type}`,
            );
    }
}

/**
 * Composes a system prompt that instructs the model about skills and tools it has available.
 * @param prompt Persona's system prompt.
 * @param skills Discoverable skills.
 * @param tools Available (guest) tools. Only names and short descriptions of
 * the tools that persona explicitly enables are included; skills are expected
 * to introduce the tools they use. See {@link installToolDocs} for the rest.
 */
export function systemPrompt(
    prompt: string,
    skills: SkillSet,
    tools: PersonaTools,
): string {
    // If there are no skills or tools, make sure user-specified prompt is used exactly as-is
    // Model also doesn't have a sandbox then
    if (skills.discoverable.length === 0 && tools.tools.length === 0) {
        return prompt;
    }

    const sections = [prompt.trim()];
    sections.push(`# Sandbox
You have a sandbox Linux machine with Bun JavaScript runtime, Python and many CLI tools. Run code in it with the \`bash\` and \`js\` tools.

Files that the user attaches to messages are in \`${UPLOAD_DIR}\`; you are told their paths. Images may also be shown to you directly; read other files from the sandbox.

Files in the sandbox persist for the whole conversation. Running processes and JS state are cleared once you finish replying to the current user message.

The sandbox has no direct Internet access. Use skills and tools to access information on Internet or, if unable, let the user know what you could not do.`);

    // Tools that were enabled only because skills use them are left to those skills
    if (tools.explicit.length > 0) {
        // Only what each tool is for; js tool's description tells how to call tools
        // and where their full docs are
        const index = tools.explicit
            .map((tool) => `- ${tool.name}: ${summary(tool.description)}`)
            .join('\n');
        const guide =
            skills.discoverable.length > 0
                ? '\n\nSkills explain when and how to use your tools.'
                : '';
        sections.push(`# Tools

Available tools:
${index}${guide}`);
    }

    // Autoloaded skills are included below, so the model shouldn't be told to read them
    const indexed = skills.discoverable.filter(
        (skill) => !skills.autoload.includes(skill),
    );
    if (indexed.length > 0) {
        const index = indexed
            .map((skill) => `- ${skill.name}: ${skill.description}`)
            .join('\n');
        sections.push(`# Skills

Each skill has instructions and files for a specific task. Before you do a task a skill covers, call the \`load_skill\` tool with the skill's name and follow the instructions it returns. Files of a skill are in \`/skills/<name>\` in the sandbox.

Available skills:
${index}`);
    }

    // Skills that the model doesn't need to load itself
    for (const skill of skills.autoload) {
        // Same as what load_skill would return, tool signatures included
        const instructions = renderSkillInstructions(skill, tools.tools);
        if (instructions) {
            const dir = skillDir(skill.name);
            sections.push(
                `# Skill: ${skill.name}\n\nThis is \`${dir}/SKILL.md\`; you don't need to load it. Files it mentions are in \`${dir}\` in your sandbox.\n\n${instructions}`,
            );
        }
    }

    return sections.filter((section) => section.length > 0).join('\n\n');
}

/**
 * Shortens a tool description to its first line, which is enough to tell
 * what the tool is for. Tool docs in sandbox have the full description.
 */
function summary(description: string): string {
    return description.trim().split('\n', 1)[0]?.trim() ?? '';
}
