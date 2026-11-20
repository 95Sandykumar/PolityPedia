---
id: 91-topic-counts-not-truncated
status: todo
type: afk
depends_on: [76a-topic-list-reader]
---
# Topic question counts must not stop at 1000 rows (from the 11-19 review)

## Context
`web/src/lib/taxonomy/topic-list.ts` `readTopicList` sends `limit=20001` and counts rows in JS. Supabase PostgREST `max_rows` defaults to 1000, so the response may stop there. The `body.length > cap` guard never fires, and counts come out low with no error. Check this project's `max_rows` setting first and say what it is.

## Definition of done
1. Counts come from SQL (a view or RPC that groups and counts), or the reader pages with `Range` headers until done.
2. Test: a fake source that returns 1000 rows per page and holds 2500 questions still gives the right counts.

## Scope guard
Never edit an existing migration (next free number: 0075 or later). Never apply live.
