/**
 * Story missions of a game (e.g. GTA VI), so facts can be collected mission by
 * mission. A mission can hold many facts (details.mission_id), and a fact can be
 * used in several videos.
 */

import { supabase } from "@/lib/supabaseClient";
import type { Game } from "@/types/gamekb";

export type Mission = {
  id: number;
  game_id: number;
  /** Chapter heading as written, e.g. "Chapter 1: Just Like Paradise". */
  chapter: string | null;
  /** Order in the story, 1 = first mission. Shown as M1, M2… */
  position: number;
  name: string;
  protagonist: "jason" | "lucia" | "both" | null;
  optional: boolean;
  notes: string | null;
};

export const MISSIONS_SETUP_MESSAGE = "Missions need a database update (migration 20261202_add_game_missions) before they can be used.";

/** True when the error only means the missions table/column does not exist yet. */
export function isMissingMissions(error: { code?: string; message?: string } | null | undefined) {
  if (!error) return false;
  return ["42P01", "42703", "PGRST205", "PGRST204"].includes(error.code ?? "") || /game_missions|mission_id/.test(error.message ?? "");
}

/** Every mission of every game, in story order. `ready` is false before the migration. */
export async function loadMissions(): Promise<{ missions: Mission[]; ready: boolean; error?: string }> {
  const { data, error } = await supabase.from("game_missions").select("*").order("game_id").order("position");
  if (error) return isMissingMissions(error) ? { missions: [], ready: false } : { missions: [], ready: true, error: error.message };
  return { missions: (data ?? []) as Mission[], ready: true };
}

/** "Grand Theft Auto VI: An Extended Look" belongs with "Grand Theft Auto VI". */
const baseTitle = (title: string) => title.split(":")[0].trim().toLowerCase();

/**
 * The missions an idea of this game can be linked to: the game's own list, or
 * otherwise the list of a game with the same base title (before any ":").
 */
export function missionsForGame(gameId: number | "" | null | undefined, games: Game[], missions: Mission[]): Mission[] {
  if (!gameId) return [];
  const own = missions.filter((mission) => mission.game_id === gameId);
  if (own.length) return own;
  const game = games.find((item) => item.id === gameId);
  if (!game) return [];
  const family = new Set(games.filter((item) => baseTitle(item.title) === baseTitle(game.title)).map((item) => item.id));
  const withList = missions.find((mission) => family.has(mission.game_id))?.game_id;
  return withList ? missions.filter((mission) => mission.game_id === withList) : [];
}

/** Every game that shares the base title (for gathering facts of all its entries). */
export function gameFamilyIds(gameId: number, games: Game[]): number[] {
  const game = games.find((item) => item.id === gameId);
  if (!game) return [gameId];
  return games.filter((item) => baseTitle(item.title) === baseTitle(game.title)).map((item) => item.id);
}

export const missionCode = (mission: Pick<Mission, "position">) => `M${mission.position}`;

export const missionLabel = (mission: Pick<Mission, "position" | "name">) => `${missionCode(mission)} · ${mission.name}`;

/** Missions grouped under their chapter, keeping story order. */
export function groupByChapter<T extends Pick<Mission, "chapter">>(missions: T[]): { chapter: string; missions: T[] }[] {
  const groups: { chapter: string; missions: T[] }[] = [];
  for (const mission of missions) {
    const chapter = mission.chapter?.trim() || "Missions";
    const last = groups[groups.length - 1];
    if (last && last.chapter === chapter) last.missions.push(mission);
    else groups.push({ chapter, missions: [mission] });
  }
  return groups;
}

/* ================= LIST AS TEXT (paste in, copy out) ================= */

export type ParsedMission = { chapter: string | null; name: string; protagonist: Mission["protagonist"]; optional: boolean };

const CHAPTER_LINE = /^(#+\s*)?(prologue|epilogue|chapter\s+[\divxlc]+\b.*|act\s+[\divxlc]+\b.*|part\s+[\divxlc]+\b.*)$/i;
const PROTAGONIST = /\s*[[(](jason|lucia|both|jason\s*(?:&|and|\+)\s*lucia)[\])]\s*$/i;
const OPTIONAL = /\s*[[(]optional[\])]\s*/i;

/**
 * One mission per line; "Prologue" / "Chapter 1: …" lines start a chapter (a
 * "Prologue" line right under a chapter heading is that chapter's first mission).
 * Numbering, bullets and "(22 missions)" counts are ignored. "(Optional)" and
 * "[Jason]" / "[Lucia]" / "[Both]" markers are understood.
 */
export function parseMissionList(text: string): ParsedMission[] {
  const result: ParsedMission[] = [];
  let chapter: string | null = null;
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    let line = raw.replace(/ /g, " ").trim();
    if (!line) continue;
    line = line.replace(/^[-*•–]\s*/, "").replace(/\*\*/g, "").trim();
    // "Chapter 1" followed by a "Prologue" line: that Prologue is the chapter's first mission.
    const missionNamedLikeChapter = /^(prologue|epilogue)$/i.test(line) && chapter != null && !result.some((item) => item.chapter === chapter);
    if (CHAPTER_LINE.test(line) && !missionNamedLikeChapter) {
      chapter = line.replace(/^#+\s*/, "").replace(/\s*[([]\d+\s+missions?[)\]]\s*$/i, "").trim();
      continue;
    }
    line = line.replace(/^(m|mission\s*)?\d+\s*[.):\-–]\s*/i, "").trim();
    let optional = false;
    if (OPTIONAL.test(line)) { optional = true; line = line.replace(OPTIONAL, " ").trim(); }
    let protagonist: Mission["protagonist"] = null;
    const who = line.match(PROTAGONIST);
    if (who) {
      const value = who[1].toLowerCase();
      protagonist = value.startsWith("jason") && value.includes("lucia") ? "both" : (value as Mission["protagonist"]);
      line = line.replace(PROTAGONIST, "").trim();
    }
    if (OPTIONAL.test(line)) { optional = true; line = line.replace(OPTIONAL, " ").trim(); }
    line = line.replace(/^["“]|["”]$/g, "").trim();
    if (line) result.push({ chapter, name: line, protagonist, optional });
  }
  return result;
}

/** The list back as text, in the same format parseMissionList reads. */
export function missionsToText(missions: Mission[]): string {
  return groupByChapter(missions)
    .map((group) => [
      group.chapter === "Missions" ? null : group.chapter,
      ...group.missions.map((mission) => `${mission.name}${mission.protagonist ? ` [${mission.protagonist[0].toUpperCase()}${mission.protagonist.slice(1)}]` : ""}${mission.optional ? " (Optional)" : ""}`),
    ].filter(Boolean).join("\n"))
    .join("\n\n");
}

const nameKey = (name: string) => name.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/**
 * How a pasted list changes the saved one. Missions are matched by name so the
 * facts already linked to them stay linked; new names are added, and missing
 * names are removed (their facts become unlinked, never deleted).
 */
export function planMissionImport(existing: Mission[], parsed: ParsedMission[]) {
  const byName = new Map<string, Mission>();
  for (const mission of existing) if (!byName.has(nameKey(mission.name))) byName.set(nameKey(mission.name), mission);
  const kept = new Set<number>();
  const rows = parsed.map((item, index) => {
    const match = byName.get(nameKey(item.name));
    const fields = { chapter: item.chapter, position: index + 1, name: item.name, protagonist: item.protagonist, optional: item.optional };
    if (match && !kept.has(match.id)) {
      kept.add(match.id);
      return { id: match.id, ...fields };
    }
    return { id: null as number | null, ...fields };
  });
  const removed = existing.filter((mission) => !kept.has(mission.id));
  return {
    updates: rows.filter((row): row is typeof row & { id: number } => row.id != null),
    inserts: rows.filter((row) => row.id == null).map(({ chapter, position, name, protagonist, optional }) => ({ chapter, position, name, protagonist, optional })),
    removed,
  };
}
