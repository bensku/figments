import z from 'zod';

/**
 * Output of a tool call that showed files to the model, in addition to text.
 *
 * This is what tool result fragments store. Content of the files is saved as
 * attachments, because it would bloat the document, and is put back with
 * fileOutputToModel() when the output is sent to a model.
 *
 * This file is shared by server and frontend.
 */
export const FileToolOutput = z.object({
    type: z.literal('files'),
    text: z.string(),
    files: z.array(
        z.object({
            attachmentId: z.string(),
            mediaType: z.string(),
            filename: z.string(),
        }),
    ),
});
export type FileToolOutput = z.infer<typeof FileToolOutput>;
export type ToolFile = FileToolOutput['files'][number];
