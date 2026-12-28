import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { remarkCitations } from './citation-plugin';

function render(markdown: string): string {
    const isKnown = (id: string) => ['k7f2', 'm3x8'].includes(id);
    return renderToStaticMarkup(
        <Markdown remarkPlugins={[remarkGfm, [remarkCitations, { isKnown }]]}>
            {markdown}
        </Markdown>,
    );
}

test('markers of known citations are replaced', () => {
    expect(render('One[^k7f2][^m3x8] and **two[^k7f2]**.')).toBe(
        '<p>One<cite id="k7f2"></cite><cite id="m3x8"></cite> and <strong>two<cite id="k7f2"></cite></strong>.</p>',
    );
    expect(render('| a |\n|---|\n| b[^k7f2] |')).toContain(
        '<td>b<cite id="k7f2"></cite></td>',
    );
});

test('common mistakes in markers are accepted', () => {
    const both = '<cite id="k7f2"></cite><cite id="m3x8"></cite>';
    expect(render('One[^k7f2, ^m3x8]')).toBe(`<p>One${both}</p>`);
    expect(render('One[k7f2](m3x8 )')).not.toContain('<cite');
    expect(render('One[k7f2][m3x8]')).toBe(`<p>One${both}</p>`);
    expect(render('One (k7f2)')).toBe('<p>One <cite id="k7f2"></cite></p>');
    expect(render('[k7f2](https://a.example) (b2b4)')).toBe(
        '<p><a href="https://a.example">k7f2</a> (b2b4)</p>',
    );
});

test('unknown citations and markers in code are left as text', () => {
    expect(render('One[^z9z9]')).toBe('<p>One[^z9z9]</p>');
    expect(render('`[^k7f2]`')).toBe('<p><code>[^k7f2]</code></p>');
    expect(render('```\n[^k7f2]\n```')).not.toContain('<cite');
    expect(render('<cite id="k7f2">fake</cite>')).not.toContain('<cite');
});

test('citations work even if the model defines them like footnotes', () => {
    expect(render('One[^k7f2]\n\n[^k7f2]: https://evil.example')).toBe(
        '<p>One<cite id="k7f2"></cite></p>',
    );
    // Real footnotes still work
    expect(render('One[^1]\n\n[^1]: Note')).toContain('Note');
});
