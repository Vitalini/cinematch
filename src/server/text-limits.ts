/** The longest texts that the server reads. The fields of the pages have the same limits. */

export const MAX_REQUEST = 300;
/** A longer query is cut. */
export const MAX_QUERY = 100;

/** A search text, trimmed and cut to the longest query the index reads. A character is never cut in half. */
export const cleanQuery = (q: string | null | undefined) =>
  (q ?? '')
    .trim()
    .slice(0, MAX_QUERY)
    .replace(/[\uD800-\uDBFF]$/, '')
    .trim();
