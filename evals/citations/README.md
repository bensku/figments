# Citation format eval

Which citation format do models get right most often? The model gets quotes
with ids, like from the `cite` tool, and answers a question with them. Quotes
have made-up figures that are unique, so code can check whether each figure
has the right citation. No LLM judge is needed.

This does not test whether models find good quotes, or whether a quote supports
what the model claims.

## Running
This calls models of your `figments.dev.toml`, which **costs money**. Check the
amount of input tokens with `--dry-run` first.

```sh
bun evals/citations/run.ts --model anthropic:claude-haiku-5-5 --cases 8 --dry-run
bun evals/citations/run.ts --model anthropic:claude-haiku-5-5 --cases 8
bun evals/citations/report.ts
bun evals/citations/report.ts --problems # Also prints answers with problems
```

Limit what to run with `--format` and `--level`; like `--model`, they can be
repeated. `--cases` is per level. Answers are saved to `results/`, and only
missing ones are requested, so it is fine to interrupt a run or to add cases.
If the cases or the skill's instructions change, old answers are ignored.

## Formats

| Name | Example |
|---|---|
| `random-footnote` | `[^k7f2]`, used by Figments |
| `number-footnote` | `[^7]` |
| `random-openai` | `cite` and `k7f2` between special characters that OpenAI recommends |
| `number-openai` | Same, but `7` |

Each answer in a footnote format is scored twice. Rows without `(lenient)` are
strict: only correctly written citations count. `(lenient)` rows also accept
common mistakes such as `[k7f2]`; for random ids, this is done with the parser
of Figments, so `random-footnote (lenient)` is what users would see. Compare the
two rows to see how many answers would have failed without lenient parsing.

## Levels
- `normal`: 12 quotes, most of them needed.
- `hard`: 60 similar quotes, 18 of them needed.
- `extreme`: 144 quotes, 60 of them needed. Not realistic, but finds
  differences when the other levels are too easy.

Half of cases are follow-ups, where the model should also use ids from an
earlier reply.

## Reading the report
- **Correct %**: average share of figures in an answer that have the right
  citation. Models often fail for an entire answer, so the number of answers
  matters more than the number of facts.
- **Perfect**: answers where every figure has the right citation.
- **Wrong**: figures with a citation of something else. These are the worst
  errors, because the reader sees a real link with a real quote.
- **Invalid**, **malformed**: ids that don't exist and failed attempts to write
  a citation. The reader sees these as text.
- **Missing**: figures without a citation. This includes sentences that have
  two figures but a citation for only one.
- **Stray**: citations on a line without any figure from their quote. These are
  mostly fine, e.g. in commentary after a table.
