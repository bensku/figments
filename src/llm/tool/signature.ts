import z from 'zod';
import type { ToolDef } from './define';

type JsonSchema = z.core.JSONSchema.JSONSchema;

/**
 * Describes a tool as a TypeScript declaration of how code in sandbox calls
 * it, e.g. `tools.echo(input: string): Promise<string>`, with its
 * description as a doc comment.
 * @param tool Tool definition.
 * @returns TypeScript declaration.
 */
export function toolSignature(tool: ToolDef): string {
    // Model writes input, which may omit fields that have defaults
    const input = schemaToTs(toJsonSchema(tool.input, 'input'), '');
    const output = schemaToTs(toJsonSchema(tool.output, 'output'), '');
    return `${docComment(tool.description, '')}tools.${tool.name}(input: ${input}): Promise<${output}>`;
}

function toJsonSchema(schema: z.ZodType, io: 'input' | 'output'): JsonSchema {
    // Unrepresentable types (e.g. undefined) become unknown
    return z.toJSONSchema(schema, { io, unrepresentable: 'any' });
}

/**
 * Converts JSON schema to a TypeScript type. Covers what Zod schemas of tools
 * typically produce; anything else becomes unknown.
 * @param schema JSON schema.
 * @param indent Indentation of the line the type starts on.
 */
function schemaToTs(schema: JsonSchema | boolean, indent: string): string {
    if (typeof schema === 'boolean') {
        return schema ? 'unknown' : 'never';
    }
    // Set with .meta() for types that JSON schema can't represent
    if (typeof schema.tsType === 'string') {
        return schema.tsType;
    }
    if (schema.const !== undefined) {
        return JSON.stringify(schema.const);
    }
    if (schema.enum) {
        return schema.enum.map((value) => JSON.stringify(value)).join(' | ');
    }
    const union = schema.anyOf ?? schema.oneOf;
    if (union) {
        return union.map((s) => schemaToTs(s, indent)).join(' | ');
    }
    if (schema.allOf) {
        return schema.allOf.map((s) => schemaToTs(s, indent)).join(' & ');
    }
    if (Array.isArray(schema.type)) {
        return schema.type
            .map((type) => schemaToTs({ ...schema, type }, indent))
            .join(' | ');
    }
    switch (schema.type) {
        case 'string':
            return 'string';
        case 'number':
        case 'integer':
            return 'number';
        case 'boolean':
            return 'boolean';
        case 'null':
            return 'null';
        case 'array':
            return arrayToTs(schema, indent);
        case 'object':
            return objectToTs(schema, indent);
        default:
            // Includes $ref, which recursive schemas use
            return 'unknown';
    }
}

function arrayToTs(schema: JsonSchema, indent: string): string {
    if (schema.prefixItems) {
        const items = schema.prefixItems.map((s) => schemaToTs(s, indent));
        return `[${items.join(', ')}]`;
    }
    if (!schema.items || Array.isArray(schema.items)) {
        return 'unknown[]';
    }
    const item = schemaToTs(schema.items, indent);
    // Array<T> doesn't need parentheses around unions and intersections
    return /^[\w"]+$/.test(item) ? `${item}[]` : `Array<${item}>`;
}

function objectToTs(schema: JsonSchema, indent: string): string {
    const inner = `${indent}    `;
    const required = new Set(schema.required ?? []);
    const lines = Object.entries(schema.properties ?? {}).map(([key, prop]) => {
        const comment =
            typeof prop === 'object' && prop.description
                ? docComment(prop.description, inner)
                : '';
        const name = /^[A-Za-z_$][\w$]*$/.test(key) ? key : JSON.stringify(key);
        const optional = required.has(key) ? '' : '?';
        return `${comment}${inner}${name}${optional}: ${schemaToTs(prop, inner)};`;
    });
    const additional = schema.additionalProperties;
    if (additional !== undefined && additional !== false) {
        lines.push(`${inner}[key: string]: ${schemaToTs(additional, inner)};`);
    }
    return lines.length > 0 ? `{\n${lines.join('\n')}\n${indent}}` : '{}';
}

function docComment(text: string, indent: string): string {
    const lines = text.trim().split('\n');
    if (lines.length === 1) {
        return `${indent}/** ${lines[0]} */\n`;
    }
    const body = lines.map((line) => `${indent} * ${line}`.trimEnd());
    return `${indent}/**\n${body.join('\n')}\n${indent} */\n`;
}
