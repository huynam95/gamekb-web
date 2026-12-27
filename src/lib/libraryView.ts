/**
 * What the library (home page) was showing: filters, sort, shuffle, page and scroll.
 * Kept in this browser tab, so opening an idea and going back returns to the same place.
 */
const STORAGE_KEY = "ninjaplay.libraryView.v1";

export type LibraryView = {
  q: string;
  gameId: number | "";
  groupId: number | "";
  type: string;
  usageFilter: string;
  studioFilter: string;
  gta6Only: boolean;
  missionFilter: number | "none" | "";
  releaseYear: number | "" | "unknown";
  sortOrder: string;
  randomSeed: number;
  pinnedOnly: boolean;
  page: number;
  scrollY: number;
};

const text = (value: unknown) => (typeof value === "string" ? value : "");
const idOr = <T extends string>(value: unknown, words: readonly T[]): number | T | "" =>
  typeof value === "number" && Number.isFinite(value) ? value : words.find((word) => word === value) ?? "";
const positive = (value: unknown, fallback: number) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback);

/** Read a saved view; anything missing or malformed falls back to its default. */
export function parseLibraryView(raw: string | null): LibraryView | null {
  if (!raw) return null;
  try {
    const saved = JSON.parse(raw) as Record<string, unknown> | null;
    if (!saved || typeof saved !== "object") return null;
    const sortOrder = text(saved.sortOrder);
    return {
      q: text(saved.q),
      gameId: idOr(saved.gameId, []),
      groupId: idOr(saved.groupId, []),
      type: text(saved.type),
      usageFilter: text(saved.usageFilter),
      studioFilter: text(saved.studioFilter),
      gta6Only: saved.gta6Only === true,
      missionFilter: idOr(saved.missionFilter, ["none"] as const),
      releaseYear: idOr(saved.releaseYear, ["unknown"] as const),
      sortOrder: ["newest", "oldest", "random"].includes(sortOrder) ? sortOrder : "newest",
      randomSeed: positive(saved.randomSeed, 1),
      pinnedOnly: saved.pinnedOnly === true,
      page: Math.floor(positive(saved.page, 1)) || 1,
      scrollY: positive(saved.scrollY, 0),
    };
  } catch {
    return null;
  }
}

export function readLibraryView(): LibraryView | null {
  try { return parseLibraryView(window.sessionStorage.getItem(STORAGE_KEY)); } catch { return null; }
}

export function writeLibraryView(view: LibraryView) {
  try { window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(view)); } catch { /* private mode: the view is just not kept */ }
}

/**
 * Shuffle ids by a hash of each id and the seed. Every id keeps its own place,
 * so adding or deleting an idea never moves the others.
 */
export function shuffleIds(ids: number[], seed: number): number[] {
  const rank = (id: number) => {
    let value = (seed ^ Math.imul(id, 0x9e3779b1)) >>> 0;
    value = Math.imul(value ^ (value >>> 16), 0x85ebca6b);
    value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35);
    return (value ^ (value >>> 16)) >>> 0;
  };
  return ids.map((id) => ({ id, rank: rank(id) })).sort((a, b) => a.rank - b.rank || a.id - b.id).map((item) => item.id);
}
