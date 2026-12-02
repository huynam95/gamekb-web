"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { Bars3Icon, CheckIcon, FilmIcon, DocumentDuplicateIcon, DocumentPlusIcon, ExclamationTriangleIcon, EyeIcon, FolderIcon, FolderPlusIcon, HashtagIcon, LinkIcon, PencilSquareIcon, SparklesIcon, StarIcon, TagIcon, TrashIcon, VideoCameraIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { StarIcon as StarSolidIcon } from "@heroicons/react/24/solid";
import { supabase } from "@/lib/supabaseClient";
import type { DetailRow, Game, ScriptProject } from "@/types/gamekb";
import type { VideoTheme } from "@/lib/videoThemes";
import { themeToHashtag } from "@/lib/videoThemes";
import { TypeLabel, TypePill } from "@/components/TypePill";
import { ProjectTopicSelect } from "@/components/ProjectTopicSelect";
import { useProjectTopics } from "@/lib/useProjectTopics";
import { getScriptTopicValue } from "@/lib/scriptTopics";
import { Button, buttonClass } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "@/components/ui/Modal";
import { CoverBackdrop } from "@/components/CoverBackdrop";
import { analyzeAssetLinks, countClips } from "@/lib/assetLinks";
import { useNotifications } from "@/components/NotificationCenter";
import { rememberIdeaPreview } from "@/lib/ideaPreviewCache";
import { CAPTURE_META } from "@/lib/recording";
import { getGameStudio, inferStudio, isMissingStudioColumn, STUDIO_SETUP_MESSAGE, SUGGESTED_STUDIOS } from "@/lib/studios";


export function QuickViewModal({ idea, isOpen, onClose }: { idea: DetailRow | null; isOpen: boolean; onClose: () => void }) {
  return (
    <Modal open={isOpen && !!idea} onClose={onClose} size="md" zClass="z-[200]" labelledBy="quick-view-title">
      {idea && (
        <>
          <ModalHeader id="quick-view-title" title={idea.title} eyebrow={<TypeLabel typeKey={idea.detail_type} />} onClose={onClose} />
          <ModalBody className="max-h-[60dvh] whitespace-pre-wrap break-words text-sm leading-relaxed text-fg-2">
            {idea.description || "No description available."}
          </ModalBody>
          <ModalFooter>
            <Link href={`/idea/${idea.id}`} onClick={() => rememberIdeaPreview(idea)} className={buttonClass({ variant: "secondary", size: "sm" })}>Open detail</Link>
            <Button variant="primary" size="sm" onClick={onClose}>Close</Button>
          </ModalFooter>
        </>
      )}
    </Modal>
  );
}

/** Datalist for Studio inputs (input list="game-studio-suggestions"). */
export function StudioSuggestions({ extra = [] }: { extra?: string[] }) {
  const options = Array.from(new Set([...SUGGESTED_STUDIOS, ...extra].filter(Boolean)));
  return (
    <datalist id="game-studio-suggestions">
      {options.map((name) => <option key={name} value={name} />)}
    </datalist>
  );
}

export function GameEditorModal({ game, isOpen, onClose, onUpdate }: { game: Game | null; isOpen: boolean; onClose: () => void; onUpdate: (game: Game) => void }) {
  const [title, setTitle] = useState("");
  const [cover, setCover] = useState("");
  const [releaseYear, setReleaseYear] = useState("");
  const [studio, setStudio] = useState("");
  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState("");

  useEffect(() => {
    if (game) {
      setTitle(game.title);
      setCover(game.cover_url || "");
      setReleaseYear(game.release_year ? String(game.release_year) : "");
      setStudio(getGameStudio(game) ?? "");
      setFormError("");
    }
  }, [game]);

  async function handleSave(event?: FormEvent) {
    event?.preventDefault();
    if (!game) return;
    const parsedReleaseYear = releaseYear.trim() ? Number(releaseYear) : null;
    if (parsedReleaseYear !== null && (!Number.isInteger(parsedReleaseYear) || parsedReleaseYear < 1970 || parsedReleaseYear > 2100)) {
      setFormError("Release year must be between 1970 and 2100.");
      return;
    }
    setLoading(true);
    const nextStudio = studio.trim() || null;
    // Only send the studio when it changed, so saving still works before the studio column exists.
    const studioChanged = nextStudio !== (game.studio?.trim() || null) && nextStudio !== inferStudio(title);
    const { error } = await supabase
      .from("games")
      .update({ title, cover_url: cover, release_year: parsedReleaseYear, ...(studioChanged ? { studio: nextStudio } : {}) })
      .eq("id", game.id);
    setLoading(false);
    if (error) {
      setFormError(isMissingStudioColumn(error) ? STUDIO_SETUP_MESSAGE : error.message);
      return;
    }
    onUpdate({ ...game, title, cover_url: cover, release_year: parsedReleaseYear, ...(studioChanged ? { studio: nextStudio } : {}) });
    onClose();
  }

  return (
    <Modal open={isOpen && !!game} onClose={onClose} size="sm" zClass="z-[110]" onSubmit={handleSave} labelledBy="game-editor-title">
      <ModalHeader id="game-editor-title" title="Edit game info" onClose={onClose} />
      <ModalBody className="space-y-4">
        <Field label="Title">
          <Input value={title} onChange={(event) => setTitle(event.target.value)} autoFocus />
        </Field>
        <Field label="Release year">
          <Input type="number" min="1970" max="2100" value={releaseYear} onChange={(event) => setReleaseYear(event.target.value)} placeholder="2026" />
        </Field>
        <Field label="Studio">
          <Input value={studio} onChange={(event) => setStudio(event.target.value)} placeholder="e.g. Rockstar Games" list="game-studio-suggestions" />
          <StudioSuggestions />
        </Field>
        <Field label="Cover URL">
          <Input value={cover} onChange={(event) => setCover(event.target.value)} placeholder="https://..." />
        </Field>
        {formError && <p className="rounded-xl bg-danger-soft px-3 py-2 text-sm font-medium text-rose-600 dark:text-rose-300">{formError}</p>}
      </ModalBody>
      <ModalFooter>
        <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="accent" size="sm" disabled={loading}>{loading ? "Saving..." : "Save changes"}</Button>
      </ModalFooter>
    </Modal>
  );
}

export function ScriptEditorModal({
  isOpen,
  onClose,
  initialData,
  onSave,
}: {
  isOpen: boolean;
  onClose: () => void;
  initialData: { ids: number[]; ideas: DetailRow[]; games: Game[]; theme?: VideoTheme | null };
  onSave: (data: Partial<ScriptProject>) => void;
}) {
  const [formData, setFormData] = useState<Partial<ScriptProject>>({
    title: "",
    content: "",
    description: "",
    hashtags: [],
    tags: [],
    publish_date: null,
    status: "Draft",
    assets: [],
  });
  const [activeTab, setActiveTab] = useState<"details" | "script" | "assets">("script");
  const { topics, loading: topicsLoading, error: topicsError, retry: retryTopics } = useProjectTopics(isOpen);
  const [orderedIdeas, setOrderedIdeas] = useState<DetailRow[]>([]);
  const [draggedIdeaId, setDraggedIdeaId] = useState<number | null>(null);
  const [dragOverIdeaId, setDragOverIdeaId] = useState<number | null>(null);
  const { success, error: notifyError } = useNotifications();

  const assetAnalysis = useMemo(() => analyzeAssetLinks(formData.assets || []), [formData.assets]);

  const findGameTitle = (idea: DetailRow) => {
    return initialData.games.find((candidate) => candidate.id === idea.game_id)?.title || idea.game?.title || "this game";
  };

  const ensurePeriod = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return trimmed;
    return /[.!?…]$/.test(trimmed) ? trimmed : `${trimmed}.`;
  };

  const smoothScriptDetail = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return trimmed;
    return /^(If|When|During|After|Before|At|Right|There|You|Most|But|And)\b/.test(trimmed)
      ? trimmed.charAt(0).toLowerCase() + trimmed.slice(1)
      : trimmed;
  };

  const buildScriptLine = (idea: DetailRow) => {
    const gameTitle = findGameTitle(idea);
    const rawDetail = (idea.description || idea.title || "").replace(/\s+/g, " ").replace(/^\[[^\]]+\]\s*/, "").trim();

    if (!rawDetail) return `In ${gameTitle}, ${smoothScriptDetail(idea.title)}`;
    if (/^in\s+/i.test(rawDetail)) return ensurePeriod(rawDetail);

    return ensurePeriod(`In ${gameTitle}, ${smoothScriptDetail(rawDetail)}`);
  };

  const buildDraftFromIdeas = (ideas: DetailRow[]) => {
    const titles = ideas.map((idea) => idea.title);
    const gameNames = Array.from(
      new Set(
        ideas
          .map((idea) => findGameTitle(idea))
          .filter(Boolean)
      )
    );
    const fullDescription = ideas.map((idea) => `• ${findGameTitle(idea)}: ${idea.title}\n${idea.description || ""}`).join("\n\n");
    const allAssets = ideas.flatMap(
      (idea, ideaIndex) => idea.footage?.map((footage) => ({
        url: footage.file_path,
        name: footage.title || footage.file_path.split("/").pop() || "Video",
        channel_name: footage.channel_name || null,
        idea_id: idea.id,
        idea_title: idea.title,
        game_title: findGameTitle(idea),
        idea_order: ideaIndex + 1,
      })) || []
    );

    const theme = initialData.theme ?? null;
    const themePrefix = theme ? `${theme.title}: ` : "Video Script: ";
    const themeDescription = theme ? `Topic: ${theme.title}${theme.hook ? `\nHook: ${theme.hook}` : ""}\n\n` : "";
    const themeTags = theme ? [theme.title] : [];
    const themeHashtag = theme ? [themeToHashtag(theme)] : [];
    const ideaBlocks = ideas.map(buildScriptLine).join("\n\n");
    const openingHook = theme?.hook?.trim() || "";

    return {
      title: `${themePrefix}${titles[0] || "Untitled"}${titles.length > 1 ? "..." : ""}`,
      topic: theme?.title || "",
      content: openingHook ? `${openingHook}\n\n${ideaBlocks}` : ideaBlocks,
      description: `${themeDescription}Video tổng hợp các chi tiết thú vị.\n\n${fullDescription}`,
      assets: allAssets,
      tags: Array.from(new Set([...themeTags, ...gameNames, "Shorts", "Gaming", "Game Facts"])),
      hashtags: Array.from(new Set(["#shorts", "#gaming", ...themeHashtag, ...gameNames.map((gameName) => `#${gameName.replace(/\s+/g, "").toLowerCase()}`)])),
    };
  };

  const copyWholeScript = async () => {
    const content = String(formData.content || "").trim();
    if (!content) {
      notifyError("There is no script content to copy.", "Nothing to copy");
      return;
    }
    try {
      await navigator.clipboard.writeText(content);
      success("The full script is ready on your clipboard.", "Script copied");
    } catch {
      notifyError("The browser could not copy the script. Please select the text manually.", "Copy failed");
    }
  };

  useEffect(() => {
    if (isOpen && initialData.ideas.length > 0) {
      setOrderedIdeas(initialData.ideas);
      setFormData({
        ...buildDraftFromIdeas(initialData.ideas),
        status: "Draft",
        publish_date: null,
      });
      setActiveTab("script");
      setDraggedIdeaId(null);
      setDragOverIdeaId(null);
    }
  }, [isOpen, initialData.ideas, initialData.games, initialData.theme]);

  const applyIdeaOrder = (nextIdeas: DetailRow[]) => {
    setOrderedIdeas(nextIdeas);
    const draft = buildDraftFromIdeas(nextIdeas);
    setFormData((current) => ({
      ...current,
      title: draft.title,
      content: draft.content,
      description: draft.description,
      assets: draft.assets,
      tags: draft.tags,
      hashtags: draft.hashtags,
    }));
  };

  const moveIdea = (sourceId: number, targetId: number) => {
    if (sourceId === targetId) return;

    const sourceIndex = orderedIdeas.findIndex((idea) => idea.id === sourceId);
    const targetIndex = orderedIdeas.findIndex((idea) => idea.id === targetId);
    if (sourceIndex < 0 || targetIndex < 0) return;

    const nextIdeas = [...orderedIdeas];
    const [movedIdea] = nextIdeas.splice(sourceIndex, 1);
    nextIdeas.splice(targetIndex, 0, movedIdea);
    applyIdeaOrder(nextIdeas);
  };

  const removeIdea = (ideaId: number) => {
    applyIdeaOrder(orderedIdeas.filter((idea) => idea.id !== ideaId));
  };

  return (
    <Modal open={isOpen} onClose={onClose} size="editor" zClass="z-[120]" className="rounded-[1.5rem] sm:rounded-3xl" labelledBy="script-editor-title">
        <div className="flex flex-col gap-3 border-b border-slate-100 bg-white px-4 py-4 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8 lg:py-5 dark:border-slate-800 dark:bg-slate-950">
          <div>
            <h2 id="script-editor-title" className="text-xl font-bold text-fg sm:text-2xl">Create Video Script</h2>
            <p className="mt-1 text-sm font-medium text-fg-3">Drafting from {orderedIdeas.length} ideas</p>
            <div className="mt-3 w-full sm:w-80">
              <ProjectTopicSelect label="Topic" value={getScriptTopicValue(formData)} topics={topics} loading={topicsLoading} onChange={(topic) => setFormData((current) => ({ ...current, topic }))} />
              {topicsError && <p role="alert" className="mt-2 text-xs text-rose-500">{topicsError} <button type="button" onClick={retryTopics} className="cursor-pointer font-bold underline">Retry</button></p>}
            </div>
          </div>
          <div className="flex flex-wrap gap-2 sm:gap-3">
            <button onClick={onClose} className="cursor-pointer rounded-xl px-4 py-2.5 text-sm font-medium text-slate-500 transition hover:bg-slate-100 sm:px-5 sm:py-3 dark:text-slate-300 dark:hover:bg-slate-800" type="button">Cancel</button>
            <button disabled={orderedIdeas.length === 0} onClick={() => { onSave(formData); onClose(); }} className="cursor-pointer rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white shadow-lg transition hover:bg-blue-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 sm:px-8 sm:py-3" type="button">Save Project</button>
          </div>
        </div>

        <div className="flex overflow-x-auto border-b border-slate-100 bg-slate-50 px-2 sm:px-6 lg:px-8 dark:border-slate-800 dark:bg-slate-900/60">
          {(["script", "details", "assets"] as const).map((tab) => (
            <button key={tab} onClick={() => setActiveTab(tab)} className={`shrink-0 cursor-pointer border-b-2 px-4 py-3 text-xs font-semibold uppercase tracking-wider transition sm:px-6 sm:py-4 sm:text-sm ${activeTab === tab ? "border-blue-600 text-blue-600 dark:text-blue-400" : "border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100"}`} type="button">
              {tab === "script" ? "Content" : tab === "details" ? "Metadata" : "Assets"}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto bg-slate-50/40 p-3 sm:p-5 dark:bg-slate-950 lg:p-8">
          {activeTab === "script" && (
            <div className="grid min-h-[420px] gap-4 lg:min-h-[560px] xl:grid-cols-[340px_minmax(0,1fr)] xl:gap-5">
              <aside className="flex min-h-0 max-h-[280px] flex-col rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4 lg:max-h-none lg:rounded-3xl dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-blue-500 dark:text-blue-300">Idea Order</p>
                    <p className="mt-1 text-xs font-medium text-slate-400 dark:text-slate-500">Drag to reorder. Remove one to delete its script and footage links.</p>
                  </div>
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-300">{orderedIdeas.length}</span>
                </div>

                <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
                  {orderedIdeas.length === 0 && (
                    <div className="rounded-2xl border border-dashed border-slate-200 p-6 text-center text-xs font-medium text-slate-400 dark:border-slate-700 dark:text-slate-500">No ideas left in this script.</div>
                  )}
                  {orderedIdeas.map((idea, index) => {
                    const isDragOver = dragOverIdeaId === idea.id && draggedIdeaId !== idea.id;
                    const channels = Array.from(new Set((idea.footage || []).map((item) => item.channel_name?.trim()).filter((channel): channel is string => Boolean(channel))));
                    return (
                      <div
                        key={idea.id}
                        draggable
                        onDragStart={(event) => {
                          setDraggedIdeaId(idea.id);
                          event.dataTransfer.effectAllowed = "move";
                          event.dataTransfer.setData("text/plain", String(idea.id));
                        }}
                        onDragOver={(event) => {
                          event.preventDefault();
                          event.dataTransfer.dropEffect = "move";
                          setDragOverIdeaId(idea.id);
                        }}
                        onDragLeave={() => setDragOverIdeaId((current) => current === idea.id ? null : current)}
                        onDrop={(event) => {
                          event.preventDefault();
                          const sourceId = Number(event.dataTransfer.getData("text/plain") || draggedIdeaId);
                          if (Number.isFinite(sourceId)) moveIdea(sourceId, idea.id);
                          setDraggedIdeaId(null);
                          setDragOverIdeaId(null);
                        }}
                        onDragEnd={() => {
                          setDraggedIdeaId(null);
                          setDragOverIdeaId(null);
                        }}
                        className={`group flex cursor-grab items-start gap-3 rounded-2xl border p-3 text-left shadow-sm transition active:cursor-grabbing ${isDragOver ? "border-blue-400 bg-blue-50 ring-2 ring-blue-100 dark:border-blue-500 dark:bg-blue-500/10 dark:ring-blue-500/20" : "border-slate-200 bg-slate-50 hover:border-slate-300 hover:bg-white dark:border-slate-800 dark:bg-slate-950 dark:hover:border-slate-700 dark:hover:bg-slate-900"}`}
                      >
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white text-xs font-medium text-slate-400 shadow-sm dark:bg-slate-800 dark:text-slate-300">{index + 1}</div>
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 items-center gap-2">
                            <p className="truncate text-sm font-semibold text-slate-800 dark:text-slate-100">{findGameTitle(idea)}</p>
                            <Bars3Icon className="h-4 w-4 shrink-0 text-slate-300 transition group-hover:text-slate-500 dark:text-slate-600 dark:group-hover:text-slate-300" />
                          </div>
                          <p className="mt-1 line-clamp-2 text-xs font-medium leading-5 text-slate-500 dark:text-slate-400">{idea.title}</p>
                          {channels.length > 0 && (
                            <div className="mt-2 flex min-w-0 items-center gap-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-300" title={channels.join(", ")}>
                              <VideoCameraIcon className="h-3.5 w-3.5 shrink-0" />
                              <span className="truncate">{channels[0]}</span>
                              {channels.length > 1 && <span className="shrink-0 text-slate-400 dark:text-slate-500">+{channels.length - 1}</span>}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          draggable={false}
                          onPointerDown={(event) => event.stopPropagation()}
                          onClick={(event) => { event.stopPropagation(); removeIdea(idea.id); }}
                          className="touch-target flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl text-slate-300 transition hover:bg-rose-50 hover:text-rose-500 dark:text-slate-600 dark:hover:bg-rose-500/10 dark:hover:text-rose-300"
                          title="Remove idea, script, and footage links"
                          aria-label={`Remove ${idea.title} from script`}
                        >
                          <TrashIcon className="h-4 w-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </aside>

              <div className="flex min-w-0 flex-col gap-3">
                <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-fg-4">Script Content</p>
                    <p className="mt-1 text-xs font-medium text-slate-400 dark:text-slate-500">Use Idea Order on the left to organize each section.</p>
                  </div>
                  <button
                    type="button"
                    onClick={copyWholeScript}
                    className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white pointer-coarse:min-h-11 shadow-sm transition hover:bg-black dark:bg-blue-600 dark:hover:bg-blue-700"
                  >
                    <DocumentDuplicateIcon className="h-4 w-4" /> Copy Script
                  </button>
                </div>

                <textarea
                  className="min-h-[420px] w-full flex-1 resize-none rounded-2xl border border-slate-200 bg-white p-5 font-sans text-base leading-7 text-slate-800 shadow-sm outline-none transition placeholder:text-slate-300 focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 sm:p-6 sm:text-[17px] sm:leading-8 lg:min-h-[500px] lg:rounded-3xl lg:p-8 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-600"
                  value={formData.content}
                  onChange={(event) => setFormData({ ...formData, content: event.target.value })}
                />
              </div>
            </div>
          )}

          {activeTab === "details" && (
            <div className="mx-auto max-w-5xl space-y-8">
              <div>
                <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-fg-4">Title</label>
                <input className="h-14 w-full rounded-2xl border border-slate-200 bg-white px-5 text-lg font-bold outline-none shadow-sm focus:border-blue-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100" value={formData.title} onChange={(event) => setFormData({ ...formData, title: event.target.value })} />
              </div>
              <div>
                <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-fg-4">Description</label>
                <textarea className="h-64 w-full rounded-2xl border border-slate-200 bg-white p-5 text-base leading-7 outline-none shadow-sm focus:border-blue-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100" value={formData.description} onChange={(event) => setFormData({ ...formData, description: event.target.value })} />
              </div>
              <div className="grid gap-6 sm:grid-cols-2 lg:gap-10">
                <div className="space-y-4">
                  <label className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-fg-4"><HashtagIcon className="h-4 w-4" /> Hashtags</label>
                  <div className="flex flex-wrap gap-2">
                    {formData.hashtags?.map((tag, index) => (
                      <span key={index} className="rounded-lg border border-blue-100 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-600 shadow-sm dark:border-blue-500/20 dark:bg-blue-500/10 dark:text-blue-300">{tag}</span>
                    ))}
                  </div>
                </div>
                <div className="space-y-4">
                  <label className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-fg-4"><TagIcon className="h-4 w-4" /> Tags</label>
                  <div className="flex flex-wrap gap-2">
                    {formData.tags?.map((tag, index) => (
                      <span key={index} className="rounded-lg border border-slate-200 bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-600 shadow-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">{tag}</span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === "assets" && (
            <div className="mx-auto max-w-5xl space-y-5">
              <div className="flex flex-col gap-3 px-1 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-fg-4">Selected Footage</label>
                  <p className="mt-1 text-xs font-medium text-slate-400 dark:text-slate-500">
                    {countClips((formData.assets || []).map((asset) => asset.url)).clips} clips · {assetAnalysis.uniqueLinkCount} source {assetAnalysis.uniqueLinkCount === 1 ? "video" : "videos"} to download
                  </p>
                </div>
                <button
                  onClick={() => navigator.clipboard.writeText(assetAnalysis.uniqueAssets.map((asset) => asset.url).filter(Boolean).join("\n"))}
                  className="inline-flex cursor-pointer items-center gap-2 self-start rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-700 transition hover:border-blue-300 hover:bg-blue-100 sm:self-auto dark:border-blue-500/25 dark:bg-blue-500/10 dark:text-blue-300 dark:hover:bg-blue-500/15"
                  type="button"
                  title="Copy each source video only once"
                >
                  <DocumentDuplicateIcon className="h-4 w-4" /> Copy Unique Links
                </button>
              </div>

              {assetAnalysis.repeatedLinkCount > 0 && (
                <div className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-slate-100/80 px-4 py-3.5 text-slate-700 shadow-sm dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200">
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-200 text-slate-500 dark:bg-slate-700 dark:text-slate-300">
                    <ExclamationTriangleIcon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">{assetAnalysis.repeatedLinkCount} duplicate {assetAnalysis.repeatedLinkCount === 1 ? "link" : "links"} detected</p>
                    <p className="mt-1 text-xs font-medium leading-5 text-slate-500 dark:text-slate-400">
                      {assetAnalysis.duplicateVideoCount} source {assetAnalysis.duplicateVideoCount === 1 ? "video appears" : "videos appear"} in more than one selected idea. Rows marked Duplicate point to the same video, even when the YouTube URL format is different.
                    </p>
                  </div>
                </div>
              )}

              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm divide-y divide-slate-100 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                {(formData.assets || []).length > 0 ? (
                  formData.assets?.map((asset, index) => {
                    const duplicate = assetAnalysis.duplicateMeta.get(index);
                    const isRepeated = duplicate && !duplicate.isPrimary;
                    const displayNumber = assetAnalysis.uniqueOrdinalByIndex.get(index);

                    return (
                      <div
                        key={`${asset.url}-${index}`}
                        className={`group flex items-center gap-3 p-4 transition sm:gap-5 sm:p-5 ${isRepeated ? "bg-slate-100/70 hover:bg-slate-100 dark:bg-slate-800/55 dark:hover:bg-slate-800/80" : "hover:bg-slate-50 dark:hover:bg-slate-800/60"}`}
                      >
                        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-xs font-semibold transition ${isRepeated ? "bg-slate-200 text-slate-500 dark:bg-slate-700 dark:text-slate-300" : "bg-slate-100 text-slate-400 group-hover:bg-blue-100 group-hover:text-blue-500 dark:bg-slate-800 dark:text-slate-500 dark:group-hover:bg-blue-500/15 dark:group-hover:text-blue-300"}`}>
                          {isRepeated ? <LinkIcon className="h-4 w-4" /> : `#${displayNumber ?? ""}`}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <p className="min-w-0 truncate text-sm font-bold text-slate-700 sm:text-base dark:text-slate-100">{asset.name}</p>
                            {asset.channel_name && (
                              <span className="shrink-0 rounded-full border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 dark:border-rose-500/25 dark:bg-rose-500/10 dark:text-rose-300">
                                {asset.channel_name}
                              </span>
                            )}
                            {duplicate && (
                              <span className={`shrink-0 rounded-full px-2 py-1 text-[11px] font-semibold uppercase tracking-wide ${isRepeated ? "bg-slate-500 text-white dark:bg-slate-600" : "border border-slate-300 bg-slate-100 text-slate-600 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300"}`}>
                                {isRepeated ? "Duplicate" : `Same source ×${duplicate.total}`}
                              </span>
                            )}
                          </div>
                          <p className="mt-1 truncate font-sans text-xs text-fg-4">{asset.url}</p>
                        </div>
                        <a href={asset.url} target="_blank" rel="noopener noreferrer" className="shrink-0 cursor-pointer rounded-xl bg-slate-100 p-3 text-slate-400 shadow-sm transition hover:bg-blue-600 hover:text-white dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-blue-600 dark:hover:text-white" title="Open source video">
                          <VideoCameraIcon className="h-5 w-5" />
                        </a>
                      </div>
                    );
                  })
                ) : (
                  <div className="p-16 text-center text-base italic text-fg-4">No assets linked to these ideas.</div>
                )}
              </div>
            </div>
          )}
        </div>
    </Modal>
  );
}

export function IdeaItem({
  r,
  game,
  isSelectMode,
  isSelected,
  onToggleSelect,
  onTogglePin,
  onToggleRecord,
  onEditCollections,
  onAddToProject,
  onDelete,
  mission,
  usage,
  onEditGame,
  onQuickView,
  onRemoveFromGroup,
  groupName,
  removingFromGroup = false,
  priority = false,
}: {
  r: DetailRow;
  game?: Game;
  isSelectMode: boolean;
  isSelected: boolean;
  onToggleSelect: (idea: DetailRow) => void;
  onTogglePin: (id: number, current: boolean) => void;
  /** Add to / take off the Recording List. */
  onToggleRecord?: (idea: DetailRow) => void;
  /** Opens the collection picker for this idea. */
  onEditCollections?: (idea: DetailRow) => void;
  /** Opens "Add to Script Project" for this idea. */
  onAddToProject?: (idea: DetailRow) => void;
  /** Delete the idea (asks first). */
  onDelete?: (idea: DetailRow) => void;
  /** Story mission the fact happens in, shown next to the game name. */
  mission?: { position: number; name: string } | null;
  /** How many videos already use this idea. */
  usage?: { total: number; published: number; short: number; long: number } | null;
  onEditGame: (game: Game) => void;
  onQuickView: (idea: DetailRow) => void;
  onRemoveFromGroup?: (idea: DetailRow) => void;
  groupName?: string;
  removingFromGroup?: boolean;
  /** Cards in the first visible row load their cover immediately. */
  priority?: boolean;
}) {
  const ideaGroups = r.groups ?? [];
  const channelNames = [...new Set((r.footage ?? []).map((item) => item.channel_name?.trim()).filter(Boolean) as string[])];
  const primaryGroup = ideaGroups[0];
  const primaryChannel = channelNames[0];

  return (
    <li onClick={() => isSelectMode && onToggleSelect(r)} className={`group relative h-56 w-full overflow-hidden rounded-2xl border bg-slate-900 sm:h-64 shadow-sm transition-shadow duration-150 ${isSelectMode ? "cursor-pointer active:scale-[0.99]" : "hover:shadow-xl"} ${isSelected ? "border-blue-500 ring-2 ring-blue-500 ring-offset-2 ring-offset-background" : "border-line"}`}>
      <div className={`absolute inset-0 transition-opacity duration-150 ${isSelectMode ? "" : "group-hover:opacity-75"}`}>
        <CoverBackdrop src={game?.cover_url} alt="" imageClassName="opacity-60" priority={priority} />
      </div>
      <div className={`absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-900/60 to-transparent ${isSelected ? "opacity-90 bg-blue-900/20" : ""}`} />
      {/* Usage sits apart from the tags: a solid corner label plus an edge stripe, so used ideas stand out at a glance.
          Shorts (amber) and Long videos (violet) are counted separately: an idea used in a Short is still fresh for a Long video. */}
      {usage && usage.total > 0 && (
        <span aria-hidden="true" className={`pointer-events-none absolute inset-y-0 left-0 z-20 w-1.5 ${usage.short > 0 && usage.long > 0 ? "bg-gradient-to-b from-violet-500 to-amber-400" : usage.long > 0 ? "bg-violet-500" : "bg-amber-400"}`} />
      )}
      {usage && (usage.total > 0 || isSelectMode) && (
        <span
          className={`pointer-events-none absolute top-3.5 z-30 inline-flex h-7 items-stretch overflow-hidden rounded-lg text-[11px] font-black uppercase tracking-wide tabular-nums shadow-lg shadow-black/40 ${isSelectMode || onRemoveFromGroup ? "left-16" : "left-4"}`}
          title={usage.total === 0 ? "Not used in any video yet" : [usage.short ? `In ${usage.short} Short Project${usage.short === 1 ? "" : "s"}` : "", usage.long ? `In ${usage.long} Long Project${usage.long === 1 ? "" : "s"}` : "", usage.published ? `${usage.published} published` : ""].filter(Boolean).join(" · ")}
        >
          {usage.total === 0 ? (
            <span className="inline-flex items-center gap-1 bg-emerald-500 px-2 text-white"><SparklesIcon className="h-3.5 w-3.5" aria-hidden="true" /> New</span>
          ) : (
            <>
              {usage.short > 0 && <span className="inline-flex items-center gap-1 bg-amber-400 px-2 text-slate-950"><FilmIcon className="h-3.5 w-3.5" aria-hidden="true" /> Short {usage.short}×</span>}
              {usage.long > 0 && <span className="inline-flex items-center gap-1 bg-violet-600 px-2 text-white"><FilmIcon className="h-3.5 w-3.5" aria-hidden="true" /> Long {usage.long}×</span>}
              {usage.published > 0 && <span className="inline-flex items-center bg-emerald-500 px-2 text-white">{usage.published} published</span>}
            </>
          )}
        </span>
      )}
      {isSelectMode && (
        <>
          <button
            onClick={(event) => { event.stopPropagation(); onQuickView(r); }}
            className="touch-target absolute left-3 top-3 z-30 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/20 bg-black/35 text-white shadow-lg backdrop-blur-md transition hover:bg-emerald-500 hover:border-emerald-400 active:scale-95"
            title="Preview idea"
            aria-label={`Preview idea: ${r.title}`}
            type="button"
          >
            <EyeIcon className="h-4 w-4" />
          </button>
          <div className="absolute top-3 right-3 z-30">
            <div className={`flex h-7 w-7 items-center justify-center rounded-full border-2 transition-all ${isSelected ? "border-blue-500 bg-blue-500 text-white shadow-lg shadow-blue-500/30" : "border-white/60 bg-black/25 backdrop-blur-md"}`}>
              {isSelected && <CheckIcon className="h-4 w-4 stroke-[3]" />}
            </div>
          </div>
        </>
      )}
      {onRemoveFromGroup && (
        <button
          type="button"
          disabled={removingFromGroup}
          onClick={(event) => { event.stopPropagation(); onRemoveFromGroup(r); }}
          aria-label={`Remove ${r.title} from ${groupName || "this collection"}`}
          title={`Remove from ${groupName || "this collection"}. The idea stays in All Ideas.`}
          aria-busy={removingFromGroup}
          className={`absolute top-3 z-30 inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl border border-white/25 bg-slate-950/70 text-white shadow-sm backdrop-blur transition hover:border-rose-300 hover:bg-rose-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:cursor-wait disabled:opacity-60 ${isSelectMode ? "left-16" : "left-3"}`}
        >
          <XMarkIcon className="h-4 w-4 shrink-0" />
        </button>
      )}
      {/* The right padding keeps the game name, title and chips clear of the action column. */}
      <div className={`absolute inset-0 flex flex-col justify-end p-5 ${isSelectMode ? "" : "pr-[3.25rem]"}`}>
        <div className="z-10">
          <div className="relative z-20 mb-1 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-white/65">
            <span className={`truncate ${mission ? "max-w-[45%]" : "max-w-[80%]"}`}>{game?.title}</span>
            {mission && (
              <span className="inline-flex min-w-0 items-center gap-1 rounded-md bg-gradient-to-r from-pink-500/90 to-orange-400/90 px-1.5 py-px normal-case tracking-normal text-white" title={`Mission ${mission.position}: ${mission.name}`}>
                <span className="font-black">M{mission.position}</span>
                <span className="truncate font-semibold">{mission.name}</span>
              </span>
            )}
            {!isSelectMode && game && (
              <button onClick={(event) => { event.stopPropagation(); onEditGame(game); }} className="touch-reveal -my-2 cursor-pointer rounded-lg p-1 text-white/60 opacity-0 transition-opacity hover:bg-white/20 hover:text-white group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:p-2.5" type="button" aria-label={`Edit ${game.title}`} title="Edit game info">
                <PencilSquareIcon className="h-3 w-3" />
              </button>
            )}
          </div>
          <h3 className="mb-2 line-clamp-2 text-base font-bold leading-snug text-white">{r.title}</h3>
          {(primaryGroup || primaryChannel) && (
            <div className="mb-2 flex min-w-0 items-center gap-1.5 overflow-hidden">
              {primaryGroup && (onEditCollections && !isSelectMode ? (
                <button
                  type="button"
                  onClick={(event) => { event.stopPropagation(); event.preventDefault(); onEditCollections(r); }}
                  className="relative z-20 inline-flex min-w-0 max-w-[55%] cursor-pointer items-center gap-1 rounded-md border border-white/10 bg-white/10 px-1.5 py-1 text-[11px] font-medium text-white/85 backdrop-blur-sm transition hover:border-sky-300/60 hover:bg-sky-500/30"
                  title={`${ideaGroups.map((group) => group.name).join(", ")} (click to change)`}
                >
                  <FolderIcon className="h-3 w-3 shrink-0 text-sky-300" />
                  <span className="truncate">{primaryGroup.name}</span>
                  {ideaGroups.length > 1 && <span className="shrink-0 text-white/55">+{ideaGroups.length - 1}</span>}
                </button>
              ) : (
                <span className="inline-flex min-w-0 max-w-[55%] items-center gap-1 rounded-md border border-white/10 bg-white/10 px-1.5 py-1 text-[11px] font-medium text-white/85 backdrop-blur-sm" title={ideaGroups.map((group) => group.name).join(", ")}>
                  <FolderIcon className="h-3 w-3 shrink-0 text-sky-300" />
                  <span className="truncate">{primaryGroup.name}</span>
                  {ideaGroups.length > 1 && <span className="shrink-0 text-white/55">+{ideaGroups.length - 1}</span>}
                </span>
              ))}
              {primaryChannel && (
                <span className="inline-flex min-w-0 max-w-[55%] items-center gap-1 rounded-md border border-white/10 bg-black/20 px-1.5 py-1 text-[11px] font-medium text-white/75 backdrop-blur-sm" title={channelNames.join(", ")}>
                  <VideoCameraIcon className="h-3 w-3 shrink-0 text-rose-300" />
                  <span className="truncate">{primaryChannel}</span>
                  {channelNames.length > 1 && <span className="shrink-0 text-white/45">+{channelNames.length - 1}</span>}
                </span>
              )}
            </div>
          )}
          {/* Each badge stays on one line; the row wraps instead of squeezing them. */}
          <div className="flex flex-wrap items-center gap-1.5 [&>*]:shrink-0 [&>*]:whitespace-nowrap">
            <TypePill typeKey={r.detail_type} />
            {r.pinned && <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300"><StarSolidIcon className="h-3 w-3" aria-hidden="true" /> Pinned</span>}
            {r.capture_status && CAPTURE_META[r.capture_status] && (
              <span className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold backdrop-blur-md ${CAPTURE_META[r.capture_status].onDark}`}>
                <VideoCameraIcon className="h-3 w-3" aria-hidden="true" /> {CAPTURE_META[r.capture_status].short}
              </span>
            )}
          </div>
        </div>
      </div>
      {/* Up to six actions; on touch screens the gaps tighten so they all fit inside the card. */}
      {!isSelectMode && (
        <div className="touch-reveal absolute top-3 right-3 z-20 flex flex-col gap-2 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:top-2 pointer-coarse:gap-1">
          <button onClick={(event) => { event.stopPropagation(); onTogglePin(r.id, !!r.pinned); }} className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-full shadow-lg backdrop-blur-md transition-colors duration-150 ${r.pinned ? "bg-amber-400 text-white" : "bg-white/10 text-white hover:bg-white/20"}`} type="button" aria-pressed={!!r.pinned} aria-label={r.pinned ? `Unpin ${r.title}` : `Pin ${r.title}`} title={r.pinned ? "Unpin" : "Pin"}>
            {r.pinned ? <StarSolidIcon className="h-4 w-4" /> : <StarIcon className="h-4 w-4" />}
          </button>
          {onToggleRecord && (
            <button onClick={(event) => { event.stopPropagation(); onToggleRecord(r); }} className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-full shadow-lg backdrop-blur-md transition-colors duration-150 ${r.capture_status ? "bg-rose-500 text-white" : "bg-white/10 text-white hover:bg-white/20"}`} type="button" aria-pressed={Boolean(r.capture_status)} aria-label={r.capture_status ? `Remove ${r.title} from the Recording List` : `Record ${r.title} myself`} title={r.capture_status ? "On your Recording List (click to remove)" : "Record myself"}>
              <VideoCameraIcon className="h-4 w-4" />
            </button>
          )}
          {onAddToProject && (
            <button onClick={(event) => { event.stopPropagation(); event.preventDefault(); onAddToProject(r); }} className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-white/10 text-white shadow-lg backdrop-blur-md transition-colors duration-150 hover:bg-blue-600" type="button" aria-label={`Add ${r.title} to a project`} title="Add to a Short or Long Project">
              <DocumentPlusIcon className="h-4 w-4" />
            </button>
          )}
          {onEditCollections && (
            <button onClick={(event) => { event.stopPropagation(); event.preventDefault(); onEditCollections(r); }} className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-full shadow-lg backdrop-blur-md transition-colors duration-150 ${ideaGroups.length ? "bg-sky-500 text-white" : "bg-white/10 text-white hover:bg-white/20"}`} type="button" aria-label={`Collections for ${r.title}`} title={ideaGroups.length ? `In ${ideaGroups.map((group) => group.name).join(", ")} (click to change)` : "Add to a collection"}>
              <FolderPlusIcon className="h-4 w-4" />
            </button>
          )}
          <button onClick={(event) => { event.stopPropagation(); onQuickView(r); }} className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-white/10 text-white shadow-lg backdrop-blur-md transition-colors duration-150 hover:bg-emerald-500" title="Quick preview" aria-label={`Quick preview: ${r.title}`} type="button">
            <EyeIcon className="h-4 w-4" />
          </button>
          {onDelete && (
            <button onClick={(event) => { event.stopPropagation(); event.preventDefault(); onDelete(r); }} className="mt-1 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-white/10 text-white shadow-lg backdrop-blur-md transition-colors duration-150 hover:bg-rose-600 pointer-coarse:mt-0" type="button" aria-label={`Delete ${r.title}`} title="Delete idea">
              <TrashIcon className="h-4 w-4" />
            </button>
          )}
        </div>
      )}
      <Link href={`/idea/${r.id}`} onClick={() => rememberIdeaPreview({ ...r, game: game ?? r.game ?? null })} className={`absolute inset-0 z-0 ${isSelectMode ? "hidden" : ""}`} aria-label={`Open idea detail: ${r.title}`} />
    </li>
  );
}
