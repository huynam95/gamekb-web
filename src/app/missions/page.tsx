"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ChevronDownIcon,
  DocumentPlusIcon,
  ExclamationTriangleIcon,
  FilmIcon,
  FlagIcon,
  LinkIcon,
  ListBulletIcon,
  MagnifyingGlassIcon,
  PencilSquareIcon,
  PlayCircleIcon,
  PlusIcon,
  SparklesIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import { supabase } from "@/lib/supabaseClient";
import { AppSidebar } from "@/components/AppSidebar";
import { AppPageHeader, appPageMainClass, appPageRootClass } from "@/components/AppPage";
import { useNotifications } from "@/components/NotificationCenter";
import { CoverImage } from "@/components/CoverImage";
import { TypeLabel } from "@/components/TypePill";
import { Button, buttonClass } from "@/components/ui/Button";
import { Input } from "@/components/ui/Field";
import { ScriptEditorModal } from "@/components/IdeaCards";
import { AddIdeasToProjectModal } from "@/components/AddIdeasToProjectModal";
import { ImportMissionsModal, LinkFactsModal, type MissionFact } from "@/components/MissionModals";
import { invalidateUsage, linkIdeasToScript, useIdeaUsage } from "@/lib/ideaUsage";
import {
  MISSIONS_SETUP_MESSAGE,
  gameFamilyIds,
  groupByChapter,
  loadMissions,
  missionCode,
  type Mission,
} from "@/lib/missions";
import type { DetailRow, Game, ScriptProject } from "@/types/gamekb";
import { LONG_PLATFORM, SHORTS_PLATFORM, type ProjectKind } from "@/lib/projectKinds";

const GTA6_TITLE = /^(gta|grand theft auto)\s*(vi|6)\b/i;
const GAME_KEY = "ninjaplay-missions-game";

type Filter = "all" | "empty" | "unused";

const PROTAGONIST_STYLE: Record<string, string> = {
  jason: "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-200",
  lucia: "bg-pink-100 text-pink-800 dark:bg-pink-500/15 dark:text-pink-200",
  both: "bg-violet-100 text-violet-800 dark:bg-violet-500/15 dark:text-violet-200",
};

export default function MissionsPage() {
  const { success, error: notifyError } = useNotifications();
  const { usageOf, data: usageData } = useIdeaUsage();
  const [games, setGames] = useState<Game[]>([]);
  const [missions, setMissions] = useState<Mission[]>([]);
  const [ready, setReady] = useState(true);
  const [loading, setLoading] = useState(true);
  const [gameId, setGameId] = useState<number | null>(null);
  /** Facts of the game family, tagged with which family they were loaded for. */
  const [factsState, setFactsState] = useState<{ key: string; rows: MissionFact[] }>({ key: "", rows: [] });
  const [filter, setFilter] = useState<Filter>("all");
  /** What counts as "used": only Long videos (default; a fact in a Short is still fresh for a Long video) or any video. */
  const [freshFor, setFreshFor] = useState<"long" | "any">("long");
  /** Chapter in focus ("" = the first chapter, "all" = every chapter). */
  const [chapterChoice, setChapterChoice] = useState("");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Set<number>>(() => new Set());
  const [selected, setSelected] = useState<number[]>([]);
  const [importing, setImporting] = useState(false);
  const [linking, setLinking] = useState<Mission | null>(null);
  const [renaming, setRenaming] = useState<{ id: number; name: string } | null>(null);
  const [scriptIdeas, setScriptIdeas] = useState<DetailRow[] | null>(null);
  /** Which kind of project the editor below creates. */
  const [newKind, setNewKind] = useState<ProjectKind>("short");
  const [addingToProject, setAddingToProject] = useState(false);

  const refreshMissions = useCallback(async () => {
    const result = await loadMissions();
    setReady(result.ready);
    if (result.error) notifyError(result.error, "Could not load missions");
    setMissions(result.missions);
    return result.missions;
  }, [notifyError]);

  // Games and missions; start on the last game used, else GTA VI.
  useEffect(() => {
    let active = true;
    void (async () => {
      const [{ data: gameRows }, loaded] = await Promise.all([
        supabase.from("games").select("*").order("title"),
        refreshMissions(),
      ]);
      if (!active) return;
      const list = (gameRows ?? []) as Game[];
      setGames(list);
      let saved: number | null = null;
      try { saved = Number(localStorage.getItem(GAME_KEY)) || null; } catch { /* private mode */ }
      const withMissions = new Set(loaded.map((mission) => mission.game_id));
      const gta6 = list.find((game) => GTA6_TITLE.test(game.title.trim()) && withMissions.has(game.id)) ?? list.find((game) => GTA6_TITLE.test(game.title.trim()) && !game.title.includes(":"));
      const pick = (saved && list.some((game) => game.id === saved) ? saved : null) ?? gta6?.id ?? loaded[0]?.game_id ?? null;
      setGameId(pick);
      setLoading(false);
    })();
    return () => { active = false; };
  }, [refreshMissions]);

  const game = games.find((item) => item.id === gameId) ?? null;
  const familyIds = useMemo(() => (gameId ? gameFamilyIds(gameId, games) : []), [gameId, games]);
  const gameMissions = useMemo(() => missions.filter((mission) => mission.game_id === gameId), [missions, gameId]);
  const missionById = useMemo(() => new Map(gameMissions.map((mission) => [mission.id, mission])), [gameMissions]);
  const gamesWithMissions = useMemo(() => {
    const ids = new Set(missions.map((mission) => mission.game_id));
    return games.filter((item) => ids.has(item.id) || item.id === gameId);
  }, [games, missions, gameId]);

  // Every fact of the game (and its other entries, e.g. "An Extended Look").
  const factsKey = ready ? familyIds.join(",") : "";
  const facts = useMemo(() => (factsState.key === factsKey ? factsState.rows : []), [factsState, factsKey]);
  const factsLoading = Boolean(factsKey) && factsState.key !== factsKey;
  const setFacts = (update: (rows: MissionFact[]) => MissionFact[]) => setFactsState((current) => ({ ...current, rows: update(current.rows) }));
  useEffect(() => {
    if (!factsKey) return;
    let active = true;
    void supabase
      .from("details")
      .select("id,title,description,detail_type,game_id,mission_id")
      .in("game_id", factsKey.split(",").map(Number))
      .eq("status", "idea")
      .order("id", { ascending: true })
      .range(0, 4999)
      .then(({ data, error }) => {
        if (!active) return;
        if (error) { notifyError(error.message, "Could not load facts"); return; }
        setFactsState({ key: factsKey, rows: (data ?? []) as MissionFact[] });
      });
    return () => { active = false; };
  }, [factsKey, notifyError]);

  const chooseGame = (id: number) => {
    setGameId(id);
    setChapterChoice("");
    setSelected([]);
    setOpen(new Set());
    try { localStorage.setItem(GAME_KEY, String(id)); } catch { /* private mode */ }
  };

  const factsByMission = useMemo(() => {
    const map = new Map<number, MissionFact[]>();
    for (const fact of facts) {
      if (fact.mission_id == null || !missionById.has(fact.mission_id)) continue;
      const list = map.get(fact.mission_id) ?? [];
      list.push(fact);
      map.set(fact.mission_id, list);
    }
    return map;
  }, [facts, missionById]);
  const factCountByMission = useMemo(() => new Map([...factsByMission].map(([id, list]) => [id, list.length])), [factsByMission]);

  const isUsed = (id: number) => (usageData ? (freshFor === "long" ? usageOf(id).long : usageOf(id).total) > 0 : false);
  const unusedOf = (missionId: number) => (factsByMission.get(missionId) ?? []).filter((fact) => !isUsed(fact.id));

  // Work one chapter at a time: stats, the list and "1 fact per mission" follow the chapter in focus.
  const chapterOf = (mission: Mission) => mission.chapter?.trim() || "Missions";
  const chapters = groupByChapter(gameMissions).map((group) => group.chapter);
  const activeChapter = chapterChoice === "all" ? null : chapters.includes(chapterChoice) ? chapterChoice : chapters[0] ?? null;
  const scope = activeChapter ? gameMissions.filter((mission) => chapterOf(mission) === activeChapter) : gameMissions;
  const covered = scope.filter((mission) => factsByMission.has(mission.id)).length;
  const withUnused = scope.filter((mission) => unusedOf(mission.id).length > 0).length;
  const linkedFacts = scope.reduce((sum, mission) => sum + (factsByMission.get(mission.id)?.length ?? 0), 0);
  const unlinkedFacts = facts.filter((fact) => fact.mission_id == null).length;

  const q = query.trim().toLowerCase();
  const visible = scope.filter((mission) => {
    if (filter === "empty" && factsByMission.has(mission.id)) return false;
    if (filter === "unused" && unusedOf(mission.id).length === 0) return false;
    if (!q) return true;
    if (`${missionCode(mission)} ${mission.name}`.toLowerCase().includes(q)) return true;
    return (factsByMission.get(mission.id) ?? []).some((fact) => fact.title.toLowerCase().includes(q));
  });

  const toggleOpen = (id: number) => setOpen((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const toggleSelected = (id: number) => setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));

  /** One unused fact per mission, in story order: the start of a "1 fact about every mission" video. */
  const pickOnePerMission = () => {
    const picks = scope.map((mission) => unusedOf(mission.id)[0]?.id).filter((id): id is number => id != null);
    setSelected(picks);
    const rule = freshFor === "long" ? "not yet in a Long video" : "not in any video";
    if (!picks.length) notifyError(`No mission has a fact that is ${rule}.`, "Nothing to pick");
    else success(`${picks.length} facts picked: the first fact of each mission that is ${rule}. Swap any of them before making the video.`, "Picked");
  };

  // Selected facts in story order (mission, then the order they were picked).
  const orderedSelection = useMemo(() => {
    const factById = new Map(facts.map((fact) => [fact.id, fact]));
    return selected
      .map((id, index) => ({ id, index, fact: factById.get(id) }))
      .filter((item) => item.fact)
      .sort((a, b) => (missionById.get(a.fact!.mission_id ?? -1)?.position ?? 1e9) - (missionById.get(b.fact!.mission_id ?? -1)?.position ?? 1e9) || a.index - b.index)
      .map((item) => item.fact!);
  }, [selected, facts, missionById]);

  const openNewProject = async (kind: ProjectKind) => {
    setNewKind(kind);
    const ids = orderedSelection.map((fact) => fact.id);
    const { data, error } = await supabase.from("details").select("*, footage(id, file_path, title, channel_name)").in("id", ids);
    if (error) { notifyError(error.message, "Could not load facts"); return; }
    const byId = new Map(((data ?? []) as DetailRow[]).map((row) => [row.id, row]));
    setScriptIdeas(ids.map((id) => byId.get(id)).filter(Boolean) as DetailRow[]);
  };

  const saveNewProject = async (payload: Partial<ScriptProject>) => {
    const { data, error } = await supabase.from("scripts").insert({ ...payload, platform: newKind === "long" ? LONG_PLATFORM : SHORTS_PLATFORM }).select("id").single();
    if (error) { notifyError(error.message, "Project not saved"); return; }
    if (data && scriptIdeas) await linkIdeasToScript((data as { id: number }).id, scriptIdeas.map((idea) => idea.id));
    invalidateUsage();
    success(`${newKind === "long" ? "Long" : "Short"} Project created. Its facts now count as used.`, "Project saved");
    setScriptIdeas(null);
    setSelected([]);
  };

  const unlink = async (fact: MissionFact) => {
    setFacts((current) => current.map((item) => (item.id === fact.id ? { ...item, mission_id: null } : item)));
    const { error } = await supabase.from("details").update({ mission_id: null }).eq("id", fact.id);
    if (error) {
      setFacts((current) => current.map((item) => (item.id === fact.id ? { ...item, mission_id: fact.mission_id } : item)));
      notifyError(error.message, "Fact not unlinked");
    }
  };

  const rename = async () => {
    if (!renaming) return;
    const name = renaming.name.trim();
    setRenaming(null);
    if (!name || name === missionById.get(renaming.id)?.name) return;
    setMissions((current) => current.map((mission) => (mission.id === renaming.id ? { ...mission, name } : mission)));
    const { error } = await supabase.from("game_missions").update({ name }).eq("id", renaming.id);
    if (error) { notifyError(error.message, "Mission not renamed"); void refreshMissions(); }
  };

  const percent = scope.length ? Math.round((covered / scope.length) * 100) : 0;
  const selectedSet = new Set(selected);

  return (
    <div className={`${appPageRootClass} xl:flex`}>
      <AppSidebar activePage="missions" hideTabBar={selected.length > 0} />
      {importing && game && (
        <ImportMissionsModal
          gameId={game.id}
          gameTitle={game.title}
          existing={gameMissions}
          factCountByMission={factCountByMission}
          onClose={() => setImporting(false)}
          onSaved={() => { setImporting(false); void refreshMissions(); }}
        />
      )}
      {linking && (
        <LinkFactsModal
          mission={linking}
          facts={facts}
          missionById={missionById}
          onClose={() => setLinking(null)}
          onLinked={(ids) => {
            const target = linking.id;
            setFacts((current) => current.map((fact) => (ids.includes(fact.id) ? { ...fact, mission_id: target } : fact)));
            setOpen((current) => new Set(current).add(target));
            setLinking(null);
          }}
        />
      )}
      {scriptIdeas && (
        <ScriptEditorModal isOpen onClose={() => setScriptIdeas(null)} onSave={(payload) => void saveNewProject(payload)} initialData={{ ids: scriptIdeas.map((idea) => idea.id), ideas: scriptIdeas, games }} />
      )}
      {addingToProject && (
        <AddIdeasToProjectModal
          isOpen
          ideas={orderedSelection.map((fact) => ({ id: fact.id, title: fact.title, gameTitle: games.find((item) => item.id === fact.game_id)?.title }))}
          onAdded={() => { invalidateUsage(); setSelected([]); }}
          onClose={() => setAddingToProject(false)}
        />
      )}

      <main className={appPageMainClass}>
        <div className="app-container max-w-5xl">
          <AppPageHeader
            title="Missions"
            icon={<FlagIcon className="h-6 w-6" />}
            description="Collect facts mission by mission. A mission can hold many facts, and each video picks the ones it uses."
            action={gamesWithMissions.length > 0 ? (
              <select
                value={gameId ?? ""}
                onChange={(event) => chooseGame(Number(event.target.value))}
                aria-label="Game"
                className="h-10 max-w-[16rem] cursor-pointer truncate rounded-xl border border-line bg-surface px-3 text-sm font-semibold text-fg outline-none focus:border-blue-500"
              >
                {games.filter((item) => !item.title.includes(":") || gamesWithMissions.some((g) => g.id === item.id)).map((item) => (
                  <option key={item.id} value={item.id}>{item.title}{missions.some((mission) => mission.game_id === item.id) ? "" : " (no list yet)"}</option>
                ))}
              </select>
            ) : null}
          />

          {!ready && (
            <div className="mb-5 flex gap-3 rounded-3xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100">
              <ExclamationTriangleIcon className="h-5 w-5 shrink-0" /> {MISSIONS_SETUP_MESSAGE}
            </div>
          )}

          {ready && !loading && game && (
            <>
              {/* Overview */}
              <section className="mb-4 rounded-3xl border border-line bg-surface p-4 shadow-sm sm:p-5">
                <div className="flex flex-wrap items-center gap-4">
                  <span className="relative h-14 w-14 shrink-0 overflow-hidden rounded-2xl bg-gradient-to-br from-pink-500 to-orange-400">
                    {game.cover_url && <CoverImage src={game.cover_url} sizes="56px" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate text-lg font-black text-fg">{game.title}</h2>
                    {activeChapter && <p className="truncate text-xs font-bold uppercase tracking-wide text-pink-600 dark:text-pink-300">{activeChapter}</p>}
                    {gameMissions.length > 0 ? (
                      <>
                        <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-surface-sunken" role="progressbar" aria-valuenow={covered} aria-valuemin={0} aria-valuemax={scope.length} aria-label="Missions with at least one fact">
                          <div className="h-full rounded-full bg-gradient-to-r from-pink-500 to-orange-400 transition-all" style={{ width: `${percent}%` }} />
                        </div>
                        <p className="mt-1.5 text-xs font-medium text-fg-3 tabular-nums">
                          <span className="font-bold text-fg">{covered}/{scope.length}</span> missions have facts · {linkedFacts} facts linked · {withUnused} missions with fresh facts{freshFor === "long" ? " for a Long video" : ""}
                          {unlinkedFacts > 0 && <> · <span className="text-amber-700 dark:text-amber-300">{unlinkedFacts} facts without a mission</span></>}
                        </p>
                      </>
                    ) : (
                      <p className="mt-1 text-sm text-fg-3">No mission list yet.</p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button variant={gameMissions.length ? "secondary" : "accent"} size="sm" onClick={() => setImporting(true)}>
                      <ListBulletIcon className="h-4 w-4" /> {gameMissions.length ? "Edit list" : "Add mission list"}
                    </Button>
                    {gameMissions.length > 0 && (
                      <Button variant="accent" size="sm" onClick={pickOnePerMission} title={`Select the first fresh fact (${freshFor === "long" ? "not yet in a Long video" : "not in any video"}) of every mission${activeChapter ? ` in ${activeChapter}` : ""}`}>
                        <SparklesIcon className="h-4 w-4" /> 1 fact per mission
                      </Button>
                    )}
                  </div>
                </div>
              </section>

              {gameMissions.length > 0 && (
                <>
                  {chapters.length > 1 && (
                    <div className="-mx-1 mb-3 flex gap-2 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Chapter">
                      {chapters.map((chapter) => {
                        const inChapter = gameMissions.filter((mission) => chapterOf(mission) === chapter);
                        const done = inChapter.filter((mission) => factsByMission.has(mission.id)).length;
                        const active = chapter === activeChapter;
                        const [label, subtitle] = chapter.split(/:\s*/, 2);
                        return (
                          <button key={chapter} type="button" role="tab" aria-selected={active} onClick={() => { setChapterChoice(chapter); setOpen(new Set()); }} title={chapter}
                            className={`flex shrink-0 cursor-pointer flex-col items-start rounded-2xl border px-3.5 py-2 text-left transition ${active ? "border-transparent bg-gradient-to-r from-pink-500 to-orange-400 text-white shadow-md shadow-pink-500/20" : "border-line bg-surface text-fg-2 hover:bg-surface-hover"}`}>
                            <span className="text-xs font-black">{label}</span>
                            <span className={`max-w-[11rem] truncate text-[11px] font-medium ${active ? "text-white/85" : "text-fg-4"}`}>{subtitle ? `${subtitle} · ` : ""}{done}/{inChapter.length}</span>
                          </button>
                        );
                      })}
                      <button type="button" role="tab" aria-selected={activeChapter === null} onClick={() => { setChapterChoice("all"); setOpen(new Set()); }}
                        className={`flex shrink-0 cursor-pointer flex-col items-start justify-center rounded-2xl border px-3.5 py-2 text-xs font-black transition ${activeChapter === null ? "border-transparent bg-slate-900 text-white dark:bg-white dark:text-slate-950" : "border-line bg-surface text-fg-3 hover:bg-surface-hover"}`}>
                        All chapters
                        <span className="text-[11px] font-medium opacity-70">{gameMissions.length} missions</span>
                      </button>
                    </div>
                  )}
                  <div className="mb-3 flex flex-wrap items-center gap-2">
                    <div className="relative min-w-0 flex-[1_1_14rem]">
                      <MagnifyingGlassIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-4" />
                      <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a mission or fact…" className="pl-9" aria-label="Find a mission or fact" />
                    </div>
                    <div className="flex rounded-xl bg-surface-sunken p-1 text-xs font-semibold" role="group" aria-label="Show">
                      {([["all", "All"], ["empty", "No facts"], ["unused", "Has fresh"]] as const).map(([key, label]) => (
                        <button key={key} type="button" onClick={() => setFilter(key)} aria-pressed={filter === key} className={`h-8 cursor-pointer rounded-lg px-3 transition ${filter === key ? "bg-surface text-fg shadow-sm" : "text-fg-3 hover:text-fg"}`}>{label}</button>
                      ))}
                    </div>
                    <div className="flex items-center gap-1 rounded-xl bg-surface-sunken p-1 text-xs font-semibold" role="group" aria-label="Fresh means">
                      <span className="pl-2 pr-1 text-fg-4" title="Which videos make a fact count as used">Fresh for</span>
                      {([["long", "Long videos"], ["any", "Any video"]] as const).map(([key, label]) => (
                        <button key={key} type="button" onClick={() => setFreshFor(key)} aria-pressed={freshFor === key} className={`h-8 cursor-pointer rounded-lg px-3 transition ${freshFor === key ? "bg-surface text-fg shadow-sm" : "text-fg-3 hover:text-fg"}`}>{label}</button>
                      ))}
                    </div>
                    <button type="button" onClick={() => setOpen(open.size ? new Set() : new Set(visible.map((mission) => mission.id)))} className="h-9 cursor-pointer rounded-xl px-3 text-xs font-semibold text-fg-3 hover:bg-surface-sunken hover:text-fg">
                      {open.size ? "Collapse all" : "Expand all"}
                    </button>
                  </div>

                  {factsLoading && <p className="mb-3 text-xs text-fg-4">Loading facts…</p>}

                  <div className="space-y-5">
                    {groupByChapter(visible).map((group) => {
                      const all = gameMissions.filter((mission) => (mission.chapter?.trim() || "Missions") === group.chapter);
                      const done = all.filter((mission) => factsByMission.has(mission.id)).length;
                      return (
                        <section key={group.chapter} aria-label={group.chapter}>
                          <h3 className="mb-2 flex items-baseline justify-between gap-2 px-1">
                            <span className="text-sm font-black uppercase tracking-wide text-fg-2">{group.chapter}</span>
                            <span className="text-xs font-semibold text-fg-4 tabular-nums">{done}/{all.length} with facts</span>
                          </h3>
                          <ol className="space-y-2">
                            {group.missions.map((mission) => {
                              const missionFacts = factsByMission.get(mission.id) ?? [];
                              const unused = missionFacts.filter((fact) => !isUsed(fact.id)).length;
                              const expanded = open.has(mission.id);
                              const picked = missionFacts.filter((fact) => selectedSet.has(fact.id)).length;
                              return (
                                <li key={mission.id} className={`overflow-hidden rounded-2xl border bg-surface shadow-sm ${missionFacts.length ? "border-line" : "border-dashed border-amber-300 dark:border-amber-500/40"}`}>
                                  <div className="flex items-center gap-2 p-2.5 sm:gap-3 sm:p-3">
                                    <button type="button" onClick={() => toggleOpen(mission.id)} aria-expanded={expanded} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left sm:gap-3">
                                      <span className={`flex h-8 min-w-10 shrink-0 items-center justify-center rounded-lg px-1.5 text-xs font-black tabular-nums ${missionFacts.length ? "bg-gradient-to-br from-pink-500 to-orange-400 text-white" : "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200"}`}>{missionCode(mission)}</span>
                                      <span className="min-w-0 flex-1">
                                        <span className="block truncate text-sm font-bold text-fg">{mission.name}</span>
                                        <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                                          {mission.protagonist && <span className={`rounded-full px-1.5 py-0.5 capitalize ${PROTAGONIST_STYLE[mission.protagonist]}`}>{mission.protagonist}</span>}
                                          {mission.optional && <span className="rounded-full bg-surface-sunken px-1.5 py-0.5 text-fg-3">Optional</span>}
                                          {missionFacts.length === 0 ? (
                                            <span className="text-amber-700 dark:text-amber-300">No facts yet</span>
                                          ) : (
                                            <>
                                              <span className="text-fg-3">{missionFacts.length} fact{missionFacts.length === 1 ? "" : "s"}</span>
                                              {usageData && <span className={unused ? "text-emerald-700 dark:text-emerald-300" : "text-fg-4"}>· {unused ? `${unused} fresh` : freshFor === "long" ? "all in Long videos" : "all used"}</span>}
                                              {picked > 0 && <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-white">{picked} picked</span>}
                                            </>
                                          )}
                                        </span>
                                      </span>
                                      <ChevronDownIcon className={`h-4 w-4 shrink-0 text-fg-4 transition ${expanded ? "rotate-180" : ""}`} />
                                    </button>
                                  </div>
                                  {renaming?.id === mission.id && (
                                    <form onSubmit={(event) => { event.preventDefault(); void rename(); }} className="flex gap-2 border-t border-line px-3 py-2">
                                      <Input value={renaming.name} onChange={(event) => setRenaming({ id: mission.id, name: event.target.value })} autoFocus aria-label="Mission name" className="h-9" />
                                      <Button type="submit" size="sm" variant="primary">Save</Button>
                                      <Button type="button" size="sm" variant="ghost" onClick={() => setRenaming(null)}>Cancel</Button>
                                    </form>
                                  )}
                                  {expanded && (
                                    <div className="border-t border-line bg-surface-muted/60 p-2.5 sm:p-3">
                                      {missionFacts.length > 0 && (
                                        <ul className="mb-2.5 space-y-1.5">
                                          {missionFacts.map((fact) => {
                                            const usage = usageData ? usageOf(fact.id) : null;
                                            const checked = selectedSet.has(fact.id);
                                            return (
                                              <li key={fact.id} className={`flex items-start gap-2.5 rounded-xl border p-2.5 transition ${checked ? "border-blue-400 bg-blue-50 dark:border-blue-500/50 dark:bg-blue-500/10" : "border-line bg-surface"}`}>
                                                <input type="checkbox" checked={checked} onChange={() => toggleSelected(fact.id)} aria-label={`Pick ${fact.title} for a video`} className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-blue-600" />
                                                <div className="min-w-0 flex-1">
                                                  <Link href={`/idea/${fact.id}`} className="text-sm font-semibold text-fg hover:text-accent hover:underline">{fact.title}</Link>
                                                  {fact.description && <p className="mt-0.5 line-clamp-2 text-xs text-fg-3">{fact.description}</p>}
                                                  <div className="mt-1 flex flex-wrap items-center gap-2">
                                                    <TypeLabel typeKey={fact.detail_type} className="text-[11px] text-fg-4" />
                                                    {usage && usage.short > 0 && (
                                                      <span className="inline-flex items-center gap-1 rounded bg-amber-400 px-1.5 py-0.5 text-[10px] font-black uppercase text-slate-950" title={usage.videos.filter((video) => video.kind === "short").map((video) => video.title).join(" · ")}><FilmIcon className="h-3 w-3" /> Short {usage.short}×</span>
                                                    )}
                                                    {usage && usage.long > 0 && (
                                                      <span className="inline-flex items-center gap-1 rounded bg-violet-600 px-1.5 py-0.5 text-[10px] font-black uppercase text-white" title={usage.videos.filter((video) => video.kind === "long").map((video) => video.title).join(" · ")}><FilmIcon className="h-3 w-3" /> Long {usage.long}×</span>
                                                    )}
                                                    {usage && !isUsed(fact.id) && (
                                                      <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-black uppercase text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200" title={freshFor === "long" ? "Not in any Long video yet" : "Not in any video yet"}>Fresh</span>
                                                    )}
                                                  </div>
                                                </div>
                                                <button type="button" onClick={() => void unlink(fact)} className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-fg-4 hover:bg-surface-sunken hover:text-fg" title="Remove from this mission (the fact stays in your library)" aria-label={`Remove ${fact.title} from ${mission.name}`}>
                                                  <XMarkIcon className="h-4 w-4" />
                                                </button>
                                              </li>
                                            );
                                          })}
                                        </ul>
                                      )}
                                      <div className="flex flex-wrap gap-2">
                                        <Link href={`/add?gameId=${mission.game_id}&missionId=${mission.id}`} className={buttonClass({ variant: "secondary", size: "sm" })}><PlusIcon className="h-4 w-4" /> New fact</Link>
                                        <Button variant="secondary" size="sm" onClick={() => setLinking(mission)}><LinkIcon className="h-4 w-4" /> Link existing facts</Button>
                                        <Button variant="ghost" size="sm" onClick={() => setRenaming({ id: mission.id, name: mission.name })}><PencilSquareIcon className="h-4 w-4" /> Rename</Button>
                                      </div>
                                    </div>
                                  )}
                                </li>
                              );
                            })}
                          </ol>
                        </section>
                      );
                    })}
                    {visible.length === 0 && <p className="rounded-2xl border border-dashed border-line p-8 text-center text-sm text-fg-3">No mission matches.</p>}
                  </div>
                </>
              )}
            </>
          )}

          {ready && !loading && !game && (
            <p className="rounded-3xl border border-dashed border-line p-10 text-center text-sm text-fg-3">No game found. Add the game first, then its mission list.</p>
          )}
        </div>
      </main>

      {selected.length > 0 && (
        <div className="app-selection-bar fixed inset-x-0 bottom-0 z-[80] border-t border-line bg-surface/95 p-3 shadow-2xl backdrop-blur">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-2">
            <p className="min-w-0 flex-1 text-sm font-bold text-fg">
              {selected.length} fact{selected.length === 1 ? "" : "s"} picked
              <span className="ml-1 font-medium text-fg-3">· in mission order</span>
            </p>
            <Button variant="ghost" size="sm" onClick={() => setSelected([])}>Clear</Button>
            <Button variant="secondary" size="sm" onClick={() => setAddingToProject(true)}><DocumentPlusIcon className="h-4 w-4" /> Add to project</Button>
            <Button variant="secondary" size="sm" onClick={() => void openNewProject("long")}><FilmIcon className="h-4 w-4" /> New Long Project</Button>
            <Button variant="accent" size="sm" onClick={() => void openNewProject("short")}><PlayCircleIcon className="h-4 w-4" /> New Short Project</Button>
          </div>
        </div>
      )}
    </div>
  );
}
