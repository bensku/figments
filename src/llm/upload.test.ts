import { expect, test } from 'bun:test';
import type { Sandbox } from '@/sandbox/api';
import { saveAttachment } from './attachment';
import { installUploads, uploadPaths } from './upload';

test('chooses unique, safe paths for uploads', () => {
    expect(
        uploadPaths([
            'report.pdf',
            'report.pdf',
            'my notes (final).txt',
            '../../etc/passwd',
            '.bashrc',
            'README',
            'README',
            'report.pdf',
            '',
        ]),
    ).toEqual([
        '/uploads/report.pdf',
        '/uploads/report-2.pdf',
        '/uploads/my_notes_(final).txt',
        '/uploads/_.._etc_passwd',
        '/uploads/bashrc',
        '/uploads/README',
        '/uploads/README-2',
        '/uploads/report-3.pdf',
        '/uploads/file',
    ]);
});

test('keeps upload names within file system limits', () => {
    const [path] = uploadPaths([`${'ä😀'.repeat(200)}.pdf`]);
    const name = path?.slice('/uploads/'.length) ?? '';
    expect(Buffer.byteLength(name)).toBeLessThanOrEqual(200);
    expect(name.endsWith('😀.pdf')).toBe(true);
    expect(name.isWellFormed()).toBe(true);
});

test('avoids names that are already used', () => {
    const used = new Set(['report.pdf', 'report-2.pdf']);
    expect(uploadPaths(['report.pdf', 'notes.txt'], used)).toEqual([
        '/uploads/report-3.pdf',
        '/uploads/notes.txt',
    ]);
    expect(used.has('report-3.pdf')).toBe(true);
});

/**
 * Sandbox that has only what installUploads() needs.
 */
function fakeSandbox(files: Record<string, string>): Sandbox {
    return {
        async runShell(code: string) {
            const output = code.includes('ls -1A')
                ? Object.keys(files)
                      .filter((path) => path.startsWith('/uploads/'))
                      .map((path) => `${path.slice('/uploads/'.length)}\n`)
                      .join('')
                : (files['/var/lib/figments/uploads.json'] ?? '');
            return new TextEncoder().encode(output);
        },
        async writeFile(path: string, content: Uint8Array) {
            files[path] = new TextDecoder().decode(content);
        },
    } as Partial<Sandbox> as Sandbox;
}

test('installs uploads without replacing files in sandbox', async () => {
    // Tests have blob storage of their own; see src/test/preload.ts
    const projectId = crypto.randomUUID();
    const spaceId = crypto.randomUUID();
    const save = (content: string) =>
        saveAttachment(
            projectId,
            spaceId,
            'text/csv',
            new TextEncoder().encode(content),
        );
    const a = await save('content of a');
    const b = await save('content of b');
    const file = (attachmentId: string, filename: string) => ({
        attachmentId,
        filename,
        mediaType: 'text/csv',
    });
    // Model created data.csv before user attached a file with that name
    const files: Record<string, string> = { '/uploads/data.csv': 'model' };
    const sandbox = fakeSandbox(files);
    const first = await installUploads(sandbox, projectId, spaceId, [
        file(a, 'data.csv'),
    ]);
    expect(first.get(a)?.path).toBe('/uploads/data-2.csv');
    expect(files['/uploads/data.csv']).toBe('model');
    expect(files['/uploads/data-2.csv']).toBe('content of a');

    // Paths don't change when conversation continues, and files that
    // sandbox already has are left as they are
    files['/uploads/data-2.csv'] = 'edited';
    const second = await installUploads(sandbox, projectId, spaceId, [
        file(a, 'data.csv'),
        file(b, 'data.csv'),
    ]);
    expect(second.get(a)?.path).toBe('/uploads/data-2.csv');
    expect(second.get(b)?.path).toBe('/uploads/data-3.csv');
    expect(files['/uploads/data-2.csv']).toBe('edited');
    expect(files['/uploads/data-3.csv']).toBe('content of b');
});
