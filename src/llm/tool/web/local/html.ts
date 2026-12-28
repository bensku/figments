import type { Element, ElementContent, Root, RootContent } from 'hast';
import { fromParse5 } from 'hast-util-from-parse5';
import { toMdast } from 'hast-util-to-mdast';
import type { Nodes } from 'mdast';
import { gfmToMarkdown } from 'mdast-util-gfm';
import { type Handle, toMarkdown } from 'mdast-util-to-markdown';
import { defaultTreeAdapter, parse } from 'parse5';
import type { FetchedPage } from '../api';

// Converts web pages to Markdown, leaving out what is not their content, e.g.
// navigation. Pages are untrusted, and could be made to take very long to
// convert, so this should only be used in a separate process; see convert.ts.

/**
 * Maximum number of elements on a page. HTML parser may create far more of
 * them than the page has tags, if formatting tags are not closed.
 */
const MAX_ELEMENTS = 300_000;

/**
 * If the main content would have less text than this, it probably is not
 * all of the content.
 */
const MIN_CONTENT_CHARS = 200;

/**
 * Elements that have nothing to read, or only make sense in a browser.
 */
const UNREADABLE = new Set(
    'script style noscript template iframe frame object embed svg canvas video audio map input button select textarea datalist dialog progress meter link meta title'.split(
        ' ',
    ),
);

const BOILERPLATE_ROLES = new Set(
    'navigation search dialog alertdialog menu menubar toolbar tablist'.split(
        ' ',
    ),
);

// These are boilerplate only if they are for the entire site
const SITE_ROLES = new Set(['banner', 'contentinfo']);
const SECTIONS = new Set(['main', 'article', 'section', 'blockquote']);

/**
 * Class names and ids of what is never content. Sites use the print ones to
 * tell what is not needed on paper, i.e. what is only useful for using the site.
 */
const BOILERPLATE_NAME =
    /^(no-?print|d-print-none|print:hidden|mw-editsection|onetrust-.*|cybotcookiebot.*|cookie-?(banner|bar|consent|notice|popup).*|skip-?(link|nav|to-content).*)$/i;

/**
 * Class names and ids of what might not be content. Sites use these for many
 * things, so this is only trusted if it is also mostly links.
 */
const MAYBE_BOILERPLATE_NAME =
    /(^|[-_])(nav|navbar|navigation|menu|breadcrumbs?|sidebar|footer|toc|pagination|pager|share|sharing|social|related|recommended|promo|newsletter|tags|catlinks)($|[-_])/i;

/**
 * Elements that mean something even if they are empty.
 */
const MAY_BE_EMPTY = new Set(['br', 'hr', 'img', 'td', 'th', 'tr', 'wbr']);

/**
 * Characters that can't be seen, but would prevent finding words.
 */
const INVISIBLE = /[\u00ad\u200b\u2060\ufeff]/g;

/**
 * Exponents, but not e.g. ordinals (1st) or references to footnotes.
 */
const EXPONENT = /^([-+−–]?\d[\d.,]*|[-+−–]?[b-df-np-z])$/i;

/**
 * Converts a web page to Markdown.
 * @param html HTML of the page.
 * @param url URL of the page, for resolving links.
 * @returns Title and content of the page. Content is empty if there is
 * nothing to read.
 * @throws Error If the page is too complex.
 */
export function htmlToMarkdown(html: string, url: string): FetchedPage {
    const root = parseHtml(html);
    const title = collapse(textOf(find(root, isTag('title')))) || undefined;
    const baseHref = find(root, isTag('base'))?.properties.href;
    const base =
        (typeof baseHref === 'string' && URL.parse(baseHref, url)?.href) || url;

    const content = selectContent(root, new Cleaner(base));
    const mdast = toMdast(
        { type: 'root', children: content },
        { document: true },
    ) as Nodes;
    let markdown = toMarkdown(mdast, {
        bullet: '-',
        rule: '-',
        handlers: { text: writeText, link: writeLink, image: writeImage },
        // Aligning columns would add lots of whitespace
        extensions: [gfmToMarkdown({ tablePipeAlign: false })],
    }).trim();
    // Title is often in a header that is not a part of the content
    if (markdown && title && !/^# /m.test(markdown)) {
        const heading = toMarkdown({
            type: 'heading',
            depth: 1,
            children: [{ type: 'text', value: title }],
        });
        markdown = `${heading}\n${markdown}`;
    }
    return { title, content: markdown };
}

function parseHtml(html: string): Root {
    let elements = 0;
    const tree = parse(html, {
        treeAdapter: {
            ...defaultTreeAdapter,
            createElement(...args) {
                elements++;
                if (elements > MAX_ELEMENTS) {
                    throw new Error('page has too many elements');
                }
                return defaultTreeAdapter.createElement(...args);
            },
        },
    });
    return fromParse5(tree) as Root;
}

/**
 * Finds the part of a page that has its content, and cleans it.
 */
function selectContent(root: Root, cleaner: Cleaner): ElementContent[] {
    const body = find(root, isTag('body'));
    if (!body) {
        return []; // Framesets
    }
    const length = (nodes: ElementContent[]) =>
        sum(nodes, (node) => cleaner.measure(node).text);

    const main = findAll(
        body,
        (el) => el.tagName === 'main' || el.properties.role === 'main',
    )
        .map((el) => cleaner.clean([el], false))
        .sort((a, b) => length(b) - length(a))[0];
    if (main && length(main) >= MIN_CONTENT_CHARS) {
        return main;
    }

    const all = cleaner.clean(body.children as ElementContent[], false);
    const articles = findAll(body, isTag('article'));
    if (articles.length === 1) {
        const article = cleaner.clean(articles, false);
        // Otherwise, it could be e.g. a highlight on a front page
        if (length(article) >= Math.max(MIN_CONTENT_CHARS, length(all) / 2)) {
            return article;
        }
    }
    if (length(all) < MIN_CONTENT_CHARS) {
        // Maybe the page really is just navigation, or we were wrong about it
        const everything = new Cleaner(cleaner.base, true).clean(
            body.children as ElementContent[],
            false,
        );
        if (length(everything) > 2 * length(all)) {
            return everything;
        }
    }
    return all;
}

/**
 * Amount of text in an element, without extra whitespace.
 */
interface TextSize {
    text: number;
    /** Text that is inside links. */
    linked: number;
}

/**
 * Removes and simplifies elements, so that the rest converts well to Markdown.
 */
class Cleaner {
    private readonly sizes = new WeakMap<RootContent, TextSize>();

    /**
     * @param base URL that links are relative to.
     * @param keepBoilerplate Only remove what can't be read at all.
     */
    constructor(
        readonly base: string,
        private readonly keepBoilerplate = false,
    ) {}

    /**
     * @param nodes Nodes to clean. They are not modified.
     * @param inSection Whether the nodes are in a section of the page, and
     * thus e.g. a header is that of the section instead of the site.
     */
    clean(nodes: RootContent[], inSection: boolean): ElementContent[] {
        return nodes.flatMap((node): ElementContent[] => {
            if (node.type === 'text') {
                return [text(node.value.replace(INVISIBLE, ''))];
            }
            return node.type === 'element'
                ? this.cleanElement(node, inSection)
                : [];
        });
    }

    measure(node: RootContent): TextSize {
        const known = this.sizes.get(node);
        if (known) {
            return known;
        }
        let size: TextSize = { text: 0, linked: 0 };
        if (node.type === 'text') {
            size.text = collapse(node.value).length;
        } else if (node.type === 'element' && !UNREADABLE.has(node.tagName)) {
            const sizes = node.children.map((child) => this.measure(child));
            const text = sum(sizes, (s) => s.text);
            const linked = sum(sizes, (s) => s.linked);
            size = { text, linked: node.tagName === 'a' ? text : linked };
        }
        this.sizes.set(node, size);
        return size;
    }

    private cleanElement(el: Element, inSection: boolean): ElementContent[] {
        const { tagName, properties } = el;
        if (tagName === 'math') {
            const formula = formulaOf(el);
            return formula ? [element('code', [text(formula)])] : [];
        }
        if (UNREADABLE.has(tagName)) {
            return [];
        }
        if (isHidden(el)) {
            // Formulas often have hidden MathML for e.g. screen readers
            const formulas = findAll(el, isTag('math'));
            return this.clean(formulas, inSection);
        }
        if (!this.keepBoilerplate && this.isBoilerplate(el, inSection)) {
            return [];
        }

        const children = this.clean(
            el.children,
            inSection || SECTIONS.has(tagName),
        );
        if (tagName === 'img') {
            return this.cleanImage(el);
        }
        if (children.every(isBlank) && !MAY_BE_EMPTY.has(tagName)) {
            // Whitespace could be between words
            return children.some((child) => textOf(child)) ? [text(' ')] : [];
        }
        if (
            tagName === 'sup' &&
            EXPONENT.test(collapse(children.map(textOf).join('')))
        ) {
            return [text('^'), ...children]; // 10^6 is not 106
        }
        if (tagName === 'a') {
            return this.cleanLink(el, children);
        }
        if (tagName === 'table' && isLayoutTable(el)) {
            return [element('div', children.flatMap(unwrapTablePart))];
        }
        return [{ ...el, properties, children }];
    }

    private isBoilerplate(el: Element, inSection: boolean): boolean {
        const { tagName, properties } = el;
        const role = String(properties.role ?? '');
        if (tagName === 'nav' || BOILERPLATE_ROLES.has(role)) {
            return true;
        }
        if (
            !inSection &&
            (tagName === 'header' ||
                tagName === 'footer' ||
                SITE_ROLES.has(role))
        ) {
            // Some sites have title of the page in header
            return !find(el, isTag('h1'));
        }

        const names = [properties.id, properties.className]
            .flat()
            .filter((name) => typeof name === 'string');
        if (names.some((name) => BOILERPLATE_NAME.test(name))) {
            return true;
        }
        if (
            tagName === 'aside' ||
            tagName === 'footer' ||
            names.some((name) => MAYBE_BOILERPLATE_NAME.test(name))
        ) {
            const { text, linked } = this.measure(el);
            return linked > text / 2;
        }
        return false;
    }

    private cleanLink(
        el: Element,
        children: ElementContent[],
    ): ElementContent[] {
        const href = String(el.properties.href ?? '');
        const label = collapse(children.map(textOf).join(''));
        // Links to headings from the headings themselves, and skip links
        if (
            /^[#¶§🔗]$/u.test(label) ||
            (href.startsWith('#') && /^(skip|jump) to /i.test(label))
        ) {
            return [];
        }
        const target = this.resolve(href);
        // Links inside the page wouldn't work anymore
        if (!target || href.startsWith('#')) {
            return children;
        }
        return [{ ...el, properties: { href: target }, children }];
    }

    private cleanImage({ properties }: Element): ElementContent[] {
        const alt = collapse(String(properties.alt ?? ''));
        const src = this.resolve(String(properties.src ?? ''));
        // Without description, there is no reason to look at it
        return alt && src ? [element('img', [], { src, alt })] : [];
    }

    private resolve(href: string): string | undefined {
        const url = href ? URL.parse(href, this.base) : null;
        return url && /^https?:$/.test(url.protocol) ? url.href : undefined;
    }
}

const TABLE_PARTS = new Set('thead tbody tfoot tr td th caption'.split(' '));

/**
 * Replaces rows and cells of a table, but not of those inside it.
 */
function unwrapTablePart(node: ElementContent): ElementContent[] {
    if (node.type !== 'element' || !TABLE_PARTS.has(node.tagName)) {
        return [node];
    }
    const children = node.children.flatMap(unwrapTablePart);
    if (children.every(isBlank)) {
        return [];
    }
    // Cells of a row are next to each other
    return node.tagName === 'td' || node.tagName === 'th'
        ? [...children, text(' ')]
        : [element('div', children)];
}

/**
 * Checks if a table is used for placing things on the page, not for data.
 */
function isLayoutTable(table: Element): boolean {
    const role = table.properties.role;
    return (
        role === 'presentation' ||
        role === 'none' ||
        findAll(table, isTag('tr')).length < 2 ||
        table.children.some((child) => find(child, isTag('table')))
    );
}

function isHidden({ properties }: Element): boolean {
    const { hidden, ariaHidden, style } = properties;
    return (
        (hidden !== undefined &&
            hidden !== null &&
            hidden !== false &&
            hidden !== 'until-found') ||
        ariaHidden === 'true' ||
        /(^|;)\s*(display\s*:\s*none|visibility\s*:\s*hidden)/i.test(
            String(style ?? ''),
        )
    );
}

function formulaOf(math: Element): string {
    const tex = find(
        math,
        (el) =>
            el.tagName === 'annotation' &&
            el.properties.encoding === 'application/x-tex',
    );
    return tex ? collapse(textOf(tex)) : collapse(mathText(math));
}

/**
 * Converts MathML to text. Text content alone would be wrong, because it
 * doesn't have e.g. fractions or exponents.
 */
function mathText(node: RootContent): string {
    if (node.type !== 'element') {
        return collapse(textOf(node)).replace(INVISIBLE_OPERATORS, '');
    }
    if (node.tagName.startsWith('annotation')) {
        return '';
    }
    const parts = node.children
        .filter((child) => child.type === 'element' || !isBlank(child))
        .map(mathText);
    const group = (i: number) => {
        const part = parts[i] ?? '';
        return /^(\d[\d.]*|.)$/u.test(part) ? part : `(${part})`;
    };
    switch (node.tagName) {
        case 'mfrac':
            return `${group(0)}/${group(1)}`;
        case 'msup':
        case 'mover':
            return `${group(0)}^${group(1)}`;
        case 'msub':
        case 'munder':
            return `${group(0)}_${group(1)}`;
        case 'msubsup':
        case 'munderover':
            return `${group(0)}_${group(1)}^${group(2)}`;
        case 'msqrt':
            return `√(${parts.join('')})`;
        case 'mroot':
            return `root(${parts[0]}, ${parts[1]})`;
        case 'mtr':
            return `${parts.join(', ')}; `;
        default:
            return parts.join('');
    }
}

// E.g. invisible multiplication sign
const INVISIBLE_OPERATORS = /[\u2061-\u2064]/g;

// Default handlers escape everything that could be mistaken for formatting or
// HTML. That includes & and URLs, which should be easy to copy instead.

const writeText: Handle = (node, _, state, info) =>
    state
        .safe(node.value, info)
        .replace(/\\([\\&:@])/g, (match, char) =>
            char === '\\' ? match : char,
        );

const writeLink: Handle = (node, _, state, info) => {
    const exit = state.enter('link');
    const exitLabel = state.enter('label');
    const label = state.containerPhrasing(node, {
        ...info,
        before: '[',
        after: ']',
    });
    exitLabel();
    exit();
    return `[${label}](${writeUrl(node.url)})`;
};

const writeImage: Handle = (node, _, state, info) => {
    const exit = state.enter('label');
    const alt = state.safe(node.alt, { ...info, before: '[', after: ']' });
    exit();
    return `![${alt}](${writeUrl(node.url)})`;
};

function writeUrl(url: string): string {
    const safe = url.replaceAll('|', '%7C'); // Separates cells of tables
    // Parentheses are fine in Markdown, too, if they are in pairs
    return /^[^()]*(\([^()]*\)[^()]*)*$/.test(safe)
        ? safe
        : safe.replaceAll('(', '%28').replaceAll(')', '%29');
}

function isTag(name: string): (el: Element) => boolean {
    return (el) => el.tagName === name;
}

/**
 * Finds outermost elements that match a condition, in document order.
 */
function findAll(
    node: Root | RootContent,
    matches: (el: Element) => boolean,
): Element[] {
    if (node.type === 'element' && matches(node)) {
        return [node];
    }
    return 'children' in node
        ? node.children.flatMap((child) => findAll(child, matches))
        : [];
}

function find(
    node: Root | RootContent,
    matches: (el: Element) => boolean,
): Element | undefined {
    if (node.type === 'element' && matches(node)) {
        return node;
    }
    if ('children' in node) {
        for (const child of node.children) {
            const found = find(child, matches);
            if (found) {
                return found;
            }
        }
    }
    return undefined;
}

function textOf(node: RootContent | undefined): string {
    if (node?.type === 'text') {
        return node.value;
    }
    return node?.type === 'element' ? node.children.map(textOf).join('') : '';
}

function isBlank(node: ElementContent): boolean {
    return node.type === 'text' && !node.value.trim();
}

function element(
    tagName: string,
    children: ElementContent[],
    properties: Element['properties'] = {},
): Element {
    return { type: 'element', tagName, properties, children };
}

function text(value: string): ElementContent {
    return { type: 'text', value };
}

function collapse(value: string): string {
    return value.replace(/\s+/g, ' ').trim();
}

function sum<T>(items: T[], value: (item: T) => number): number {
    return items.reduce((total, item) => total + value(item), 0);
}
