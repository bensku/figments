#!/usr/bin/env bun
/**
 * Bundles a web page into a single, self-contained HTML file.
 * All JavaScript and CSS, including Tailwind, are inlined.
 *
 * Usage: build-artifact <entry> [output.html]
 *
 * Entry can be either:
 * - an .html file, which may reference scripts, stylesheets and
 *   `<link rel="stylesheet" href="tailwindcss">`
 * - a .tsx/.jsx file that default-exports a React component, which is
 *   rendered on a page with Tailwind available
 *
 * Output defaults to <entry name>.bundle.html next to the entry.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import tailwind from 'bun-plugin-tailwind';

const [entryArg, outputArg] = process.argv.slice(2);
if (!entryArg) {
    console.error('Usage: build-artifact <entry.html|entry.tsx> [output.html]');
    process.exit(1);
}

const entry = resolve(entryArg);
const ext = extname(entry);
const name = basename(entry, ext);
const output = resolve(
    outputArg ?? join(dirname(entry), `${name}.bundle.html`),
);

const tempDir = await mkdtemp(join(tmpdir(), 'build-artifact-'));
try {
    let htmlEntry: string;
    if (ext === '.html') {
        htmlEntry = entry;
    } else if (['.tsx', '.jsx', '.ts', '.js'].includes(ext)) {
        // Generate a page that renders the component's default export
        // Tailwind scans the component directory for class names
        const mainFile = join(tempDir, 'main.tsx');
        await writeFile(
            mainFile,
            `import { createRoot } from 'react-dom/client';
import Component from ${JSON.stringify(entry)};
createRoot(document.getElementById('root')!).render(<Component />);
`,
        );
        htmlEntry = join(tempDir, 'index.html');
        await writeFile(
            htmlEntry,
            `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${Bun.escapeHTML(name)}</title>
<link rel="stylesheet" href="tailwindcss" />
</head>
<body>
<div id="root"></div>
<script type="module" src="./main.tsx"></script>
</body>
</html>
`,
        );
    } else {
        throw new Error(`unsupported entry type: ${ext}`);
    }

    const outDir = join(tempDir, 'out');
    const result = await Bun.build({
        entrypoints: [htmlEntry],
        outdir: outDir,
        target: 'browser',
        compile: true,
        minify: true,
        plugins: [tailwind],
        throw: false,
    });
    for (const log of result.logs) {
        console.error(log);
    }
    const page = result.outputs.find((o) => o.path.endsWith('.html'));
    if (!result.success || !page) {
        throw new Error('build failed');
    }
    await Bun.write(output, Bun.file(page.path)); // Also creates parent dirs
    console.log(`${output} (${Bun.file(output).size} bytes)`);
} catch (e) {
    console.error(`build-artifact: ${e instanceof Error ? e.message : e}`);
    process.exitCode = 1;
} finally {
    await rm(tempDir, { recursive: true, force: true });
}
