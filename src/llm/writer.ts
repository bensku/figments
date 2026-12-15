import { getKey, type Row, upsert } from '@bensku/y-query';
import type * as Y from 'yjs';
import { EventTable, FragmentTable, type NodeTable } from '@/tables/node';

type FragmentRole = Row<typeof FragmentTable>['role'];

export class FragmentWriter {
    offset: number = 0;

    constructor(
        private doc: Y.Doc,
        private node: Row<typeof NodeTable>,
        private role: FragmentRole,
    ) {}

    /**
     * Appends a fragment to this writer's node.
     * @param data Fragment data.
     * @param after Place the new fragment immediately after this fragment.
     * Optional, by default places after the last fragment.
     * @returns The newly appended fragment. You can write text to it.
     */
    fragment(
        data: Row<typeof FragmentTable>['data'],
        after?: Row<typeof FragmentTable>,
    ) {
        const key = crypto.randomUUID();
        upsert(this.doc, FragmentTable, {
            key,
            node: this.node.key,
            role: this.role,
            offset: after ? after.offset + 1 : this.offset,
            createdAt: Date.now(),
            data,
        });

        // We'll need to add fragments between the current ones after the fact
        // because AI SDK's streaming support has tendency to filter "unimportant" details
        // such as entire server-side tool calls out...
        // And it turns out, LLM APIs are VERY picky about where those should be put to :/
        if (!after) {
            this.offset += 100;
        }

        // biome-ignore lint/style/noNonNullAssertion: we just created this
        return getKey(this.doc, FragmentTable, key)!;
    }

    /**
     * Appends an event to this writer's node. Events are mainly used to
     * calculate how long whichever generation step took; this is shown
     * to user.
     * @param type Event type. Add new types to enum if you need to!
     */
    event(type: Row<typeof EventTable>['type']) {
        upsert(this.doc, EventTable, {
            key: crypto.randomUUID(),
            node: this.node.key,
            type,
            time: Date.now(),
        });
    }
}
