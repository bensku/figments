import { getKey, type Row, update, upsert } from '@bensku/y-query';
import {
    generateText,
    isStepCount,
    type LanguageModelMiddleware,
    type ModelMessage,
    Output,
    type ProviderMetadata,
    streamText,
    type ToolSet,
    wrapLanguageModel,
} from 'ai';
import * as Y from 'yjs';
import z from 'zod';
import { CONFIG } from '@/config';
import type { ModelPrivacy } from '@/config/schema';
import { saveAttachment } from '@/llm/attachment';
import { type CacheStyle, createCacheMiddleware } from '@/llm/cache';
import { SANDBOX_RUNTIME, spaceSandboxOwner } from '@/sandbox';
import type { Sandbox } from '@/sandbox/api';
import { sandboxAccessTools } from '@/sandbox/tool';
import { openDocServer } from '@/sync/server';
import {
    ChoiceTable,
    EventTable,
    FragmentTable,
    NodeTable,
} from '@/tables/node';
import { SpaceTable } from '@/tables/user';
import {
    type Citation,
    extractDocumentCitation,
    extractRawCitation,
} from './citation';
import { loadContext, systemPrompt } from './context';
import {
    applyPrefill,
    personaToHeaders,
    personaToProviderOptions,
    personaToReasoning,
    personaToTools,
} from './feature/adapter';
import { PROVIDER_QUIRKS } from './feature/quirk';
import { MODEL_MAP, type Model } from './model';
import { getPersona } from './persona';
import { meetsPrivacy } from './privacy';
import { skillsForPersona } from './skill';
import { installSkills } from './skill/install';
import { skillTools } from './skill/tool';
import { toolsForPersona } from './tool';
import { installToolDocs } from './tool/docs';
import { isFileToolOutput, viewableMediaTypes } from './tool/files';
import { type ToolCallStart, ToolRunner } from './tool/runner';
import { conversationUploads, installUploads, type Upload } from './upload';

type FragmentRole = Row<typeof FragmentTable>['role'];

/**
 * Sandboxes that are being checkpointed after generation of their nodes
 * completed. Generation of a descendant must wait for that, or it would
 * continue from an older sandbox.
 */
const PENDING_CHECKPOINTS = new Map<string, Promise<void>>();

function pendingCheckpointKey(userId: string, spaceId: string, node: string) {
    return `${userId}/${spaceId}/${node}`;
}

/**
 * Generates content of a node.
 * @param minPrivacy Least private level of models that content of the space
 * may be sent to, or undefined if there is no requirement.
 * @param signal Stops the generation, e.g. if the space is deleted. Sandbox
 * is then not checkpointed.
 */
export async function generateFragments(
    userId: string,
    doc: Y.Doc,
    node: Row<typeof NodeTable>,
    role: FragmentRole,
    spaceId: string,
    minPrivacy: ModelPrivacy | undefined,
    signal?: AbortSignal,
) {
    let offset = 0;
    /**
     * Appends a fragment to currently generated node.
     * @param data Fragment data.
     * @returns The newly appended fragment. You can write text to it.
     */
    const newFragment = (data: Row<typeof FragmentTable>['data']) => {
        const key = crypto.randomUUID();
        upsert(doc, FragmentTable, {
            key,
            node: node.key,
            role,
            offset,
            createdAt: Date.now(),
            data,
        });

        // We'll need to add fragments between the current ones after the fact
        // because AI SDK's streaming support has tendency to filter "unimportant" details
        // such as entire server-side tool calls out...
        // And it turns out, LLM APIs are VERY picky about where those should be put to :/
        offset += 100;

        // biome-ignore lint/style/noNonNullAssertion: we just created this
        return getKey(doc, FragmentTable, key)!;
    };
    const newEvent = (type: Row<typeof EventTable>['type']) => {
        upsert(doc, EventTable, {
            key: crypto.randomUUID(),
            node: node.key,
            type,
            time: Date.now(),
        });
    };
    /**
     * Ends generation before anything is sent to the model, showing why.
     * The node must still be completed, or it would seem to generate forever.
     */
    const failBeforeStart = (message: string) => {
        newFragment({ type: 'error', kind: 'internal', message });
        update(doc, NodeTable, {
            key: node.key,
            completed: true,
            // Cleared in case this is regenerated; there is no new sandbox
            sandboxId: undefined,
        });
    };
    newEvent('generate_start'); // Started processing the generation request

    let persona = getPersona(doc, node.author);
    if (!persona) {
        persona = getPersona(doc, 'default');
        if (!persona) {
            failBeforeStart('Preset not available!');
            console.error(
                'Missing persona',
                node.author,
                'AND missing default model',
            );
            return;
        } else {
            newFragment({
                type: 'warning',
                message:
                    'Preset was not available, continuing with default preset.',
            });
        }
    }
    let model = MODEL_MAP.get(persona.model);
    if (!model) {
        // Model unavailable; log a warning and continue
        model = MODEL_MAP.get('default');
        if (!model) {
            failBeforeStart(
                'The AI model used by preset and default model are both unavailable!',
            );
            console.error(
                'Missing model',
                persona.model,
                'AND missing default model',
            );
            return;
        } else {
            newFragment({
                type: 'warning',
                message:
                    'The AI model used by preset is not available. Continuing with default model.',
            });
        }
    }
    // Never send anything to models that user doesn't trust with it
    // Checked after picking the model, so that this applies to fallbacks too
    if (!meetsPrivacy(model.config.privacy, minPrivacy)) {
        failBeforeStart(
            `Privacy of model ${model.config.displayName} does not meet your minimum requirements. Pick a different model, or change the level in settings.`,
        );
        return;
    }

    // Get list of quirks we need to work around with the model's provider
    const quirks = PROVIDER_QUIRKS[model.config.provider] ?? [];

    // TODO non-main fragment handling

    const skills = skillsForPersona(persona);
    // Guest tools, i.e. the tools the model will call from sandbox using JS
    const guestTools = toolsForPersona(persona, skills.discoverable);

    // Generate system prompts that includes skill index (if we have skills)
    // Empty system prompt is not sent at all; some providers reject it
    const system =
        systemPrompt(persona.systemPrompt ?? '', skills, guestTools) ||
        undefined;

    // If we have ANY tools or skills, the model gets a sandbox
    const usesSandbox =
        guestTools.tools.length > 0 || skills.discoverable.length > 0;
    // Files from user are then put there, instead of giving them to the
    // model. Set once they are there, since that decides their paths.
    let uploads: Map<string, Upload> | undefined;

    // Create host tools, i.e. the tools we'll expose DIRECTLY to the model
    const hostTools: ToolSet = {
        ...personaToTools(model.config.provider, persona),
    };
    let sandbox: Sandbox | undefined;
    // Stops guest tool calls that are still running when generation ends
    const guestToolAbort = new AbortController();
    // Called once generation is in a state where its failure is reported
    const setupSandbox = async () => {
        // Load sandbox and give model access to it
        // Only LLM nodes have sandboxId, our immediate parent is user node
        let checkpointId: string | undefined;
        for (
            let ancestor = getKey(doc, NodeTable, node.parentId);
            ancestor && !checkpointId;
            ancestor = getKey(doc, NodeTable, ancestor.parentId)
        ) {
            // Ancestor may have completed, but still be saving its sandbox
            await PENDING_CHECKPOINTS.get(
                pendingCheckpointKey(userId, spaceId, ancestor.key),
            );
            checkpointId = getKey(doc, NodeTable, ancestor.key)?.sandboxId;
        }
        // Checkpoints are deleted with the space, see deleteSpace()
        const owner = spaceSandboxOwner(userId, spaceId);
        sandbox = checkpointId
            ? await SANDBOX_RUNTIME.fork(checkpointId, owner)
            : await SANDBOX_RUNTIME.create({}, owner); // TODO sandbox options
        // System prompt tells model where skills are; reinstall in case they've changed
        await installSkills(sandbox, skills.discoverable, guestTools.tools);
        // System prompt has only tool names; the rest is in these docs
        await installToolDocs(sandbox, guestTools.tools);
        // Context tells model where files from user are
        uploads = await installUploads(
            sandbox,
            userId,
            spaceId,
            conversationUploads(doc, node),
        );
        // Calls in progress, by call id
        const guestCalls = new Map<string, ToolCallStart>();
        const guestToolRunner = new ToolRunner(
            guestTools.tools,
            // Stored like calls that the model makes itself, so that UI
            // shows them the same way; they are not sent to models
            (event) => {
                if (event.type === 'start') {
                    guestCalls.set(event.callId, event);
                    newFragment({
                        type: 'toolCall',
                        callId: event.callId,
                        toolName: event.toolName,
                        input: displayValue(event.input),
                        parent: event.parentId,
                    });
                    return;
                }
                const call = guestCalls.get(event.callId);
                guestCalls.delete(event.callId);
                if (!call) {
                    return;
                }
                newFragment({
                    type: 'toolResult',
                    callId: event.callId,
                    toolName: call.toolName,
                    // Same shapes as results of model's calls have
                    output:
                        event.error === undefined
                            ? {
                                  type: 'json',
                                  value: displayValue(event.output) ?? null,
                              }
                            : { type: 'error-text', value: event.error },
                    parent: call.parentId,
                });
            },
            guestToolAbort.signal,
            guestTools.configs,
        );
        // Files that model views are kept, since they are part of the context
        const mediaTypes = viewableMediaTypes(model);
        Object.assign(
            hostTools,
            sandboxAccessTools(
                sandbox,
                guestToolRunner,
                guestTools.tools.length > 0,
                mediaTypes.length > 0
                    ? {
                          mediaTypes,
                          save: (mediaType, data) =>
                              saveAttachment(userId, spaceId, mediaType, data),
                      }
                    : undefined,
            ),
        );
        // Skills are in sandbox, but model gets one host tool for loading them
        Object.assign(hostTools, skillTools(skills, guestTools.tools));
        newEvent('sandbox_ready');
    };

    // Checkpoints the sandbox and stores id of the checkpoint to node
    const saveSandbox = async (sandbox: Sandbox) => {
        try {
            const sandboxId = await sandbox.checkpoint();
            update(doc, NodeTable, { key: node.key, sandboxId });
        } catch (e) {
            // Next generation continues from the previous checkpoint, if any
            console.warn('Sandbox checkpoint failed', e);
            newFragment({
                type: 'warning',
                message:
                    'Saving the sandbox failed. Files changed during this message were lost.',
            });
            // Don't leave the sandbox running
            await sandbox
                .destroy()
                .catch((e) => console.warn('Sandbox cleanup failed', e));
        }
        newEvent('sandbox_done');
    };

    let errored = false;
    let inputTokens: number | undefined;
    let cachedInputTokens: number | undefined;
    let outputTokens: number | undefined;
    // What we'll be feeding to the LLM
    let context: Awaited<ReturnType<typeof loadContext>> = [];
    try {
        // Before context, which tells model where its files are in sandbox
        if (usesSandbox) {
            await setupSandbox();
        }

        context = await loadContext(userId, spaceId, doc, node, model, {
            uploads,
        });

        // Patch context with persona's options
        const prompt = context[context.length - 1];
        if (prompt) {
            if (persona.promptSuffix) {
                prompt.content += `\n---\n${persona.promptSuffix}`;
            }
        }
        // Apply prefill if model supports it
        const messagesWithPrefill = applyPrefill(
            model.config.provider,
            persona,
            context,
        );
        newEvent('context_ready'); // We have context as list of AI SDK messages

        // Wrap with cache middleware for supported providers to reduce
        // input token costs during multi-step tool use
        const cacheStyle: CacheStyle | undefined =
            model.config.provider === 'anthropic' ||
            model.config.provider === 'vertexAnthropic'
                ? 'anthropic'
                : model.config.provider === 'bedrockAnthropic'
                  ? 'bedrock'
                  : undefined;
        // Stream parts don't tell when provider responded: first one AI SDK
        // emits per step comes with the first SSE event, which may well
        // carry the first token. But doStream() resolves on response headers.
        let streamStarted = false;
        const connectMiddleware: LanguageModelMiddleware = {
            specificationVersion: 'v3',
            wrapStream: async ({ doStream }) => {
                const result = await doStream();
                if (!streamStarted) {
                    newEvent('stream_start'); // We're connected to LLM provider!
                    streamStarted = true;
                }
                return result;
            },
        };
        const wrappedModel = wrapLanguageModel({
            // biome-ignore lint/suspicious/noExplicitAny: wrapLanguageModel expects LanguageModelV3
            model: model.model as any,
            middleware: cacheStyle
                ? [connectMiddleware, createCacheMiddleware(cacheStyle)]
                : connectMiddleware,
        });

        // And now we can actually generate
        const result = streamText({
            model: wrappedModel,
            system,
            messages: messagesWithPrefill,

            // Expose provider's server tools (if enabled) and sandbox access to model
            // Our own tools are just JS upcalls from the sandbox
            tools: hostTools,
            abortSignal: signal,

            // Thinking configuration; AI SDK maps this to what the model supports
            reasoning: personaToReasoning(model.config.provider, persona),

            // Do same for features implemented with provider-specific API options
            providerOptions: personaToProviderOptions(model.config, persona),

            // And for headers to e.g. enable beta features
            headers: personaToHeaders(model.config.provider, persona),

            stopWhen: isStepCount(persona.maxToolCalls),

            include: {
                rawChunks: true,
            },
        });

        // Stream parts and create/update fragments as needed
        let current: Row<typeof FragmentTable> | null = null;
        // Track citations for current text block (source events arrive before text-end)
        let currentBlockCitations: Citation[] = [];
        // Provider metadata (thinking signatures, encrypted reasoning, item ids...)
        // of the current text/reasoning block. This must be sent back as-is,
        // or providers may reject the reconstructed history.
        // Mirrors how AI SDK builds response messages: last non-null metadata
        // from start/delta/end parts wins.
        let currentMetadata: ProviderMetadata | undefined;

        /**
         * Finishes the current text or reasoning block, persisting its
         * provider metadata (and citations, for text).
         */
        const endBlock = () => {
            if (!current) return;
            if (current.data.type === 'thinking') {
                update(doc, FragmentTable, {
                    key: current.key,
                    data: {
                        type: 'thinking',
                        providerOptions: currentMetadata,
                    },
                });
            } else if (current.data.type === 'text') {
                update(doc, FragmentTable, {
                    key: current.key,
                    data: {
                        type: 'text',
                        providerOptions: currentMetadata,
                        citations:
                            currentBlockCitations.length > 0
                                ? currentBlockCitations
                                : undefined,
                    },
                });
            }
            fragments.push(current);
            current = null;
            currentMetadata = undefined;
        };

        /**
         * Records result of a tool call (successful or not).
         */
        const toolResult = (
            callId: string,
            toolName: string,
            output: unknown,
            providerExecuted: boolean | undefined,
            providerMetadata: ProviderMetadata | undefined,
        ) => {
            if (!providerExecuted) {
                // Client-side tool results can't be stuffed to same message as their calls
                // AI SDK emits finish-step only after tool results, so add turn_end ourself
                if (
                    fragments[fragments.length - 1]?.data.type !== 'toolResult'
                ) {
                    // However, allow putting multiple tool results into one result message
                    fragments.push(newFragment({ type: 'turn_end' }));
                }
            }
            fragments.push(
                newFragment({
                    type: 'toolResult',
                    callId,
                    toolName,
                    output,
                    providerOptions: providerMetadata,
                }),
            );
        };

        const fragments: Row<typeof FragmentTable>[] = [];
        let firstTokenReceived = false;
        for await (const part of result.stream) {
            switch (part.type) {
                case 'reasoning-start': {
                    // Some "OpenAI-compatible" providers (looking at you, Baseten) may send
                    // reasoning-start and reasoning-end for each token!
                    const prev = fragments[fragments.length - 1];
                    if (
                        quirks.includes('repeat-reasoning-ends') &&
                        prev?.data.type === 'thinking'
                    ) {
                        // Definitely do not create new fragments in that case
                        current = prev;
                        currentMetadata =
                            part.providerMetadata ?? prev.data.providerOptions;
                        fragments.pop();
                    } else {
                        // Normal reasoning start
                        current = newFragment({
                            type: 'thinking',
                            text: new Y.Text(),
                            providerOptions: undefined,
                        });
                        currentMetadata = part.providerMetadata;
                    }
                    break;
                }
                case 'reasoning-delta':
                    if (!firstTokenReceived) {
                        newEvent('first_token'); // LLM is generating something!
                        firstTokenReceived = true;
                    }
                    if (current?.data.type === 'thinking') {
                        current.data.text.insert(
                            current.data.text.length,
                            part.text.toString(),
                        );
                    } else {
                        throw new Error(
                            `reasoning-delta outside reasoning block (current: ${current?.data.type})`,
                        );
                    }
                    currentMetadata = part.providerMetadata ?? currentMetadata;
                    break;
                case 'reasoning-end':
                    if (current?.data.type === 'thinking') {
                        currentMetadata =
                            part.providerMetadata ?? currentMetadata;
                        endBlock();
                    }
                    break;
                case 'text-start':
                    // openaiCompatible may sometimes produce reasoning-end in wrong place
                    if (current?.data.type === 'thinking') {
                        endBlock();
                    }
                    currentBlockCitations = []; // Reset for new text block
                    current = newFragment({
                        type: 'text',
                        text: new Y.Text(),
                    });
                    currentMetadata = part.providerMetadata;
                    break;
                case 'text-delta':
                    if (!firstTokenReceived) {
                        newEvent('first_token'); // LLM is generating something!
                        firstTokenReceived = true;
                    }
                    if (current?.data.type === 'text') {
                        current.data.text.insert(
                            current.data.text.length,
                            part.text.toString(),
                        );
                    } else {
                        throw new Error(
                            `text-delta outside text block (current: ${current?.data.type})`,
                        );
                    }
                    currentMetadata = part.providerMetadata ?? currentMetadata;
                    break;
                case 'text-end':
                    if (current?.data.type === 'text') {
                        currentMetadata =
                            part.providerMetadata ?? currentMetadata;
                        endBlock();
                    }
                    currentBlockCitations = [];
                    break;
                case 'tool-call':
                    // Unlikely but not impossible that model immediately produces a tool call
                    if (!firstTokenReceived) {
                        newEvent('first_token'); // LLM is generating something!
                        firstTokenReceived = true;
                    }
                    fragments.push(
                        newFragment({
                            type: 'toolCall',
                            callId: part.toolCallId,
                            toolName: part.toolName,
                            input: part.input,
                            providerExecuted: part.providerExecuted,
                            providerOptions: part.providerMetadata,
                        }),
                    );
                    break;
                case 'tool-result':
                    // Preliminary results (from streaming tools) are superseded by final one
                    if (part.preliminary) break;
                    toolResult(
                        part.toolCallId,
                        part.toolName,
                        part.output,
                        part.providerExecuted,
                        part.providerMetadata,
                    );
                    break;
                case 'tool-error':
                    // Failed tool calls (including invalid calls by the model) still need a result
                    // The error is fed back to the model, so history must contain it
                    // Output is replaced with properly formatted one from response messages
                    toolResult(
                        part.toolCallId,
                        part.toolName,
                        {
                            type: 'error-text',
                            value:
                                part.error instanceof Error
                                    ? part.error.message
                                    : String(part.error),
                        },
                        part.providerExecuted,
                        part.providerMetadata,
                    );
                    break;
                case 'source': {
                    // Document citations (page_location, char_location) come through here
                    // These have better metadata than raw events, so we use these
                    const docCitation = extractDocumentCitation(
                        model.config.provider,
                        part,
                    );
                    if (docCitation) {
                        currentBlockCitations.push(docCitation);
                    }
                    break;
                }
                case 'finish-step':
                    // After LLM message has finished streaming, AI SDK produces this to mark a message boundary
                    // We'll need to keep track of this to avoid FUN context issues in multi-turn conversation
                    fragments.push(
                        newFragment({
                            type: 'turn_end',
                        }),
                    );
                    break;
                case 'raw': {
                    // Web search citations are filtered by AI SDK, so we extract from raw
                    // Document citations come through 'source' events, skip them here
                    const rawCitation = extractRawCitation(
                        model.config.provider,
                        part.rawValue,
                    );
                    if (
                        rawCitation &&
                        rawCitation.type === 'web_search_result_location'
                    ) {
                        currentBlockCitations.push(rawCitation);
                    }
                    break;
                }
                case 'error':
                    newFragment({
                        type: 'error',
                        kind: 'internal',
                        message:
                            'An internal error occurred while generating this message.',
                    });
                    console.warn('LLM streaming error', part.error);
                    break;
                case 'abort':
                    // TODO do we need to handle this somehow?
                    break;
            }
        }
        newEvent('stream_end'); // And we have all the content. Ostensibly. Unfortunately...

        // Capture token usage if the provider reported it
        try {
            const usage = await result.usage;
            inputTokens = usage.inputTokens;
            cachedInputTokens = usage.inputTokenDetails.cacheReadTokens;
            outputTokens = usage.outputTokens;
        } catch (e) {
            console.warn(
                'Failed to read token usage statistics from provider response',
                e,
            );
        }

        // Backfill tool data that was not available during streaming
        // Text and reasoning metadata was already captured from stream, matched by block id
        // Tool calls/results are matched by their ids here, which is equally reliable
        const output = await result.responseMessages;

        // Index existing fragments by their natural keys
        type Fragment = NonNullable<(typeof fragments)[0]>;
        const toolCalls = new Map<string, Fragment>();
        const toolResults = new Map<string, Fragment>();

        for (const frag of fragments) {
            if (!frag) continue;
            switch (frag.data.type) {
                case 'toolCall':
                    toolCalls.set(frag.data.callId, frag);
                    break;
                case 'toolResult':
                    toolResults.set(frag.data.callId, frag);
                    break;
            }
        }

        /**
         * Insert a fragment immediately after another fragment.
         */
        const insertAfter = (
            data: Row<typeof FragmentTable>['data'],
            after: Row<typeof FragmentTable>,
        ) => {
            const key = crypto.randomUUID();
            upsert(doc, FragmentTable, {
                key,
                node: node.key,
                role,
                offset: after.offset + 1,
                createdAt: Date.now(),
                data,
            });
        };

        // Walk response messages: match existing fragments and backfill data to them
        // If we're missing tool responses, assume they're server-side tools and
        // create new fragments for those
        for (const msg of output) {
            for (const part of msg.content) {
                if (typeof part !== 'object') continue;

                if (part.type === 'tool-call') {
                    const frag = toolCalls.get(part.toolCallId);
                    if (frag) {
                        update(doc, FragmentTable, {
                            key: frag.key,
                            data: {
                                type: 'toolCall',
                                // For invalid tool calls, AI SDK replaces unparseable input with {}
                                input: part.input,
                                providerExecuted: part.providerExecuted,
                                providerOptions: part.providerOptions,
                            },
                        });
                    } else {
                        throw new Error(
                            `tool call ${part.toolCallId} missing from stream`,
                        );
                    }
                } else if (part.type === 'tool-result') {
                    const resultFrag = toolResults.get(part.toolCallId);
                    if (resultFrag) {
                        update(doc, FragmentTable, {
                            key: resultFrag.key,
                            data: {
                                type: 'toolResult',
                                providerOptions: part.providerOptions,
                                toolName: part.toolName,
                                // Output from stream refers to files that the
                                // tool showed to model; this one contains them
                                output:
                                    resultFrag.data.type === 'toolResult' &&
                                    isFileToolOutput(resultFrag.data.output)
                                        ? resultFrag.data.output
                                        : part.output,
                            },
                        });
                    } else {
                        // Result is missing entirely, uh oh
                        const callFrag = toolCalls.get(part.toolCallId);
                        if (callFrag) {
                            insertAfter(
                                {
                                    type: 'toolResult',
                                    callId: part.toolCallId,
                                    toolName: part.toolName,
                                    output: part.output,
                                    providerOptions: part.providerOptions,
                                },
                                callFrag,
                            );
                        } else {
                            throw new Error(
                                `tool result ${part.toolCallId} has no matching tool call`,
                            );
                        }
                    }
                }
            }
        }
    } catch (e) {
        errored = true;
        newFragment({
            type: 'error',
            kind: 'internal',
            message:
                'An internal error occurred while generating this message.',
        });
        console.warn('LLM streaming crash', e);
    }

    guestToolAbort.abort();

    // Mark LLM node as completed and track token statistics
    // Sandbox is saved after this; user shouldn't need to wait for it
    update(doc, NodeTable, {
        key: node.key,
        completed: true,
        inputTokens,
        cachedInputTokens,
        outputTokens,
        // Cleared in case this is regenerated, set again by saveSandbox()
        sandboxId: undefined,
    });

    if (signal?.aborted) {
        // Nobody is going to continue from this
        await sandbox
            ?.destroy()
            .catch((e) => console.warn('Sandbox cleanup failed', e));
        return;
    }

    // Checkpoint sandbox if we ran one, while the rest is done
    let saved: Promise<void> | undefined;
    if (sandbox) {
        const pendingKey = pendingCheckpointKey(userId, spaceId, node.key);
        saved = saveSandbox(sandbox).finally(() =>
            PENDING_CHECKPOINTS.delete(pendingKey),
        );
        PENDING_CHECKPOINTS.set(pendingKey, saved);
    }
    try {
        await finishNode(
            userId,
            spaceId,
            doc,
            node,
            model,
            uploads,
            errored,
            context.length === 1,
            minPrivacy,
        );
    } finally {
        // Document must stay open until checkpoint id is stored
        await saved;
    }
}

/**
 * Generates what is shown with a completed node: reply choices and summary.
 */
async function finishNode(
    userId: string,
    spaceId: string,
    doc: Y.Doc,
    node: Row<typeof NodeTable>,
    model: Model,
    uploads: Map<string, Upload> | undefined,
    errored: boolean,
    firstMessage: boolean,
    minPrivacy: ModelPrivacy | undefined,
) {
    // Load context again, this time including the newly created message
    // TODO do not load context again; can be expensive if there are attachments!
    // FIXME if choice and summary models have different supported file types from main model, things break - badly
    const fullContext = await loadContext(userId, spaceId, doc, node, model, {
        includeTarget: true,
        filterReasoning: true, // Unnecessary context bloat + probably unsupported to use reasoning across models
        filterToolUse: true, // Summary/choices only need the final text, not intermediate tool calls
        uploads,
    });

    // Generate pre-determined choices
    if (!errored) {
        await generateChoices(doc, node, [...fullContext], minPrivacy);
    }

    // Summarize node in background for card views
    const summary = await generateSummary(doc, node, fullContext, minPrivacy);
    if (firstMessage && summary !== undefined) {
        // If this is possibly first LLM-generated message, use its summary as title
        await openDocServer(`${userId}/config`, async (doc) => {
            const row = getKey(doc, SpaceTable, spaceId);
            // Try to avoid overwriting user-written title
            // This might still happen due to race conditions, but that hopefully unlikely enough we don't need to care
            if (row?.title === '') {
                update(doc, SpaceTable, {
                    key: spaceId,
                    title: summary,
                });
            }
        });
    }
}

/**
 * Maximum size of tool input or output that is stored for display, as
 * characters of JSON.
 */
const MAX_DISPLAY_CHARS = 100_000;

/**
 * Prepares a value that a tool called from sandbox took or returned for
 * storing in a fragment. Such values are only displayed, and may be large,
 * e.g. whole web pages that code then filters.
 * @returns The value, or the beginning of it as JSON text, if it is large.
 */
function displayValue(value: unknown): unknown {
    let json: string;
    try {
        json = JSON.stringify(value) ?? '';
    } catch {
        return String(value);
    }
    return json.length > MAX_DISPLAY_CHARS
        ? `${json.slice(0, MAX_DISPLAY_CHARS)}\n[... ${json.length - MAX_DISPLAY_CHARS} characters omitted ...]`
        : value;
}

async function generateSummary(
    doc: Y.Doc,
    node: Row<typeof NodeTable>,
    context: ModelMessage[],
    minPrivacy: ModelPrivacy | undefined,
) {
    const model = MODEL_MAP.get(CONFIG.summarizer.model);
    if (!model) {
        console.warn(
            'Summarizer unavailable, model',
            CONFIG.summarizer.model,
            'not found',
        );
        return;
    }
    if (!meetsPrivacy(model.config.privacy, minPrivacy)) {
        return; // Summaries are optional, so skip them quietly
    }

    context.push({
        role: 'user',
        content:
            'Summarize the above message into a title. Few words, capitalize first only! Reply with only the title, nothing else!',
    });

    const result = await generateText({
        model: model.model,
        system: 'You are a message summarizer for an AI chat application.',
        messages: context,
    });
    update(doc, NodeTable, {
        key: node.key,
        summary: result.text,
    });

    return result.text;
}

const GeneratedChoices = z.object({
    replyOptions: z.array(z.string()),
});

async function generateChoices(
    doc: Y.Doc,
    node: Row<typeof NodeTable>,
    context: ModelMessage[],
    minPrivacy: ModelPrivacy | undefined,
) {
    if (!CONFIG.choices.enabled) {
        return; // Explicitly configured not to generate choices, that is ok
    }

    const model = MODEL_MAP.get(CONFIG.choices.model ?? 'default');
    if (!model) {
        console.warn(
            'Choice generation failed, model',
            CONFIG.choices.model,
            'not found',
        );
        return;
    }
    if (!meetsPrivacy(model.config.privacy, minPrivacy)) {
        return; // Choices are optional, so skip them quietly
    }

    context.push({
        role: 'user',
        content: `Create up to three potential replies for the user about the above assistant message. Remember: short and succinct!`,
    });

    // Generate JSON that matches our schema
    const result = await generateText({
        model: model.model,
        system: `When prompted, write up to three potential replies to be presented to the user of AI chat application.
They should be short and on point; do not try to emulate the user's mannerisms.
If you cannot think of good replies (e.g. when starting conversation), it is ok to write none.`,
        messages: context,
        output: Output.object({
            schema: GeneratedChoices,
        }),
    });

    // Truncate down to 3 choices in case LLM decided to ignore the instructions
    const choices = result.output.replyOptions.slice(0, 3);

    // Save and make choices visible to user!
    choices.forEach((choice, i) => {
        upsert(doc, ChoiceTable, {
            key: crypto.randomUUID(),
            node: node.key,
            ordinal: i,
            value: choice,
        });
    });
}
