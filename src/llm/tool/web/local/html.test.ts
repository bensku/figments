import { describe, expect, test } from 'bun:test';
import { findQuote } from '../../../cite/quote';
import { decodeText } from './charset';
import { htmlToMarkdown } from './html';

const LONG = 'This is what the page is about, in some detail. '.repeat(6);

const convert = (html: string) =>
    htmlToMarkdown(html, 'https://site.example/dir/page').content;

describe('htmlToMarkdown', () => {
    test('leaves out what is around the content', () => {
        const markdown = convert(`<title>Title</title>
            <header><a href="/">Site</a><nav><a href="/a">Menu</a></nav></header>
            <div id="onetrust-banner-sdk">Accept cookies</div>
            <div role="search">Find</div>
            <div class="wrapper">
              <div class="left-sidebar"><ul><li><a href="/x">Other page</a></ul></div>
              <h1>Heading<a href="#heading">#</a></h1>
              <p>${LONG}</p>
              <div class="share-buttons"><a href="https://x.com">Share</a></div>
              <button>Click</button><script>code()</script><style>p {}</style>
              <p hidden>Hidden</p><p style="color: red; display: none">Invisible</p>
            </div>
            <footer>Copyright</footer>`);
        expect(markdown).toBe(`# Heading\n\n${LONG.trim()}`);
    });

    test('prefers main content', () => {
        expect(
            convert(
                `<title>Title</title><div>Promo</div><main><nav>Contents</nav><p>${LONG}</p></main>`,
            ),
        ).toBe(`# Title\n\n${LONG.trim()}`);
        // This is probably not all of it
        expect(
            convert(`<main>Short</main><div><p>${LONG}</p></div>`),
        ).toContain(LONG.trim());
    });

    test('keeps content that only looks like boilerplate', () => {
        const markdown = convert(`<article>
            <header><h2>Section title</h2>By Someone</header>
            <div class="menu"><p>Soup of the day, 9 euros</p></div>
            <aside>Note: <a href="/n">see</a> this important detail</aside>
            <p>${LONG}</p></article>`);
        expect(markdown).toContain('## Section title');
        expect(markdown).toContain('By Someone');
        expect(markdown).toContain('Soup of the day');
        expect(markdown).toContain('important detail');
    });

    test('keeps navigation if there is nothing else', () => {
        const links = Array.from(
            { length: 30 },
            (_, i) => `<li><a href="/${i}">Chapter ${i}</a>`,
        );
        expect(convert(`<nav><ul>${links.join('')}</ul></nav>`)).toContain(
            '[Chapter 7](https://site.example/7)',
        );
    });

    test('resolves links and drops useless ones', () => {
        expect(
            convert(
                '<p><a href="other?a=1&amp;b=2">rel</a> <a href="#x">same</a> <a href="javascript:alert(1)">js</a> <a href="/i"><img src="i.png" alt="Chart"></a><img src="spacer.gif">',
            ),
        ).toBe(
            '[rel](https://site.example/dir/other?a=1&b=2) same js [![Chart](https://site.example/dir/i.png)](https://site.example/i)',
        );
        expect(
            convert('<base href="https://cdn.example/"><a href="x">y</a>'),
        ).toBe('[y](https://cdn.example/x)');
    });

    test('converts tables, but not those used for layout', () => {
        expect(
            convert(
                '<table><tr><th>Year<th>Rate<tr><td>2025<td>0.3 %<tr><td>2026<td>3.2 %</table>',
            ),
        ).toBe(
            '| Year | Rate |\n| - | - |\n| 2025 | 0.3 % |\n| 2026 | 3.2 % |',
        );
        expect(
            convert(
                '<table><tr><td>Left<td><table><tr><td>A<td>B</table><tr><td><p>One<p>Two</table>',
            ),
        ).not.toContain('|');
    });

    test('keeps code and formulas', () => {
        expect(
            convert(
                '<pre><code class="language-js">if (a) {\n  b();\n}</code></pre>',
            ),
        ).toBe('```js\nif (a) {\n  b();\n}\n```');
        expect(
            convert(
                '<p>So <span style="display:none"><math><mi>x</mi><annotation encoding="application/x-tex">x^2</annotation></math></span> grows',
            ),
        ).toBe('So `x^2` grows');
        // Wikipedia has invisible characters around formulas
        expect(
            convert(
                '<p>If <span>\u2060</span><math><mi>a</mi></math><span>\u2060</span>, then<span> </span>b',
            ),
        ).toBe('If `a`, then b');
    });

    test('does not change numbers and formulas', () => {
        expect(
            convert(
                '<p>10<sup>6</sup> x<sup>n</sup> 1<sup>st</sup> fact<sup><a href="#n1">[1]</a></sup>',
            ),
        ).toBe('10^6 x^n 1st fact\\[1]');
        expect(
            convert(
                `<math><mi>x</mi><mo>=</mo><mfrac><mrow><mo>−</mo><mi>b</mi><mo>±</mo><msqrt><msup><mi>b</mi><mn>2</mn></msup><mo>−</mo><mn>4</mn><mi>a</mi><mi>c</mi></msqrt></mrow><mrow><mn>2</mn><mi>a</mi></mrow></mfrac></math>`,
            ),
        ).toBe('`x=(−b±√(b^2−4ac))/(2a)`');
    });

    test('keeps text easy to copy and find', () => {
        const markdown = convert(
            '<p>AT&amp;T, me@site.example, kaupungin&shy;valtuusto, C:\\&amp;, <a href="/a_(b)?c&amp;d|(">https://x.example</a>',
        );
        expect(markdown).toBe(
            'AT&T, me@site.example, kaupunginvaltuusto, C:\\\\&, [https://x.example](https://site.example/a_%28b%29?c&d%7C%28)',
        );
        expect(findQuote(markdown, 'AT&T, me@site.example')).toBeDefined();
    });

    test('refuses pages that would become huge', () => {
        // Parser reopens all unclosed <b> elements in every <p>
        const html =
            `<p>${Array.from({ length: 2000 }, (_, i) => `<b id=${i}>`).join('')}` +
            '<p>x'.repeat(2000);
        expect(() => convert(html)).toThrow('too many elements');
    });
});

test('decodeText finds out the charset', () => {
    const latin1 = (text: string) => Buffer.from(text, 'latin1');
    expect(decodeText(latin1('ä'), 'text/plain; charset="ISO-8859-1"')).toBe(
        'ä',
    );
    expect(decodeText(latin1('<meta charset=latin1>ä'), '', true)).toEndWith(
        'ä',
    );
    expect(decodeText(Buffer.from('ä€'), 'text/plain')).toBe('ä€');
    expect(decodeText(latin1('ä'), 'charset=unknown')).toBe('ä');
    expect(decodeText(Buffer.from('\ufeffä', 'utf16le'), '')).toBe('ä');
});
