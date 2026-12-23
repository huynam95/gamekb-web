/**
 * Reads an idea ID out of what was typed in a search box.
 * "ID 1337", "id:1337" and "#1337" mean that idea only (`only: true`);
 * a bare "1337" may also be text ("1899", "47"), so callers search both.
 */
export function parseIdeaId(term: string): { id: number; only: boolean } | null {
  // Nine digits at most: more would overflow the database's integer type.
  const match = /^(id\s*[:#]?\s*|#\s*)?(\d{1,9})$/i.exec(term.trim());
  if (!match) return null;
  const id = Number(match[2]);
  return id > 0 ? { id, only: Boolean(match[1]) } : null;
}

/** Limit a query to ideas whose title contains the term, or whose ID was typed. */
export function applyTitleOrIdSearch<Q extends { eq: (column: string, value: number) => Q; or: (filters: string) => Q; ilike: (column: string, pattern: string) => Q }>(query: Q, rawTerm: string): Q {
  const byId = parseIdeaId(rawTerm);
  if (byId) return byId.only ? query.eq("id", byId.id) : query.or(`id.eq.${byId.id},title.ilike.%${byId.id}%`);
  const term = rawTerm.trim().replace(/[%_,()]/g, "");
  return term ? query.ilike("title", `%${term}%`) : query;
}
