# Search result eval

Can excerpts and snippets of web search results be trusted without fetching the
pages? This compares what search providers return to what is on the pages.

It does not test whether models understand the results correctly, or notice
when important context is missing from them.

## Running
This uses APIs of Staan and Parallel, which **costs money**, and needs both of
their API keys. Check the number of requests with `--dry-run` first.

```sh
bun evals/snippets/run.ts --dry-run
bun evals/snippets/run.ts
bun evals/snippets/report.ts
bun evals/snippets/report.ts --problems # Also prints passages that are not verbatim
bun evals/snippets/report.ts --reference local # Compares only to pages fetched directly
```

Limit requests with `--queries` and `--pages` (per search). Everything is saved
to `results/`, replacing the previous run; reports don't make any requests.

Several queries are run at once. For latencies like those of a single reply,
use `--concurrency 1`.

## Reading the report
Excerpts and snippets are split to passages that a model could quote, i.e. sentences and
lines. Pages that could not be fetched are ignored.

- **Verbatim**: the `cite` tool would find the passage from the page.
- **Formatting**: same letters and digits, but `cite` would not find it.
- **Similar**: most of it is on the page, but not as one passage.
- **Absent**: not on the page. It may also have changed, or been converted
  differently.

By default, pages are fetched both directly and with Parallel, and the better
match counts. Search and fetch of Parallel may use the same copy of a page, so
also compare its excerpts to `--reference local`.

Answers are found with regexes from `queries.ts`. They only tell that the answer
is there, not that it is the only one or that a model would choose it.
