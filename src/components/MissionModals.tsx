"use client";

import { useMemo, useState } from "react";
import { CheckIcon, ExclamationTriangleIcon, MagnifyingGlassIcon } from "@heroicons/react/24/outline";
import { supabase } from "@/lib/supabaseClient";
import { useNotifications } from "@/components/NotificationCenter";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Field";
import { TypeLabel } from "@/components/TypePill";
import {
  groupByChapter,
  missionCode,
  missionLabel,
  missionsToText,
  parseMissionList,
  planMissionImport,
  type Mission,
} from "@/lib/missions";

/** Native select of a game's missions, grouped by chapter. Works well on phones. */
export function MissionSelect({
  missions,
  value,
  onChange,
  id,
  className = "",
  emptyLabel = "No mission",
}: {
  missions: Mission[];
  value: number | null | undefined;
  onChange: (missionId: number | null) => void;
  id?: string;
  className?: string;
  emptyLabel?: string;
}) {
  return (
    <select
      id={id}
      value={value ?? ""}
      onChange={(event) => onChange(event.target.value ? Number(event.target.value) : null)}
      className={`h-11 w-full cursor-pointer truncate rounded-xl border border-line bg-surface px-3 text-sm font-semibold text-fg outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 ${className}`}
    >
      <option value="">{emptyLabel}</option>
      {groupByChapter(missions).map((group) => (
        <optgroup key={group.chapter} label={group.chapter}>
          {group.missions.map((mission) => (
            <option key={mission.id} value={mission.id}>{missionLabel(mission)}{mission.optional ? " (optional)" : ""}</option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

/** Paste or edit a game's mission list. Missions keep their facts when their name stays the same. */
export function ImportMissionsModal({
  gameId,
  gameTitle,
  existing,
  factCountByMission,
  onClose,
  onSaved,
}: {
  gameId: number;
  gameTitle: string;
  existing: Mission[];
  factCountByMission: Map<number, number>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { success, error: notifyError, confirm } = useNotifications();
  const [text, setText] = useState(() => missionsToText(existing));
  const [saving, setSaving] = useState(false);
  const parsed = useMemo(() => parseMissionList(text), [text]);
  const plan = useMemo(() => planMissionImport(existing, parsed), [existing, parsed]);
  const chapters = groupByChapter(parsed);
  const unlinkedFacts = plan.removed.reduce((sum, mission) => sum + (factCountByMission.get(mission.id) ?? 0), 0);

  const save = async () => {
    if (!parsed.length || saving) return;
    if (plan.removed.length && unlinkedFacts > 0) {
      const ok = await confirm({
        kind: "warning",
        title: "Remove missions with facts?",
        message: `${plan.removed.length} mission${plan.removed.length === 1 ? "" : "s"} are not in the new list. ${unlinkedFacts} fact${unlinkedFacts === 1 ? "" : "s"} linked to them will stay in your library but lose their mission. To rename a mission and keep its facts, use the pencil on the Missions page instead.`,
        confirmText: "Save list",
      });
      if (!ok) return;
    }
    setSaving(true);
    try {
      if (plan.removed.length) {
        const { error } = await supabase.from("game_missions").delete().in("id", plan.removed.map((mission) => mission.id));
        if (error) throw error;
      }
      if (plan.updates.length) {
        const { error } = await supabase.from("game_missions").upsert(plan.updates.map((row) => ({ ...row, game_id: gameId })), { onConflict: "id" });
        if (error) throw error;
      }
      if (plan.inserts.length) {
        const { error } = await supabase.from("game_missions").insert(plan.inserts.map((row) => ({ ...row, game_id: gameId })));
        if (error) throw error;
      }
      success(`${parsed.length} missions saved for ${gameTitle}.`, "Mission list saved");
      onSaved();
    } catch (err) {
      notifyError(err instanceof Error ? err.message : (err as { message?: string })?.message ?? "Could not save", "Mission list not saved");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} size="lg" zClass="z-[99990]" labelledBy="import-missions-title">
      <ModalHeader id="import-missions-title" eyebrow={gameTitle} title={existing.length ? "Edit mission list" : "Add the mission list"} onClose={onClose}>
        <p className="mt-1 text-sm text-fg-3">One mission per line, in story order. Lines like “Prologue” or “Chapter 1: Just Like Paradise” start a chapter.</p>
      </ModalHeader>
      <ModalBody className="space-y-3">
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          autoFocus
          rows={14}
          aria-label="Mission list"
          placeholder={"Prologue\nMission name\nAnother mission [Lucia]\n\nChapter 1: Just Like Paradise\n1. Mission name [Jason]\n2. Side job (Optional)"}
          className="w-full resize-y rounded-2xl border border-line bg-surface px-4 py-3 font-mono text-[13px] leading-6 text-fg outline-none placeholder:text-fg-4 focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10"
        />
        <p className="text-xs text-fg-4">Numbers and bullets are ignored. Add [Jason], [Lucia] or [Both] after a name for who you play, and (Optional) for side missions.</p>
        {parsed.length > 0 && (
          <div className="rounded-2xl border border-line bg-surface-muted p-3 text-sm">
            <p className="font-semibold text-fg">{parsed.length} missions in {chapters.length} chapter{chapters.length === 1 ? "" : "s"}</p>
            <p className="mt-0.5 text-xs text-fg-3">
              {chapters.map((group) => `${group.chapter} (${group.missions.length})`).join(" · ")}
            </p>
            {existing.length > 0 && (
              <p className="mt-1.5 text-xs text-fg-3">
                {plan.updates.length} kept · {plan.inserts.length} new · {plan.removed.length} removed
              </p>
            )}
            {unlinkedFacts > 0 && (
              <p className="mt-2 flex gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-300">
                <ExclamationTriangleIcon className="h-4 w-4 shrink-0" />
                {unlinkedFacts} fact{unlinkedFacts === 1 ? "" : "s"} on removed missions will lose their mission: {plan.removed.filter((mission) => factCountByMission.get(mission.id)).map((mission) => mission.name).join(", ")}
              </p>
            )}
          </div>
        )}
      </ModalBody>
      <ModalFooter className="items-center">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={!parsed.length || saving} onClick={() => void save()}>{saving ? "Saving…" : "Save list"}</Button>
      </ModalFooter>
    </Modal>
  );
}

export type MissionFact = {
  id: number;
  title: string;
  description: string | null;
  detail_type: string;
  game_id: number;
  mission_id: number | null;
};

const words = (text: string) => new Set(text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w.length > 2));

/** Pick facts of the game to link to one mission. Facts whose text mentions the mission come first. */
export function LinkFactsModal({
  mission,
  facts,
  missionById,
  onClose,
  onLinked,
}: {
  mission: Mission;
  facts: MissionFact[];
  missionById: Map<number, Mission>;
  onClose: () => void;
  onLinked: (ids: number[]) => void;
}) {
  const { success, error: notifyError } = useNotifications();
  const [query, setQuery] = useState("");
  const [showLinked, setShowLinked] = useState(false);
  const [picked, setPicked] = useState<Set<number>>(() => new Set());
  const [saving, setSaving] = useState(false);

  const list = useMemo(() => {
    const missionWords = words(mission.name);
    const q = query.trim().toLowerCase();
    return facts
      .filter((fact) => fact.mission_id !== mission.id && (showLinked || fact.mission_id == null))
      .filter((fact) => !q || `${fact.title} ${fact.description ?? ""}`.toLowerCase().includes(q))
      .map((fact) => {
        const text = words(`${fact.title} ${fact.description ?? ""}`);
        let score = 0;
        for (const w of missionWords) if (text.has(w)) score += 1;
        return { fact, score };
      })
      .sort((a, b) => b.score - a.score || b.fact.id - a.fact.id);
  }, [facts, mission, query, showLinked]);

  const toggle = (id: number) => setPicked((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const link = async () => {
    if (!picked.size || saving) return;
    setSaving(true);
    const ids = [...picked];
    const { error } = await supabase.from("details").update({ mission_id: mission.id }).in("id", ids);
    setSaving(false);
    if (error) { notifyError(error.message, "Facts not linked"); return; }
    success(`${ids.length} fact${ids.length === 1 ? "" : "s"} linked to ${missionLabel(mission)}.`, "Linked");
    onLinked(ids);
  };

  return (
    <Modal open onClose={onClose} size="lg" zClass="z-[99990]" labelledBy="link-facts-title">
      <ModalHeader id="link-facts-title" eyebrow={missionCode(mission)} title={`Link facts to “${mission.name}”`} onClose={onClose} />
      <ModalBody className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <MagnifyingGlassIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-4" />
            <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search facts…" className="pl-9" aria-label="Search facts" autoFocus />
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-fg-3">
            <input type="checkbox" checked={showLinked} onChange={(event) => setShowLinked(event.target.checked)} className="h-4 w-4 accent-blue-600" />
            Also facts on other missions
          </label>
        </div>
        {list.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-line p-6 text-center text-sm text-fg-3">{query ? "No fact matches." : "Every fact of this game already has a mission."}</p>
        ) : (
          <ul className="max-h-[55vh] space-y-1.5 overflow-y-auto pr-1">
            {list.map(({ fact, score }) => {
              const checked = picked.has(fact.id);
              const other = fact.mission_id != null ? missionById.get(fact.mission_id) : undefined;
              return (
                <li key={fact.id}>
                  <label className={`flex cursor-pointer gap-3 rounded-xl border p-3 transition ${checked ? "border-blue-400 bg-blue-50 dark:border-blue-500/50 dark:bg-blue-500/10" : "border-line bg-surface hover:bg-surface-hover"}`}>
                    <input type="checkbox" checked={checked} onChange={() => toggle(fact.id)} className="mt-0.5 h-4 w-4 shrink-0 accent-blue-600" />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="text-sm font-semibold text-fg">{fact.title}</span>
                        {score > 0 && <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200">Mentions mission</span>}
                        {other && <span className="rounded-full bg-surface-sunken px-1.5 py-0.5 text-[10px] font-bold text-fg-3">Now {missionCode(other)}</span>}
                      </span>
                      {fact.description && <span className="mt-0.5 line-clamp-2 block text-xs text-fg-3">{fact.description}</span>}
                      <TypeLabel typeKey={fact.detail_type} className="mt-1 text-[11px] text-fg-4" />
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
      </ModalBody>
      <ModalFooter className="items-center">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={!picked.size || saving} onClick={() => void link()}>
          <CheckIcon className="h-4 w-4" /> {picked.size ? `Link ${picked.size} fact${picked.size === 1 ? "" : "s"}` : "Link facts"}
        </Button>
      </ModalFooter>
    </Modal>
  );
}

/** Set (or clear) the mission of several ideas at once. */
export function SetMissionModal({
  ideaCount,
  missions,
  gameTitle,
  onClose,
  onApply,
}: {
  ideaCount: number;
  missions: Mission[];
  gameTitle: string;
  onClose: () => void;
  onApply: (missionId: number | null) => Promise<void> | void;
}) {
  const [missionId, setMissionId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  return (
    <Modal open onClose={onClose} size="sm" zClass="z-[99990]" labelledBy="set-mission-title">
      <ModalHeader id="set-mission-title" eyebrow={gameTitle} title={`Set mission for ${ideaCount} idea${ideaCount === 1 ? "" : "s"}`} onClose={onClose} />
      <ModalBody className="space-y-2">
        <label htmlFor="set-mission-select" className="text-xs font-medium text-fg-3">Mission</label>
        <MissionSelect id="set-mission-select" missions={missions} value={missionId} onChange={setMissionId} emptyLabel="No mission (remove)" />
      </ModalBody>
      <ModalFooter className="items-center">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={saving} onClick={async () => { setSaving(true); await onApply(missionId); setSaving(false); }}>
          {missionId == null ? "Remove mission" : "Set mission"}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
