import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { toolCallRenderers } from '.';
import { ExtractResultPanel } from './document';

const text = (html: string) => html.replace(/<[^>]*>/g, '');

function renderCall(input: unknown, result?: unknown): string {
    const Renderer = toolCallRenderers.extract;
    if (!Renderer) {
        throw new Error('no renderer');
    }
    return text(
        renderToStaticMarkup(<Renderer input={input} result={result} />),
    );
}

test('extract calls show the file and size of its content', () => {
    const path = '/uploads/report.pdf';
    expect(renderCall({ path })).toBe('Read documentreport.pdf');
    expect(renderCall({ path, pages: [3] }, { type: 'json', value: 'Text' }))
        // Pages that were asked for, and what was got
        .toBe('Read documentreport.pdf· 1 page· 4 chars');
    expect(renderCall({ path }, { type: 'error-text', value: 'no' })).toBe(
        'Read documentreport.pdf· failed',
    );
});

test('extracted content is shown as text', () => {
    const html = renderToStaticMarkup(
        <ExtractResultPanel path="/a.pdf" result={'<b>Text</b>'} />,
    );
    expect(html).toContain('&lt;b&gt;Text&lt;/b&gt;');
});
