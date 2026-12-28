// Converts a HTML page from stdin to Markdown, as JSON to stdout. This is a
// separate process, so that a page that is made to break the conversion can't
// take down or slow down the server; see index.ts.
import { decodeText } from './charset';
import { htmlToMarkdown } from './html';

const [url = '', contentType = ''] = process.argv.slice(2);
const html = decodeText(await Bun.stdin.bytes(), contentType, true);
await Bun.write(Bun.stdout, JSON.stringify(htmlToMarkdown(html, url)));
