"use client";

import Link from "next/link";
import { CoverImage, warmCoverImages } from "@/components/CoverImage";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { fetchAllRows } from "@/lib/fetchAllRows";
import { parseIdeaId } from "@/lib/ideaSearch";
import { readLibraryView, shuffleIds, writeLibraryView, type LibraryView } from "@/lib/libraryView";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import { ACTIVE_VIDEO_THEME_STORAGE_KEY, DEFAULT_VIDEO_THEMES, VIDEO_THEMES_STORAGE_KEY, VIDEO_TOPICS_TABLE, getVideoThemeById, makeVideoThemeId, normalizeVideoTheme, parseVideoThemes, rowToVideoTheme, videoThemeToRow } from "@/lib/videoThemes";
import type { VideoTheme } from "@/lib/videoThemes";
import { PlayCircleIcon, StarIcon as StarSolidIcon } from "@heroicons/react/24/solid";
import { AdjustmentsHorizontalIcon, ArrowDownIcon, BuildingOffice2Icon, ArrowPathIcon, ArrowUpIcon, CalendarDaysIcon, CheckCircleIcon, CheckIcon, ChevronDoubleLeftIcon, ChevronDoubleRightIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, FilmIcon, FlagIcon, FolderIcon, FolderPlusIcon, MagnifyingGlassIcon, PencilSquareIcon, PlusIcon, PuzzlePieceIcon, Squares2X2Icon, TrashIcon, VideoCameraIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { captureStatusPatch, isMissingRecordingColumns, RECORDING_SETUP_MESSAGE } from "@/lib/recording";
import { buildUsageIndex, linkIdeasToScript, loadUsage, useIdeaUsage } from "@/lib/ideaUsage";
import { loadMissions, missionsForGame, type Mission } from "@/lib/missions";
import { MissionSelect, SetMissionModal } from "@/components/MissionModals";
import { getGameStudio } from "@/lib/studios";
import { AppSidebar } from "@/components/AppSidebar";
import { AppPageHeader, appPageMainClass, appPageRootClass } from "@/components/AppPage";
import { GameEditorModal, IdeaItem, QuickViewModal, ScriptEditorModal } from "@/components/IdeaCards";
import { AddIdeasToProjectModal } from "@/components/AddIdeasToProjectModal";
import { CollectionPicker, type CollectionChange } from "@/components/CollectionPicker";
import { AddToScriptModal } from "@/components/AddToScriptModal";
import { useNotifications } from "@/components/NotificationCenter";
import { Button } from "@/components/ui/Button";
import { Dropdown, menuItemClass, menuPanelClass, pillTriggerClass, type DropdownOption } from "@/components/ui/Dropdown";
import { Field, FieldLabel, Input, Textarea } from "@/components/ui/Field";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "@/components/ui/Modal";
import { useDismiss } from "@/components/ui/useDismiss";
import { useHorizontalScroll } from "@/components/ui/useHorizontalScroll";
import { TYPE_CONFIG } from "@/lib/detailTypes";
import { getTopicVisual } from "@/lib/topicVisuals";
import type { DetailRow, FootageItem, Game, Group, ScriptProject } from "@/types/gamekb";
import { fetchYoutubeMetadata, isYoutubeUrl } from "@/lib/youtube";

/* ================= CONFIG ================= */

const GTA6_TITLE = /^(gta|grand theft auto)\s*(vi|6)\b/i;
const ITEMS_PER_PAGE = 24;
/** How long a loaded page may be reused before it is fetched again. */
const PAGE_CACHE_TTL_MS = 2 * 60 * 1000;

type IdeasPageResult =
  | { kind: "ok"; rows: DetailRow[]; total: number; groupId: number | "" }
  | { kind: "redirect"; page: number; total: number }
  | { kind: "empty" };
const TOPIC_DB_MIGRATION_STORAGE_KEY = "gamekb-video-themes-db-migrated";

function applyIdeaTextSearch(query: any, rawTerm: string, games: Game[]) {
  const term = rawTerm.trim().replace(/[(),]/g, " ").replace(/\s+/g, " ");
  if (!term) return query;

  const byId = parseIdeaId(term);
  if (byId?.only) return query.eq("id", byId.id);

  const pattern = `%${term}%`;
  const matchingGameIds = games
    .filter((game) => game.title.toLowerCase().includes(term.toLowerCase()))
    .map((game) => game.id);
  const filters = [`title.ilike.${pattern}`, `description.ilike.${pattern}`];
  if (byId) filters.push(`id.eq.${byId.id}`);
  if (matchingGameIds.length > 0) filters.push(`game_id.in.(${matchingGameIds.join(",")})`);

  return query.or(filters.join(","));
}

/* ================= COMPONENTS ================= */

function GameThumb({ src, size = "sm" }: { src?: string | null; size?: "sm" | "md" }) {
  const box = size === "sm" ? "h-7 w-7 rounded-full" : "h-9 w-9 rounded-lg";
  return (
    <span className={`relative flex shrink-0 items-center justify-center overflow-hidden bg-surface-sunken text-fg-4 ring-1 ring-black/5 dark:ring-white/10 ${box}`}>
      {src ? (
        <CoverImage src={src} sizes={size === "sm" ? "28px" : "36px"} />
      ) : (
        <PuzzlePieceIcon className="h-4 w-4" aria-hidden="true" />
      )}
    </span>
  );
}

function ComboBox({
  placeholder,
  items,
  selectedId,
  onChange,
}: {
  placeholder: string;
  items: { id: number; name: string; coverUrl?: string | null }[];
  selectedId: number | "";
  onChange: (id: number | "") => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const boxRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(boxRef, open, close);
  const selected = items.find((item) => item.id === selectedId);
  const filtered = items
    .filter((item) => item.name.toLowerCase().includes(query.trim().toLowerCase()))
    .slice(0, 50);

  const choose = (id: number | "") => {
    onChange(id);
    setOpen(false);
    setQuery("");
  };

  return (
    <div ref={boxRef} className={`relative w-full ${open ? "z-[130]" : ""}`}>
      <button
        type="button"
        className={`${pillTriggerClass(Boolean(selected))} pl-1.5`}
        onClick={() => setOpen((current) => !current)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Filter by game"
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <GameThumb src={selected?.coverUrl} />
          <span className={`truncate ${selected ? "" : "text-fg-4"}`}>{selected?.name || placeholder}</span>
        </span>
        <ChevronDownIcon className={`h-4 w-4 shrink-0 transition ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className={`${menuPanelClass} min-w-[260px] p-2`}>
          <label className="relative block">
            <MagnifyingGlassIcon className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-4" />
            <input
              className="h-10 w-full rounded-xl border border-line bg-surface-muted pl-9 pr-3 text-sm font-medium text-fg outline-none placeholder:text-fg-4 focus:border-blue-400"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && filtered[0]) choose(filtered[0].id);
              }}
              autoFocus
              placeholder="Search games..."
              aria-label="Search games"
            />
          </label>
          <div className="mt-2 max-h-72 space-y-0.5 overflow-auto" role="listbox" aria-label="Games">
            <button type="button" role="option" aria-selected={selectedId === ""} className={menuItemClass(selectedId === "")} onClick={() => choose("")}>
              <span className="flex items-center gap-3">
                <GameThumb size="md" />
                All games
              </span>
              {selectedId === "" && <CheckIcon className="h-4 w-4" />}
            </button>
            {filtered.map((item) => {
              const active = item.id === selectedId;
              return (
                <button key={item.id} type="button" role="option" aria-selected={active} className={`${menuItemClass(active)} h-auto py-1.5`} onClick={() => choose(item.id)}>
                  <span className="flex min-w-0 items-center gap-3">
                    <GameThumb src={item.coverUrl} size="md" />
                    <span className="truncate">{item.name}</span>
                  </span>
                  {active && <CheckIcon className="h-4 w-4 shrink-0" />}
                </button>
              );
            })}
            {filtered.length === 0 && (
              <div className="px-3 py-5 text-center text-sm font-medium text-fg-4">No games found.</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

const TYPE_FILTER_OPTIONS: DropdownOption<string>[] = [
  { value: "", label: "All types", Icon: Squares2X2Icon },
  ...["small_detail", "easter_egg", "npc_reaction", "physics", "troll", "punish"].map((key) => ({
    value: key,
    label: TYPE_CONFIG[key].shortLabel,
    Icon: TYPE_CONFIG[key].Icon,
  })),
];

type UsageFilter = "" | "unused" | "used" | "short" | "long" | "no_long" | "published";

const USAGE_FILTER_OPTIONS: DropdownOption<UsageFilter>[] = [
  { value: "", label: "Any usage", Icon: FilmIcon },
  { value: "unused", label: "Not used yet" },
  { value: "used", label: "Used in a video" },
  { value: "short", label: "Used in a Short" },
  { value: "long", label: "Used in a Long video" },
  { value: "no_long", label: "Not in a Long video yet" },
  { value: "published", label: "In a published video" },
];

function UsageFilterDropdown({ value, onChange }: { value: UsageFilter; onChange: (value: UsageFilter) => void }) {
  return <Dropdown value={value} options={USAGE_FILTER_OPTIONS} onChange={onChange} heading="Usage" ariaLabel="Filter by usage" />;
}

const NO_STUDIO = "__none__";

function StudioFilterDropdown({ value, games, onChange }: { value: string; games: Game[]; onChange: (value: string) => void }) {
  const counts = new Map<string, number>();
  let unknown = 0;
  for (const game of games) {
    const studio = getGameStudio(game);
    if (studio) counts.set(studio, (counts.get(studio) ?? 0) + 1);
    else unknown += 1;
  }
  const options: DropdownOption<string>[] = [
    { value: "", label: "All studios", Icon: BuildingOffice2Icon },
    ...Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([name, count]) => ({ value: name, label: `${name} · ${count} game${count === 1 ? "" : "s"}` })),
    ...(unknown ? [{ value: NO_STUDIO, label: `No studio set · ${unknown}` }] : []),
  ];
  return <Dropdown value={value} options={options} onChange={onChange} heading="Studio" ariaLabel="Filter by studio" />;
}

function TypeFilterDropdown({ value, onChange }: { value: string | ""; onChange: (value: string | "") => void }) {
  return <Dropdown value={value} options={TYPE_FILTER_OPTIONS} onChange={onChange} heading="Type" ariaLabel="Filter by type" />;
}

function YearFilterDropdown({ value, years, onChange }: { value: number | "" | "unknown"; years: number[]; onChange: (value: number | "" | "unknown") => void }) {
  const options: DropdownOption<number | "" | "unknown">[] = [
    { value: "", label: "All years", Icon: CalendarDaysIcon },
    ...years.map((year) => ({ value: year, label: String(year) })),
    { value: "unknown", label: "Unknown year" },
  ];
  return <Dropdown value={value} options={options} onChange={onChange} heading="Release year" ariaLabel="Filter by release year" />;
}

type TopicDraft = {
  id?: string;
  title: string;
  hook: string;
};

const EMPTY_TOPIC_DRAFT: TopicDraft = {
  title: "",
  hook: "",
};

function VideoThemeBoard({
  value,
  themes,
  onChange,
  onCreate,
  onUpdate,
  onDelete,
  onReorder,
}: {
  value: string | "";
  themes: VideoTheme[];
  onChange: (value: string | "") => void;
  onCreate: (theme: VideoTheme) => void | Promise<void>;
  onUpdate: (theme: VideoTheme) => void | Promise<void>;
  onDelete: (id: string) => void | Promise<void>;
  onReorder: (themes: VideoTheme[]) => void | Promise<void>;
}) {
  const selectedTheme = getVideoThemeById(themes, value);
  const { confirm } = useNotifications();
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState<TopicDraft>(EMPTY_TOPIC_DRAFT);
  const [draggedTopicId, setDraggedTopicId] = useState<string | null>(null);
  const [dragOverTopicId, setDragOverTopicId] = useState<string | null>(null);
  const topicStripRef = useRef<HTMLDivElement>(null);
  const topicScroll = useHorizontalScroll(topicStripRef);

  const openCreate = () => {
    setDraft(EMPTY_TOPIC_DRAFT);
    setIsEditing(true);
  };

  const openEdit = (theme: VideoTheme) => {
    setDraft({
      id: theme.id,
      title: theme.title,
      hook: theme.hook,
    });
    setIsEditing(true);
  };

  const closeEditor = () => {
    setDraft(EMPTY_TOPIC_DRAFT);
    setIsEditing(false);
  };

  const saveTopic = (event?: FormEvent) => {
    event?.preventDefault();
    if (!draft.title.trim()) return;

    const theme = normalizeVideoTheme({
      id: draft.id ?? makeVideoThemeId(draft.title),
      title: draft.title,
      hook: draft.hook,
    });

    if (draft.id) onUpdate(theme);
    else onCreate(theme);

    closeEditor();
  };

  const removeTopic = async (theme: VideoTheme) => {
    const shouldDelete = await confirm({
      kind: "warning",
      title: "Delete topic?",
      message: `Delete topic "${theme.title}"?`,
      confirmText: "Delete",
    });
    if (!shouldDelete) return;
    onDelete(theme.id);
  };

  const reorderTopics = (sourceId: string, targetId: string) => {
    if (sourceId === targetId) return;

    const sourceIndex = themes.findIndex((theme) => theme.id === sourceId);
    const targetIndex = themes.findIndex((theme) => theme.id === targetId);
    if (sourceIndex < 0 || targetIndex < 0) return;

    const nextThemes = [...themes];
    const [movedTheme] = nextThemes.splice(sourceIndex, 1);
    nextThemes.splice(targetIndex, 0, movedTheme);
    onReorder(nextThemes);
  };

  const selectedVisual = selectedTheme ? getTopicVisual(selectedTheme.id, themes.indexOf(selectedTheme)) : null;

  return (
    <section className="rounded-3xl border border-line bg-surface p-3 shadow-sm sm:p-4" aria-label="Video topic">
      <div className="flex items-center gap-3">
        <p className="hidden shrink-0 pl-1 text-[11px] font-semibold uppercase tracking-wider text-fg-4 sm:block">Topic</p>

        {themes.length === 0 ? (
          <p className="min-w-0 flex-1 text-sm font-medium text-fg-4">No topics yet. Add one to start planning.</p>
        ) : (
          <div className="relative flex min-w-0 flex-1 items-center">
          {topicScroll.canScrollLeft && (
            <button
              type="button"
              onClick={() => topicScroll.scrollByPage(-1)}
              className="topic-strip-arrow left-0"
              aria-label="Scroll topics left"
              title="Previous topics"
            >
              <ChevronLeftIcon className="h-4 w-4" />
            </button>
          )}
          <div
            ref={topicStripRef}
            onDragOver={topicScroll.onDragOverEdge}
            className={`topic-strip -my-1 flex min-w-0 flex-1 gap-2 overflow-x-auto py-1 ${topicScroll.canScrollLeft ? "fade-start" : ""} ${topicScroll.canScrollRight ? "fade-end" : ""}`}
          >
            {themes.map((theme, index) => {
              const active = value === theme.id;
              const visual = getTopicVisual(theme.id, index);
              return (
                <button
                  key={theme.id}
                  type="button"
                  draggable
                  onClick={() => onChange(theme.id)}
                  onDragStart={(event) => {
                    setDraggedTopicId(theme.id);
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData("text/plain", theme.id);
                  }}
                  onDragOver={(event) => {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                    setDragOverTopicId(theme.id);
                  }}
                  onDragLeave={() => setDragOverTopicId((current) => (current === theme.id ? null : current))}
                  onDrop={(event) => {
                    event.preventDefault();
                    const sourceId = event.dataTransfer.getData("text/plain") || draggedTopicId;
                    if (sourceId) reorderTopics(sourceId, theme.id);
                    setDraggedTopicId(null);
                    setDragOverTopicId(null);
                  }}
                  onDragEnd={() => {
                    setDraggedTopicId(null);
                    setDragOverTopicId(null);
                  }}
                  className={`flex h-10 shrink-0 cursor-pointer items-center gap-2 rounded-full border py-1 pl-1 pr-3.5 text-sm font-semibold transition active:scale-[0.98] ${
                    active
                      ? "border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-950"
                      : "border-line bg-surface text-fg-2 hover:border-line-strong hover:bg-surface-hover"
                  } ${
                    draggedTopicId === theme.id
                      ? "opacity-50"
                      : dragOverTopicId === theme.id
                        ? "border-blue-400 ring-2 ring-blue-200 dark:ring-blue-500/30"
                        : ""
                  }`}
                  title={`${theme.hook || theme.title}\nDrag to reorder.`}
                  aria-pressed={active}
                >
                  <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ring-1 ${visual.softClass}`}>
                    <visual.Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="max-w-[14rem] truncate">{theme.title}</span>
                </button>
              );
            })}
          </div>
          {topicScroll.canScrollRight && (
            <button
              type="button"
              onClick={() => topicScroll.scrollByPage(1)}
              className="topic-strip-arrow right-0"
              aria-label="Scroll topics right"
              title="More topics"
            >
              <ChevronRightIcon className="h-4 w-4" />
            </button>
          )}
          </div>
        )}

        <button
          type="button"
          onClick={openCreate}
          className="flex h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-dashed border-line-strong px-3 text-sm font-medium text-fg-3 transition hover:border-blue-400 hover:bg-accent-soft hover:text-accent"
          aria-label="Add topic"
          title="Add topic"
        >
          <PlusIcon className="h-4 w-4" />
          <span className="hidden sm:inline">Topic</span>
        </button>
      </div>

      {selectedTheme && selectedVisual && (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-surface-muted px-3 py-2.5 animate-in fade-in duration-150">
          <selectedVisual.Icon className="h-4 w-4 shrink-0 text-fg-4" aria-hidden="true" />
          <p className="min-w-0 flex-1 text-sm text-fg-2">
            <span className="font-semibold text-fg">Hook: </span>
            {selectedTheme.hook || <span className="text-fg-4">No opening hook yet. Add one so the script starts strong.</span>}
          </p>
          <div className="flex shrink-0 items-center gap-1">
            <Button variant="ghost" size="sm" onClick={() => openEdit(selectedTheme)} aria-label={`Edit ${selectedTheme.title}`} className="pointer-coarse:h-11">
              <PencilSquareIcon className="h-4 w-4" /> Edit
            </Button>
            <Button variant="danger" size="icon-sm" onClick={() => void removeTopic(selectedTheme)} aria-label={`Delete ${selectedTheme.title}`} title="Delete topic" className="touch-target">
              <TrashIcon className="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="icon-sm" onClick={() => onChange("")} aria-label="Clear topic" title="Clear topic" className="touch-target">
              <XMarkIcon className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      <Modal open={isEditing} onClose={closeEditor} size="lg" zClass="z-[99999]" onSubmit={saveTopic} labelledBy="topic-editor-title">
        <ModalHeader id="topic-editor-title" eyebrow="Topic editor" title={draft.id ? "Edit topic" : "Add new topic"} onClose={closeEditor}>
          <p className="mt-1 text-sm text-fg-3">Only the title and opening hook are needed.</p>
        </ModalHeader>
        <ModalBody className="space-y-5">
          <Field label="Title">
            <Input
              value={draft.title}
              onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))}
              className="h-12 text-[15px]"
              placeholder="Games that remember you"
              autoFocus
            />
          </Field>
          <Field label="Opening hook">
            <Textarea
              value={draft.hook}
              onChange={(event) => setDraft((current) => ({ ...current, hook: event.target.value }))}
              rows={6}
              className="max-h-[45dvh] min-h-[10rem] resize-y text-[15px] leading-7"
              placeholder="Did you know some games actually remember what you did?"
            />
          </Field>
        </ModalBody>
        <ModalFooter className="items-center justify-between">
          <p className="mr-auto text-xs text-fg-4">This hook appears at the start of the generated script.</p>
          <Button variant="ghost" size="sm" onClick={closeEditor}>Cancel</Button>
          <Button type="submit" variant="accent" size="sm" disabled={!draft.title.trim()}>Save topic</Button>
        </ModalFooter>
      </Modal>
    </section>
  );
}

type SortOrder = "newest" | "oldest" | "random";

function makeRandomSeed() {
  return Math.floor(Math.random() * 2_147_483_647) || 1;
}

function SortToggle({ value, onChange, block = false }: { value: SortOrder; onChange: (value: SortOrder) => void; block?: boolean }) {
  const options: { value: SortOrder; label: string; Icon: typeof ArrowDownIcon; title: string }[] = [
    { value: "newest", label: "Newest", Icon: ArrowDownIcon, title: "Recently added or edited first" },
    { value: "oldest", label: "Oldest", Icon: ArrowUpIcon, title: "Oldest ideas first" },
    { value: "random", label: "Random", Icon: ArrowPathIcon, title: "Shuffle the current results" },
  ];

  return (
    <div className={`${block ? "grid h-12 w-full grid-cols-3" : "inline-flex h-10"} items-center rounded-full border border-line bg-surface p-1 shadow-sm`} role="group" aria-label="Sort ideas">
      {options.map((option) => {
        const active = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            onClick={() => onChange(option.value)}
            className={`flex ${block ? "h-10 justify-center" : "h-8 pointer-coarse:h-9"} cursor-pointer items-center gap-1.5 rounded-full px-3 text-sm font-semibold transition active:scale-[0.98] ${
              active ? "bg-slate-900 text-white dark:bg-white dark:text-slate-950" : "text-fg-3 hover:bg-surface-sunken hover:text-fg"
            }`}
            title={option.title}
            aria-pressed={active}
          >
            <option.Icon className="h-3.5 w-3.5" aria-hidden="true" />
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function IdeaGridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <ul className="idea-grid" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <li key={index} className="relative h-64 overflow-hidden rounded-2xl border border-line bg-surface-sunken">
          <div className="absolute inset-0 animate-pulse bg-gradient-to-t from-surface-strong/80 to-transparent" />
          <div className="absolute inset-x-5 bottom-5 space-y-2">
            <div className="h-2.5 w-1/3 animate-pulse rounded-full bg-surface-strong" />
            <div className="h-4 w-4/5 animate-pulse rounded-full bg-surface-strong" />
            <div className="h-4 w-3/5 animate-pulse rounded-full bg-surface-strong" />
            <div className="h-5 w-20 animate-pulse rounded-md bg-surface-strong" />
          </div>
        </li>
      ))}
    </ul>
  );
}

/* ================= PAGE LOGIC (MAIN) ================= */

const noSubscription = () => () => {};

/**
 * The saved view lives in the browser, so the server-rendered page starts without it
 * and the library starts again with it once the page is running.
 */
export default function Home() {
  const inBrowser = useSyncExternalStore(noSubscription, () => true, () => false);
  return <Library key={inBrowser ? "browser" : "server"} inBrowser={inBrowser} />;
}

function Library({ inBrowser }: { inBrowser: boolean }) {
  /** Where this tab left the library (filters, sort, page, scroll), if it was here before. */
  const [saved] = useState<LibraryView | null>(() => (inBrowser ? readLibraryView() : null));
  const router = useRouter();
  const { success, error: notifyError, warning, confirm: confirmNotice } = useNotifications();
  const [games, setGames] = useState<Game[]>([]);
  /** Games and collections have arrived (some filters need them to find their ideas). */
  const [listsReady, setListsReady] = useState(false);
  const [groups, setGroups] = useState<Group[]>([]);
  const [groupCounts, setGroupCounts] = useState<Map<number, number>>(new Map());
  const [ideas, setIdeas] = useState<DetailRow[]>([]);
  const [loadedGroupId, setLoadedGroupId] = useState<number | "" | null>(null);
  const [totalCount, setTotalCount] = useState(0);
  
  const [isSelectMode, setIsSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [selectedIdeas, setSelectedIdeas] = useState<DetailRow[]>([]);
  const [showSelectedReview, setShowSelectedReview] = useState(false);
  const [showAddToProject, setShowAddToProject] = useState(false);
  /** Ideas whose collections are being changed from the library. */
  const [collectionTarget, setCollectionTarget] = useState<{ ids: number[]; label: string } | null>(null);
  /** Idea being added to a Short Project straight from its card, with its clips. */
  const [projectTarget, setProjectTarget] = useState<{ idea: DetailRow; footage: { file_path: string | null; title: string | null; channel_name: string | null }[] } | null>(null);
  const addedToProjectRef = useRef(false);
  const [showEditor, setShowEditor] = useState(false);
  const [editingGame, setEditingGame] = useState<Game | null>(null);
  const [projectIdeas, setProjectIdeas] = useState<DetailRow[]>([]);
  
  const [previewIdea, setPreviewIdea] = useState<DetailRow | null>(null);

  const [currentPage, setCurrentPage] = useState(saved?.page ?? 1);
  const [q, setQ] = useState(saved?.q ?? "");
  const [debouncedQ, setDebouncedQ] = useState(saved?.q ?? "");
  const [gameId, setGameId] = useState<number | "">(saved?.gameId ?? "");
  const [groupId, setGroupId] = useState<number | "">(saved?.groupId ?? "");
  const [type, setType] = useState<string | "">(saved?.type ?? "");
  const [usageFilter, setUsageFilter] = useState<UsageFilter>((saved?.usageFilter ?? "") as UsageFilter);
  const [studioFilter, setStudioFilter] = useState(saved?.studioFilter ?? "");
  /** Quick access: only GTA VI ideas (every GTA VI entry in the games list). */
  const [gta6Only, setGta6Only] = useState(saved?.gta6Only ?? false);
  /** Missions of every game (empty before the missions migration). */
  const [missions, setMissions] = useState<Mission[]>([]);
  /** Mission filter: a mission id, "none" for facts without a mission, or "" for all. */
  const [missionFilter, setMissionFilter] = useState<number | "none" | "">(saved?.missionFilter ?? "");
  const [settingMission, setSettingMission] = useState(false);
  const { usageOf, data: usageData } = useIdeaUsage();
  const [releaseYear, setReleaseYear] = useState<number | "" | "unknown">(saved?.releaseYear ?? "");
  const [selectedThemeId, setSelectedThemeId] = useState<string | "">("");
  const [videoThemes, setVideoThemes] = useState<VideoTheme[]>(DEFAULT_VIDEO_THEMES);
  const [themesLoaded, setThemesLoaded] = useState(false);
  const [sortOrder, setSortOrder] = useState<SortOrder>((saved?.sortOrder ?? "newest") as SortOrder);
  const [randomSeed, setRandomSeed] = useState(() => saved?.randomSeed ?? makeRandomSeed());
  const [loading, setLoading] = useState(true);

  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const [ideasRevision, setIdeasRevision] = useState(0);
  /** Reloads the current page without changing the filters (and so without reshuffling Random). */
  const [reloadTick, setReloadTick] = useState(0);
  /** "Pinned" behaves like a built-in collection in the sidebar. */
  const [pinnedOnly, setPinnedOnly] = useState(saved?.pinnedOnly ?? false);
  const [pinnedCount, setPinnedCount] = useState<number | null>(null);
  /** Phone filter sheet (collection, game, year, type, sort). */
  const [showFilterSheet, setShowFilterSheet] = useState(false);
  const [removingGroupItems, setRemovingGroupItems] = useState<Set<string>>(new Set());
  const pendingGroupRemovals = useRef(new Set<string>());

  async function attachGroupsToIdeas(rows: DetailRow[]): Promise<DetailRow[]> {
    if (rows.length === 0) return rows;
    const ids = rows.map((idea) => idea.id);
    const { data, error } = await supabase
      .from("idea_group_items")
      .select("detail_id,group_id")
      .in("detail_id", ids);
    if (error) return rows;

    const groupById = new Map(groups.map((group) => [group.id, group]));
    const groupsByIdea = new Map<number, Group[]>();
    for (const item of data ?? []) {
      const detailId = Number((item as { detail_id: number }).detail_id);
      const groupId = Number((item as { group_id: number }).group_id);
      const group = groupById.get(groupId);
      if (!group) continue;
      groupsByIdea.set(detailId, [...(groupsByIdea.get(detailId) ?? []), group]);
    }

    return rows.map((idea) => ({
      ...idea,
      groups: (groupsByIdea.get(idea.id) ?? []).sort((a, b) => a.name.localeCompare(b.name)),
    }));
  }

  async function backfillYoutubeChannels(rows: DetailRow[]) {
    const missing = new Map<number, FootageItem>();
    for (const idea of rows) {
      for (const footage of idea.footage ?? []) {
        if (footage.id && !footage.channel_name && isYoutubeUrl(footage.file_path)) {
          missing.set(footage.id, footage);
        }
      }
    }

    const entries = [...missing.entries()];
    for (let index = 0; index < entries.length; index += 4) {
      const batch = entries.slice(index, index + 4);
      const results = await Promise.all(
        batch.map(async ([footageId, footage]) => {
          const metadata = await fetchYoutubeMetadata(footage.file_path);
          if (!metadata.channelName) return null;
          await supabase
            .from("footage")
            .update({ channel_name: metadata.channelName, title: footage.title || metadata.title })
            .eq("id", footageId);
          return { footageId, channelName: metadata.channelName, title: footage.title || metadata.title };
        }),
      );

      const updates = results.filter(Boolean) as Array<{ footageId: number; channelName: string; title: string | null }>;
      if (updates.length === 0) continue;
      const updateById = new Map(updates.map((item) => [item.footageId, item]));
      const applyChannelUpdates = (idea: DetailRow): DetailRow => ({
        ...idea,
        footage: idea.footage?.map((footage) => {
          const update = footage.id ? updateById.get(footage.id) : undefined;
          return update ? { ...footage, channel_name: update.channelName, title: update.title } : footage;
        }),
      });
      setIdeas((current) => current.map(applyChannelUpdates));
      patchCachedRows(applyChannelUpdates);
    }
  }

  useEffect(() => {
    Promise.all([
      supabase.from("games").select("*").order("title"),
      supabase.from("idea_groups").select("*").order("name"),
      // Every membership row, not just the first 1000, or later collections count as 0.
      fetchAllRows<{ group_id: number }>(() => supabase.from("idea_group_items").select("group_id").order("group_id").order("detail_id"))
        .then((data) => ({ data }), () => ({ data: [] as { group_id: number }[] })),
      supabase.from("details").select("id", { count: "exact", head: true }).eq("status", "idea").eq("pinned", true),
    ]).then(([gs, grps, items, pinned]) => {
      if (!pinned.error) setPinnedCount(pinned.count ?? 0);
      setGames((gs.data ?? []) as Game[]);
      setGroups((grps.data ?? []) as Group[]);
      const m = new Map<number, number>();
      for (const row of items.data ?? []) { const gid = Number((row as any).group_id); m.set(gid, (m.get(gid) ?? 0) + 1); }
      setGroupCounts(m);
      setListsReady(true);
    });
  }, []);

  useEffect(() => {
    let alive = true;

    async function loadVideoThemes() {
      const rawLocalThemes = window.localStorage.getItem(VIDEO_THEMES_STORAGE_KEY);
      const localThemes = rawLocalThemes ? parseVideoThemes(rawLocalThemes) : [];

      const { data, error } = await supabase
        .from(VIDEO_TOPICS_TABLE)
        .select("id,title,hook,sort_order,created_at")
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true });

      if (!alive) return;

      if (error) {
        const fallbackThemes = localThemes.length > 0 ? localThemes : DEFAULT_VIDEO_THEMES;
        setVideoThemes(fallbackThemes);

        const savedTheme = window.localStorage.getItem(ACTIVE_VIDEO_THEME_STORAGE_KEY);
        if (savedTheme && getVideoThemeById(fallbackThemes, savedTheme)) {
          setSelectedThemeId(savedTheme);
          setIsSelectMode(true);
        } else {
          window.localStorage.removeItem(ACTIVE_VIDEO_THEME_STORAGE_KEY);
        }

        warning("Run the video_topics database migration so topic titles and hooks stay saved after deploys.", "Topic database not ready");
        setThemesLoaded(true);
        return;
      }

      let loadedThemes = (data ?? []).map(rowToVideoTheme);
      const hasMigratedLocalTopics = window.localStorage.getItem(TOPIC_DB_MIGRATION_STORAGE_KEY);

      // One-time safety bridge: if you already edited topics in localStorage before this DB version,
      // copy them into Supabase once. After that, database is the source of truth.
      if (loadedThemes.length === 0 && rawLocalThemes && !hasMigratedLocalTopics && localThemes.length > 0) {
        const { error: migrateError } = await supabase
          .from(VIDEO_TOPICS_TABLE)
          .upsert(localThemes.map(videoThemeToRow), { onConflict: "id" });

        if (!alive) return;

        if (migrateError) {
          warning(migrateError.message, "Could not sync local topics");
          loadedThemes = localThemes;
        } else {
          loadedThemes = localThemes;
          window.localStorage.setItem(TOPIC_DB_MIGRATION_STORAGE_KEY, "1");
        }
      } else {
        window.localStorage.setItem(TOPIC_DB_MIGRATION_STORAGE_KEY, "1");
      }

      setVideoThemes(loadedThemes);

      const savedTheme = window.localStorage.getItem(ACTIVE_VIDEO_THEME_STORAGE_KEY);
      if (savedTheme && getVideoThemeById(loadedThemes, savedTheme)) {
        setSelectedThemeId(savedTheme);
        setIsSelectMode(true);
      } else {
        window.localStorage.removeItem(ACTIVE_VIDEO_THEME_STORAGE_KEY);
      }

      setThemesLoaded(true);
    }

    loadVideoThemes();

    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!themesLoaded) return;
    window.localStorage.setItem(VIDEO_THEMES_STORAGE_KEY, JSON.stringify(videoThemes));
  }, [themesLoaded, videoThemes]);

  useEffect(() => {
    if (selectedThemeId) window.localStorage.setItem(ACTIVE_VIDEO_THEME_STORAGE_KEY, selectedThemeId);
    else window.localStorage.removeItem(ACTIVE_VIDEO_THEME_STORAGE_KEY);
  }, [selectedThemeId]);

  useEffect(() => { const t = setTimeout(() => setDebouncedQ(q), 300); return () => clearTimeout(t); }, [q]);

  // A changed filter starts at page 1; the filters the page opened with keep their page.
  const filterChoice = JSON.stringify([debouncedQ, gameId, groupId, type, releaseYear, sortOrder, pinnedOnly, usageFilter, studioFilter, gta6Only, missionFilter]);
  const lastFilterChoice = useRef(filterChoice);
  useEffect(() => {
    if (lastFilterChoice.current === filterChoice) return;
    lastFilterChoice.current = filterChoice;
    setCurrentPage(1);
  }, [filterChoice]);

  // Remember the view, so opening an idea and coming back returns to the same place.
  const viewRef = useRef<Omit<LibraryView, "scrollY"> | null>(null);
  const scrollRef = useRef(saved?.scrollY ?? 0);
  /** Saved scroll position still to be applied once the ideas are on screen. */
  const pendingScroll = useRef(saved?.scrollY ?? 0);
  useEffect(() => {
    if (!inBrowser) return;
    viewRef.current = { q, gameId, groupId, type, usageFilter, studioFilter, gta6Only, missionFilter, releaseYear, sortOrder, randomSeed, pinnedOnly, page: currentPage };
    writeLibraryView({ ...viewRef.current, scrollY: scrollRef.current });
  }, [inBrowser, q, gameId, groupId, type, usageFilter, studioFilter, gta6Only, missionFilter, releaseYear, sortOrder, randomSeed, pinnedOnly, currentPage]);
  // Layout effect: its cleanup runs before the next page moves the scroll position.
  useLayoutEffect(() => {
    const onScroll = () => { if (!pendingScroll.current) scrollRef.current = window.scrollY; };
    const save = () => { if (viewRef.current) writeLibraryView({ ...viewRef.current, scrollY: scrollRef.current }); };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pagehide", save);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pagehide", save);
      save();
    };
  }, []);
  useEffect(() => {
    if (loading || !pendingScroll.current) return;
    const top = pendingScroll.current;
    pendingScroll.current = 0;
    window.scrollTo({ top, behavior: "auto" });
  }, [loading]);

  /*
   * Page loading. Every loaded page is kept for a short while and the next page
   * (data and cover images) is fetched in the background, so Next/Previous is
   * usually instant. The shuffled id list for Random is kept too instead of
   * being re-downloaded on every page change.
   */
  // "Grand Theft Auto VI", "GTA 6", "Grand Theft Auto VI: An Extended Look"… but never GTA V or Vice City.
  const gta6Games = games.filter((game) => GTA6_TITLE.test(game.title.trim()));
  const gta6GameIds = gta6Games.map((game) => game.id);
  const gta6Cover = gta6Games.find((game) => game.cover_url)?.cover_url ?? null;
  const toggleGta6 = () => {
    if (gta6Only) { setGta6Only(false); setMissionFilter(""); return; }
    if (!gta6GameIds.length) { notifyError("There is no GTA VI game in the library yet.", "GTA VI not found"); return; }
    // Start from a clean view of GTA VI: other game, studio and year filters would hide it.
    setGameId(""); setStudioFilter(""); setReleaseYear(""); setQ("");
    setGta6Only(true);
  };
  const selectGame = (id: number | "") => { setGameId(id); if (id) setGta6Only(false); setMissionFilter(""); };

  useEffect(() => {
    let active = true;
    void loadMissions().then((result) => { if (active) setMissions(result.missions); });
    return () => { active = false; };
  }, []);
  const missionById = new Map(missions.map((mission) => [mission.id, mission]));
  // Missions of the game being browsed (GTA VI button or a picked game), for the mission filter.
  const browsedMissions = gta6Only
    ? gta6GameIds.map((id) => missionsForGame(id, games, missions)).find((list) => list.length) ?? []
    : missionsForGame(gameId, games, missions);
  // A filter for a mission of another game would hide everything: drop it.
  const activeMissionFilter = missionFilter === "none" || browsedMissions.some((mission) => mission.id === missionFilter) ? missionFilter : "";
  // Selected ideas can get a mission when they all share one mission list.
  const selectedMissionList = (() => {
    const rows = selectedIds.map((id) => selectedIdeas.find((idea) => idea.id === id) ?? ideas.find((idea) => idea.id === id));
    if (!rows.length || rows.some((row) => !row)) return [] as Mission[];
    const lists = rows.map((row) => missionsForGame(row!.game_id, games, missions));
    const listGame = lists[0][0]?.game_id;
    return listGame != null && lists.every((list) => list[0]?.game_id === listGame) ? lists[0] : [];
  })();

  async function applyMission(missionId: number | null) {
    const ids = [...selectedIds];
    const { error } = await supabase.from("details").update({ mission_id: missionId }).in("id", ids);
    if (error) { notifyError(error.message, "Mission not saved"); return; }
    patchIdeaRows(ids, { mission_id: missionId });
    const mission = missionId != null ? missionById.get(missionId) : undefined;
    success(mission ? `${ids.length} idea${ids.length === 1 ? "" : "s"} linked to M${mission.position} · ${mission.name}.` : `Mission removed from ${ids.length} idea${ids.length === 1 ? "" : "s"}.`, "Mission saved");
    setSettingMission(false);
    // Ideas that no longer match the mission filter leave the list (Random keeps its order).
    if (missionFilter && missionFilter !== missionId) dropFromList(ids);
  }

  const pageCacheRef = useRef(new Map<string, { result: IdeasPageResult; at: number }>());
  const idListCacheRef = useRef(new Map<string, { ids: number[]; total: number; at: number }>());
  const filterKey = JSON.stringify({
    q: debouncedQ, gameId, groupId, type, releaseYear, sortOrder, pinnedOnly, usageFilter, studioFilter, gta6Only, missionFilter,
    usage: usageFilter && usageData ? usageData.links.length : 0,
    seed: sortOrder === "random" ? randomSeed : 0,
    rev: ideasRevision,
    games: games.length,
    groups: groups.map((group) => `${group.id}:${group.name}`).join("|"),
  });

  /**
   * Ideas that left the current list (deleted, removed from the collection being viewed, …):
   * take them out of the cached id lists and reload the page. The filters stay the same, so a
   * Random order keeps its shuffle instead of starting over.
   */
  const dropFromList = (ids: number[]) => {
    const gone = new Set(ids);
    for (const [key, entry] of idListCacheRef.current) {
      const kept = entry.ids.filter((id) => !gone.has(id));
      idListCacheRef.current.set(key, { ...entry, ids: kept, total: Math.max(0, entry.total - (entry.ids.length - kept.length)) });
    }
    pageCacheRef.current.clear();
    setReloadTick((tick) => tick + 1);
  };

  /** Apply a change to rows already held in the page cache (pins, channel backfill). */
  const patchCachedRows = (update: (row: DetailRow) => DetailRow) => {
    for (const entry of pageCacheRef.current.values()) {
      if (entry.result.kind === "ok") entry.result = { ...entry.result, rows: entry.result.rows.map(update) };
    }
  };

  const fetchIdeasPage = async (page: number): Promise<IdeasPageResult> => {
    const from = (page - 1) * ITEMS_PER_PAGE;
    const to = from + ITEMS_PER_PAGE - 1;

    let groupDetailIds: number[] | null = null;
    if (groupId) {
      const items = await fetchAllRows<{ detail_id: number }>(() => supabase
        .from("idea_group_items")
        .select("detail_id")
        .eq("group_id", groupId)
        .order("detail_id"));
      groupDetailIds = items
        .map((item: { detail_id: number }) => Number(item.detail_id))
        .filter((id: number) => Number.isFinite(id));
      if (groupDetailIds.length === 0) return { kind: "empty" };
    }

    // Usage filter: ids come from /api/usage (Short Project links).
    let usageIds: number[] | null = null;
    if (usageFilter) {
      const usage = buildUsageIndex(await loadUsage());
      usageIds = Array.from(usage.entries())
        .filter(([, entry]) => (
          usageFilter === "published" ? entry.published > 0
            : usageFilter === "short" ? entry.short > 0
              : usageFilter === "long" || usageFilter === "no_long" ? entry.long > 0
                : entry.total > 0
        ))
        .map(([id]) => id);
      if (usageFilter !== "unused" && usageFilter !== "no_long" && usageIds.length === 0) return { kind: "empty" };
    }

    const applyFilters = (query: any) => {
      let nextQuery = query;
      // "Not used yet" / "Not in a Long video yet" exclude the matching ids.
      if (usageIds && (usageFilter === "unused" || usageFilter === "no_long")) { if (usageIds.length) nextQuery = nextQuery.not("id", "in", `(${usageIds.join(",")})`); }
      else if (usageIds) nextQuery = nextQuery.in("id", usageIds);
      if (groupDetailIds) nextQuery = nextQuery.in("id", groupDetailIds);
      if (gameId) nextQuery = nextQuery.eq("game_id", gameId);
      if (gta6Only) nextQuery = nextQuery.in("game_id", gta6GameIds.length > 0 ? gta6GameIds : [-1]);
      if (missionFilter === "none") nextQuery = nextQuery.is("mission_id", null);
      else if (missionFilter) nextQuery = nextQuery.eq("mission_id", missionFilter);
      if (releaseYear !== "") {
        const yearGameIds = games
          .filter((game) => releaseYear === "unknown" ? game.release_year == null : game.release_year === releaseYear)
          .map((game) => game.id);
        nextQuery = nextQuery.in("game_id", yearGameIds.length > 0 ? yearGameIds : [-1]);
      }
      if (studioFilter) {
        const studioGameIds = games
          .filter((game) => (studioFilter === NO_STUDIO ? !getGameStudio(game) : getGameStudio(game) === studioFilter))
          .map((game) => game.id);
        nextQuery = nextQuery.in("game_id", studioGameIds.length > 0 ? studioGameIds : [-1]);
      }
      if (type) nextQuery = nextQuery.eq("detail_type", type);
      if (pinnedOnly) nextQuery = nextQuery.eq("pinned", true);
      return applyIdeaTextSearch(nextQuery, debouncedQ, games);
    };

    if (sortOrder === "random") {
      let idList = idListCacheRef.current.get(filterKey);
      if (!idList || Date.now() - idList.at > PAGE_CACHE_TTL_MS) {
        const allIds: number[] = [];
        const chunkSize = 1000;
        let offset = 0;
        let exactCount = 0;
        while (true) {
          let idQuery = supabase.from("details").select("id", { count: "exact" }).eq("status", "idea");
          idQuery = applyFilters(idQuery);
          const { data: idRows, count, error: idError } = await idQuery
            .order("id", { ascending: true })
            .range(offset, offset + chunkSize - 1);
          if (idError) throw new Error(idError.message);
          if (offset === 0) exactCount = count ?? 0;
          const chunkIds = (idRows ?? [])
            .map((row: { id: number }) => Number(row.id))
            .filter((id: number) => Number.isFinite(id));
          allIds.push(...chunkIds);
          if (chunkIds.length < chunkSize || allIds.length >= exactCount) break;
          offset += chunkSize;
        }
        idList = { ids: shuffleIds(allIds, randomSeed), total: exactCount || allIds.length, at: Date.now() };
        idListCacheRef.current.set(filterKey, idList);
      }

      const lastPage = Math.max(1, Math.ceil(idList.total / ITEMS_PER_PAGE));
      if (page > lastPage) return { kind: "redirect", page: lastPage, total: idList.total };
      const pageIds = idList.ids.slice(from, to + 1);
      if (pageIds.length === 0) return { kind: "ok", rows: [], total: idList.total, groupId };

      const { data, error } = await supabase
        .from("details")
        .select("*, footage(id, file_path, title, channel_name)")
        .in("id", pageIds);
      if (error) throw new Error(error.message);
      const rowById = new Map(((data ?? []) as DetailRow[]).map((row) => [row.id, row]));
      const orderedRows = pageIds.map((id) => rowById.get(id)).filter((row): row is DetailRow => Boolean(row));
      return { kind: "ok", rows: await attachGroupsToIdeas(orderedRows), total: idList.total, groupId };
    }

    // Newest: recently added or edited first. Oldest: by the day the idea was added.
    const loadSorted = (column: "content_updated_at" | "created_at") => {
      const ascending = sortOrder === "oldest";
      return applyFilters(supabase
        .from("details")
        .select("*, footage(id, file_path, title, channel_name)", { count: "exact" })
        .eq("status", "idea"))
        .order(column, { ascending })
        .order("id", { ascending })
        .range(from, to);
    };
    let response = await loadSorted(sortOrder === "oldest" ? "created_at" : "content_updated_at");
    // Before its migration the column does not exist (42703): sort by the added date.
    if (response.error?.code === "42703") response = await loadSorted("created_at");
    const { data, count, error } = response;
    // PostgREST can return 416 when removal makes the last page disappear.
    // Recount without a range so the user lands on the new last page.
    if (error?.code === "PGRST103" && page > 1) {
      const countQuery = supabase.from("details").select("id", { count: "exact", head: true }).eq("status", "idea");
      const { count: remainingCount, error: countError } = await applyFilters(countQuery);
      if (countError) throw new Error(countError.message);
      const lastPage = Math.max(1, Math.ceil((remainingCount ?? 0) / ITEMS_PER_PAGE));
      if (lastPage < page) return { kind: "redirect", page: lastPage, total: remainingCount ?? 0 };
    }
    if (error) throw new Error(error.message);

    const lastPage = Math.max(1, Math.ceil((count ?? 0) / ITEMS_PER_PAGE));
    if (page > lastPage) return { kind: "redirect", page: lastPage, total: count ?? 0 };
    return { kind: "ok", rows: await attachGroupsToIdeas((data ?? []) as DetailRow[]), total: count ?? 0, groupId };
  };

  /** Fetch a page through the cache. */
  const getIdeasPage = async (page: number) => {
    const key = `${filterKey}#${page}`;
    const cached = pageCacheRef.current.get(key);
    if (cached && Date.now() - cached.at < PAGE_CACHE_TTL_MS) return { result: cached.result, fromCache: true };
    const result = await fetchIdeasPage(page);
    if (result.kind === "ok") {
      pageCacheRef.current.set(key, { result, at: Date.now() });
      // Keep the cache small: drop the oldest pages.
      while (pageCacheRef.current.size > 30) {
        const oldest = pageCacheRef.current.keys().next().value;
        if (oldest === undefined) break;
        pageCacheRef.current.delete(oldest);
      }
    }
    return { result, fromCache: false };
  };

  // Returning to a saved view: wait for games and collections, or filters that need them would find nothing.
  const canLoad = !saved || listsReady;
  useEffect(() => {
    if (!canLoad) return;
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const { result, fromCache } = await getIdeasPage(currentPage);
        if (cancelled) return;
        if (result.kind === "empty") {
          setIdeas([]);
          setTotalCount(0);
          setCurrentPage(1);
          return;
        }
        if (result.kind === "redirect") {
          setTotalCount(result.total);
          setCurrentPage(result.page);
          return;
        }
        setLoadedGroupId(result.groupId);
        setIdeas(result.rows);
        setTotalCount(result.total);
        if (!fromCache) void backfillYoutubeChannels(result.rows);

        // Warm the neighbouring pages so Next/Previous feel instant.
        const lastPage = Math.max(1, Math.ceil(result.total / ITEMS_PER_PAGE));
        const neighbours = [currentPage + 1, currentPage - 1].filter((page) => page >= 1 && page <= lastPage);
        for (const page of neighbours) {
          getIdeasPage(page)
            .then(({ result: next }) => {
              if (cancelled || next.kind !== "ok") return;
              const covers = next.rows
                .map((row) => games.find((game) => game.id === row.game_id)?.cover_url)
                .filter((url): url is string => Boolean(url));
              warmCoverImages(covers);
            })
            .catch(() => {});
        }
      } catch (err) {
        if (cancelled) return;
        notifyError(err instanceof Error ? err.message : "Could not load ideas", "Could not load ideas");
        setIdeas([]);
        setTotalCount(0);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => { cancelled = true; };
    // getIdeasPage reads the filters captured in filterKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey, currentPage, reloadTick, canLoad]);

  const toggleSelection = (idea: DetailRow) => {
    setSelectedIds(prev =>
      prev.includes(idea.id) ? prev.filter((id) => id !== idea.id) : [...prev, idea.id]
    );
    setSelectedIdeas(prev =>
      prev.some((item) => item.id === idea.id)
        ? prev.filter((item) => item.id !== idea.id)
        : [...prev, idea]
    );
  };


  const handleThemeChange = (themeId: string | "") => {
    setSelectedThemeId(themeId);
    setSelectedIds([]);
    setSelectedIdeas([]);
    setShowSelectedReview(false);
    setIsSelectMode(Boolean(themeId));
  };

  const handleCreateTheme = async (theme: VideoTheme) => {
    const nextThemes = [...videoThemes, theme];
    const { error } = await supabase
      .from(VIDEO_TOPICS_TABLE)
      .insert(videoThemeToRow(theme, nextThemes.length - 1));

    if (error) {
      notifyError(error.message, "Topic not saved");
      return;
    }

    setVideoThemes(nextThemes);
    handleThemeChange(theme.id);
  };

  const handleUpdateTheme = async (theme: VideoTheme) => {
    const { error } = await supabase
      .from(VIDEO_TOPICS_TABLE)
      .update({ title: theme.title, hook: theme.hook })
      .eq("id", theme.id);

    if (error) {
      notifyError(error.message, "Topic not updated");
      return;
    }

    setVideoThemes((current) => current.map((item) => (item.id === theme.id ? theme : item)));
  };

  const handleDeleteTheme = async (id: string) => {
    const { error } = await supabase
      .from(VIDEO_TOPICS_TABLE)
      .delete()
      .eq("id", id);

    if (error) {
      notifyError(error.message, "Topic not deleted");
      return;
    }

    setVideoThemes((current) => current.filter((theme) => theme.id !== id));
    if (selectedThemeId === id) handleThemeChange("");
  };

  const handleReorderThemes = async (nextThemes: VideoTheme[]) => {
    const previousThemes = videoThemes;
    setVideoThemes(nextThemes);

    const { error } = await supabase
      .from(VIDEO_TOPICS_TABLE)
      .upsert(nextThemes.map(videoThemeToRow), { onConflict: "id" });

    if (error) {
      setVideoThemes(previousThemes);
      notifyError(error.message, "Topic order not saved");
    }
  };


  const openScriptEditor = async (sourceIdeas?: DetailRow[]) => {
    let nextIdeas = sourceIdeas ?? selectedIdeas;

    // Safety net: if selection ids exist but some selected idea data is not in memory,
    // fetch the missing rows before opening the script editor.
    if (!sourceIdeas && selectedIds.length > nextIdeas.length) {
      const loadedById = new Map(nextIdeas.map((idea) => [idea.id, idea]));
      const missingIds = selectedIds.filter((id) => !loadedById.has(id));

      if (missingIds.length > 0) {
        const { data, error } = await supabase
          .from("details")
          .select("*, footage(id, file_path, title, channel_name)")
          .in("id", missingIds);

        if (error) {
          notifyError(error.message);
          return;
        }

        for (const idea of (data ?? []) as DetailRow[]) loadedById.set(idea.id, idea);
        nextIdeas = selectedIds.map((id) => loadedById.get(id)).filter(Boolean) as DetailRow[];
        setSelectedIdeas(nextIdeas);
      }
    }

    if (nextIdeas.length === 0) return;
    setProjectIdeas(nextIdeas);
    setShowEditor(true);
  };

  const handleSaveScript = async (data: Partial<ScriptProject>) => {
    const { data: created, error } = await supabase.from("scripts").insert(data).select("id").single();
    if (error) {
      notifyError(error.message);
      return;
    }
    if (created) void linkIdeasToScript((created as { id: number }).id, projectIdeas.map((idea) => idea.id));

    success("Added to Video Project.", "Project saved");
    setIsSelectMode(Boolean(selectedThemeId));
    setSelectedIds([]);
    setSelectedIdeas([]);
    setShowSelectedReview(false);
    setProjectIdeas([]);
  };

  async function createGroup() {
    const name = newGroupName.trim();
    if (!name) return;
    const { data, error } = await supabase.from("idea_groups").insert({ name }).select("id,name").single();
    if (error || !data) {
      notifyError(error?.message || "Could not create collection", "Could not create collection");
      return;
    }
    setGroups((current) => [...current, data as Group].sort((a, b) => a.name.localeCompare(b.name)));
    setGroupCounts((current) => new Map(current).set(data.id, 0));
    setNewGroupName("");
    setShowCreateGroup(false);
    success("Collection created.", "Saved");
  }

  async function renameGroup(id: number, name: string) {
    const trimmedName = name.trim();
    if (!trimmedName) return;
    const { error } = await supabase.from("idea_groups").update({ name: trimmedName }).eq("id", id);
    if (error) {
      notifyError(error.message, "Could not rename collection");
      return;
    }
    const updateGroups = (list: Group[] | undefined) => list?.map((group) => group.id === id ? { ...group, name: trimmedName } : group).sort((a, b) => a.name.localeCompare(b.name));
    setGroups((current) => updateGroups(current) ?? []);
    setIdeas((current) => current.map((idea) => ({ ...idea, groups: updateGroups(idea.groups) })));
    setSelectedIdeas((current) => current.map((idea) => ({ ...idea, groups: updateGroups(idea.groups) })));
    success("Collection renamed.", "Saved");
  }

  async function openAddToProject(idea: DetailRow) {
    // The card has no clips loaded; the project needs them for its clip list.
    const { data, error } = await supabase.from("footage").select("file_path,title,channel_name").eq("detail_id", idea.id);
    if (error) notifyError(error.message, "Could not load clips");
    setProjectTarget({ idea, footage: (data ?? []) as { file_path: string | null; title: string | null; channel_name: string | null }[] });
  }

  /** A tick in the collection picker: update cards, the tray and sidebar counts. */
  function applyCollectionChange({ group, ideaIds, added }: CollectionChange) {
    if (!ideaIds.length) return;
    const ids = new Set(ideaIds);
    const update = (row: DetailRow) => {
      if (!ids.has(row.id)) return row;
      const current = row.groups ?? [];
      const next = added
        ? current.some((g) => g.id === group.id) ? current : [...current, group].sort((a, b) => a.name.localeCompare(b.name))
        : current.filter((g) => g.id !== group.id);
      return { ...row, groups: next };
    };
    setIdeas((prev) => prev.map(update));
    patchCachedRows(update);
    setSelectedIdeas((prev) => prev.map(update));
    setProjectIdeas((prev) => prev.map(update));
    setGroupCounts((current) => new Map(current).set(group.id, Math.max(0, (current.get(group.id) ?? 0) + (added ? ideaIds.length : -ideaIds.length))));
    // Viewing that collection: cards leave it in place; new ones need a fresh list.
    if (groupId === group.id) {
      if (added) setIdeasRevision((current) => current + 1);
      else dropFromList(ideaIds);
    }
  }

  /** Delete an idea for good, straight from its card (same as Delete on the idea page). */
  async function deleteIdea(idea: DetailRow) {
    const used = usageData ? usageOf(idea.id).total : 0;
    const usedLong = usageData ? usageOf(idea.id).long : 0;
    const ok = await confirmNotice({
      kind: "warning",
      title: "Delete idea?",
      message: `"${idea.title}" will be deleted with its clips and sources.${used > 0 ? ` It is used in ${used} video${used === 1 ? "" : "s"}${usedLong ? ` (${usedLong} long)` : ""} and will be removed from ${used === 1 ? "that project" : "those projects"}.` : ""} This cannot be undone.`,
      confirmText: "Delete",
    });
    if (!ok) return;
    const { error } = await supabase.from("details").delete().eq("id", idea.id);
    if (error) {
      notifyError(error.message, "Could not delete idea");
      return;
    }
    const others = (item: DetailRow) => item.id !== idea.id;
    setIdeas((prev) => prev.filter(others));
    setSelectedIds((prev) => prev.filter((id) => id !== idea.id));
    setSelectedIdeas((prev) => prev.filter(others));
    setProjectIdeas((prev) => prev.filter(others));
    setTotalCount((count) => Math.max(0, count - 1));
    if (idea.pinned) setPinnedCount((count) => (count === null ? count : Math.max(0, count - 1)));
    if (previewIdea?.id === idea.id) setPreviewIdea(null);
    // Cached pages still hold the idea: drop it and refill the current page, keeping the order.
    dropFromList([idea.id]);
    success("Idea deleted.", "Deleted");
  }

  async function removeIdeaFromGroup(idea: DetailRow) {
    if (!groupId || loadedGroupId !== groupId) return;
    const targetGroupId = groupId;
    const targetGroupName = groups.find((group) => group.id === targetGroupId)?.name || "this collection";
    const key = `${targetGroupId}:${idea.id}`;
    if (pendingGroupRemovals.current.has(key)) return;
    pendingGroupRemovals.current.add(key);
    setRemovingGroupItems((current) => new Set(current).add(key));

    try {
      const response = await fetch(`/api/groups/${targetGroupId}/ideas/${idea.id}`, { method: "DELETE", redirect: "error" });
      const result = await response.json();
      if (!response.ok || !result.success) {
        if (response.status === 404) setIdeasRevision((current) => current + 1);
        throw new Error(result.error || "Could not remove idea from collection");
      }

      setGroupCounts((current) => new Map(current).set(targetGroupId, Math.max(0, (current.get(targetGroupId) ?? 0) - 1)));
      const updateMemberships = (item: DetailRow) => item.id === idea.id
        ? { ...item, groups: item.groups?.filter((group) => group.id !== targetGroupId) }
        : item;
      // Keep selected ideas in the project tray; only their collection badge changes.
      setSelectedIdeas((current) => current.map(updateMemberships));
      setProjectIdeas((current) => current.map(updateMemberships));
      dropFromList([idea.id]);
      success(`Removed from ${targetGroupName}. The idea stays in All Ideas.`, "Removed from collection");
    } catch (err) {
      notifyError(err instanceof Error ? err.message : "Could not remove idea from collection", "Could not remove idea");
    } finally {
      pendingGroupRemovals.current.delete(key);
      setRemovingGroupItems((current) => {
        const next = new Set(current);
        next.delete(key);
        return next;
      });
    }
  }

  async function deleteGroup(id: number) {
    const shouldDelete = await confirmNotice({
      kind: "warning",
      title: "Delete collection?",
      message: "Delete this collection? Ideas will stay in your database.",
      confirmText: "Delete",
    });
    if (!shouldDelete) return;
    const { error } = await supabase.from("idea_groups").delete().eq("id", id);
    if (error) {
      notifyError(error.message, "Could not delete collection");
      return;
    }
    setGroups((current) => current.filter((group) => group.id !== id));
    setGroupCounts((current) => {
      const next = new Map(current);
      next.delete(id);
      return next;
    });
    setIdeas((current) => current.map((idea) => ({ ...idea, groups: idea.groups?.filter((group) => group.id !== id) })));
    if (groupId === id) setGroupId("");
    success("Collection deleted.", "Deleted");
  }


  const totalPages = Math.max(1, Math.ceil(totalCount / ITEMS_PER_PAGE));
  const currentIdeas = ideas;
  const selectedTheme = getVideoThemeById(videoThemes, selectedThemeId);
  /** Pin or unpin from any card; keeps the Pinned collection count in sync. */
  const togglePin = async (id: number, current: boolean) => {
    const nextPinned = !current;
    const delta = nextPinned ? 1 : -1;
    setIdeas((prev) => prev.map((idea) => (idea.id === id ? { ...idea, pinned: nextPinned } : idea)));
    patchCachedRows((idea) => (idea.id === id ? { ...idea, pinned: nextPinned } : idea));
    setPinnedCount((count) => (count === null ? count : Math.max(0, count + delta)));
    const { error } = await supabase
      .from("details")
      .update({ pinned: nextPinned, pinned_at: nextPinned ? new Date().toISOString() : null })
      .eq("id", id);
    if (error) {
      setIdeas((prev) => prev.map((idea) => (idea.id === id ? { ...idea, pinned: current } : idea)));
      patchCachedRows((idea) => (idea.id === id ? { ...idea, pinned: current } : idea));
      setPinnedCount((count) => (count === null ? count : Math.max(0, count - delta)));
      notifyError(error.message, "Could not update pin");
      return;
    }
    // In the Pinned collection an unpinned idea leaves the list, like removing it from a collection.
    if (pinnedOnly && current) dropFromList([id]);
  };

  const patchIdeaRows = (ids: number[], patch: Partial<DetailRow>) => {
    const idSet = new Set(ids);
    const update = (idea: DetailRow) => (idSet.has(idea.id) ? { ...idea, ...patch } : idea);
    setIdeas((prev) => prev.map(update));
    setSelectedIdeas((prev) => prev.map(update));
    patchCachedRows(update);
  };

  /** Card camera button: put an idea on the Recording List or take it off. */
  const toggleRecord = async (idea: DetailRow) => {
    if (idea.capture_status === "recorded" || idea.capture_status === "used") {
      router.push("/recording");
      return;
    }
    const next = idea.capture_status ? null : "to_record";
    const patch = captureStatusPatch(next);
    patchIdeaRows([idea.id], patch);
    const { error } = await supabase.from("details").update(patch).eq("id", idea.id);
    if (error) {
      patchIdeaRows([idea.id], { capture_status: idea.capture_status ?? null, capture_added_at: idea.capture_added_at ?? null, recorded_at: idea.recorded_at ?? null });
      notifyError(isMissingRecordingColumns(error) ? RECORDING_SETUP_MESSAGE : error.message, "Recording List not updated");
      return;
    }
    success(next ? "Added to your Recording List." : "Removed from your Recording List.", next ? "To record" : "Removed");
  };

  /** Selection bar: add every selected idea that isn't on the list yet. */
  const addSelectedToRecording = async () => {
    const ids = selectedIds.filter((id) => {
      const row = selectedIdeas.find((idea) => idea.id === id) ?? ideas.find((idea) => idea.id === id);
      return !row?.capture_status;
    });
    if (ids.length === 0) {
      success("All selected ideas are already on your Recording List.", "Nothing to add");
      return;
    }
    const patch = captureStatusPatch("to_record");
    const { error } = await supabase.from("details").update(patch).in("id", ids).is("capture_status", null);
    if (error) {
      notifyError(isMissingRecordingColumns(error) ? RECORDING_SETUP_MESSAGE : error.message, "Recording List not updated");
      return;
    }
    patchIdeaRows(ids, patch);
    const skipped = selectedIds.length - ids.length;
    success(`${ids.length} idea${ids.length === 1 ? "" : "s"} added to your Recording List${skipped ? ` · ${skipped} already there` : ""}.`, "To record");
  };

  const handleSortChange = (nextSort: SortOrder) => {
    if (nextSort === "random") {
      setRandomSeed(makeRandomSeed());
      setSortOrder("random");
      setCurrentPage(1);
      return;
    }
    setSortOrder(nextSort);
  };

  const selectPinned = () => {
    setGroupId("");
    setPinnedOnly(true);
  };

  const activeGroup = groups.find((group) => group.id === groupId);
  const phoneFilterCount = [Boolean(gameId) || gta6Only, Boolean(studioFilter), releaseYear !== "", Boolean(type), Boolean(usageFilter), Boolean(groupId) || pinnedOnly, sortOrder !== "newest"].filter(Boolean).length;

  const goToPage = (p: number) => {
    setCurrentPage(p);
    window.scrollTo({ top: 0, behavior: "auto" });
  };
  const btnPage = "inline-flex h-10 min-w-[40px] cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white text-sm font-bold text-slate-700 shadow-sm transition hover:border-slate-300 hover:bg-slate-50 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-slate-800";

  return (
    <div className={`${appPageRootClass} xl:flex`}>
      <ScriptEditorModal isOpen={showEditor} onClose={() => { setShowEditor(false); setProjectIdeas([]); }} onSave={handleSaveScript} initialData={{ ids: projectIdeas.map((idea) => idea.id), ideas: projectIdeas, games: games, theme: selectedTheme }} />
      <GameEditorModal game={editingGame} isOpen={!!editingGame} onClose={() => setEditingGame(null)} onUpdate={(updatedGame) => { setGames(prev => prev.map(g => g.id === updatedGame.id ? updatedGame : g)); }} />
      <QuickViewModal idea={previewIdea} isOpen={!!previewIdea} onClose={() => setPreviewIdea(null)} />
      {projectTarget && (
        <AddToScriptModal
          isOpen
          onClose={() => setProjectTarget(null)}
          detail={{ id: projectTarget.idea.id, title: projectTarget.idea.title, description: projectTarget.idea.description ?? null }}
          game={games.find((g) => g.id === projectTarget.idea.game_id) ?? null}
          footage={projectTarget.footage}
        />
      )}
      {collectionTarget && (
        <CollectionPicker
          ideaIds={collectionTarget.ids}
          label={collectionTarget.label}
          groups={groups}
          onChange={applyCollectionChange}
          onCreateGroup={(group) => {
            setGroups((current) => [...current, group].sort((a, b) => a.name.localeCompare(b.name)));
            setGroupCounts((current) => new Map(current).set(group.id, 0));
          }}
          onClose={() => setCollectionTarget(null)}
        />
      )}
      {settingMission && selectedMissionList.length > 0 && (
        <SetMissionModal
          ideaCount={selectedIds.length}
          missions={selectedMissionList}
          gameTitle={games.find((game) => game.id === selectedMissionList[0].game_id)?.title ?? "Missions"}
          onClose={() => setSettingMission(false)}
          onApply={applyMission}
        />
      )}
      {showAddToProject && (
        <AddIdeasToProjectModal
          isOpen
          ideas={selectedIds.map((id) => {
            const row = selectedIdeas.find((idea) => idea.id === id) ?? ideas.find((idea) => idea.id === id);
            return { id, title: row?.title ?? `Idea #${id}`, gameTitle: games.find((g) => g.id === row?.game_id)?.title };
          })}
          onAdded={() => { addedToProjectRef.current = true; }}
          onClose={() => {
            setShowAddToProject(false);
            // After a successful add, start the next pick fresh (same as after Create Script).
            if (addedToProjectRef.current) {
              addedToProjectRef.current = false;
              setSelectedIds([]);
              setSelectedIdeas([]);
              setShowSelectedReview(false);
              setIsSelectMode(Boolean(selectedThemeId));
            }
          }}
        />
      )}

      {isSelectMode && showSelectedReview && createPortal(
        <div className="fixed inset-0 z-[190]">
          <button
            type="button"
            aria-label="Close selected ideas"
            onClick={() => setShowSelectedReview(false)}
            className="absolute inset-0 cursor-default bg-slate-950/45 backdrop-blur-[2px]"
          />
          <aside className="absolute inset-y-0 right-0 flex w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <div>
                <p className="text-base font-bold text-slate-900 dark:text-white">Selected ideas</p>
                <p className="mt-0.5 text-xs font-medium text-fg-4">{selectedIds.length} selected across all pages</p>
              </div>
              <button
                type="button"
                onClick={() => setShowSelectedReview(false)}
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-slate-200 text-fg-3 transition hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:hover:bg-slate-900 dark:hover:text-white"
                aria-label="Close"
              >
                <XMarkIcon className="h-5 w-5" />
              </button>
            </div>

            {selectedIdeas.length === 0 ? (
              <div className="flex flex-1 items-center justify-center px-6 text-center">
                <div>
                  <Squares2X2Icon className="mx-auto h-9 w-9 text-slate-300 dark:text-slate-700" />
                  <p className="mt-3 text-sm font-semibold text-slate-700 dark:text-slate-200">No ideas selected yet</p>
                  <p className="mt-1 text-xs font-medium text-fg-4">Pick ideas from any page and they will stay here.</p>
                </div>
              </div>
            ) : (
              <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
                <div className="space-y-1.5">
                  {selectedIdeas.map((idea, index) => {
                    const game = games.find((item) => item.id === idea.game_id);
                    return (
                      <div key={idea.id} className="group flex items-center gap-3 rounded-xl border border-transparent px-2.5 py-2.5 transition hover:border-slate-200 hover:bg-slate-50 dark:hover:border-slate-800 dark:hover:bg-slate-900">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-[11px] font-medium text-slate-500 dark:bg-slate-900 dark:text-slate-400">
                          {index + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setPreviewIdea(idea);
                            setShowSelectedReview(false);
                          }}
                          className="min-w-0 flex-1 cursor-pointer text-left"
                        >
                          <p className="truncate text-sm font-bold text-slate-800 transition group-hover:text-blue-600 dark:text-slate-100 dark:group-hover:text-blue-400">{idea.title}</p>
                          <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-fg-4">
                            {game && <span className="truncate">{game.title}</span>}
                            {usageData && (() => {
                              const used = usageOf(idea.id);
                              return (
                                <span className={`shrink-0 rounded px-1 font-semibold ${used.total === 0 ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" : used.published ? "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300" : "bg-surface-sunken text-fg-3"}`}>
                                  {used.total === 0 ? "Not used yet" : [used.short ? `Short ${used.short}×` : "", used.long ? `Long ${used.long}×` : "", used.published ? `${used.published} published` : ""].filter(Boolean).join(" · ")}
                                </span>
                              );
                            })()}
                          </p>
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleSelection(idea)}
                          className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-fg-4 transition hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-950/30"
                          aria-label={`Remove ${idea.title} from selection`}
                          title="Remove from selection"
                        >
                          <XMarkIcon className="h-4 w-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="border-t border-slate-200 p-4 dark:border-slate-800">
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={selectedIds.length === 0}
                  onClick={() => {
                    setSelectedIds([]);
                    setSelectedIdeas([]);
                  }}
                  className="h-10 cursor-pointer rounded-xl border border-slate-200 px-4 text-xs font-semibold uppercase tracking-wider text-fg-3 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:hover:border-red-900 dark:hover:bg-red-950/30"
                >
                  Clear all
                </button>
                <button
                  type="button"
                  onClick={() => setShowSelectedReview(false)}
                  className="h-10 flex-1 cursor-pointer rounded-xl bg-slate-900 px-4 text-sm font-bold text-white transition hover:bg-slate-800 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-200"
                >
                  Continue picking
                </button>
              </div>
            </div>
          </aside>
        </div>,
        document.body,
      )}

      {isSelectMode && (
        <div className="app-selection-bar fixed inset-x-0 bottom-0 z-[80] border-t border-slate-200 bg-white/95 p-4 shadow-[0_-5px_20px_rgba(0,0,0,0.1)] backdrop-blur dark:border-slate-800 dark:bg-slate-950/95">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 sm:flex-wrap sm:gap-3">
            <div className="flex min-w-0 items-center gap-4">
              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white bg-slate-900 dark:bg-slate-800`}>{selectedIds.length}</span>
              <div className="min-w-0 max-sm:hidden">
                <p className="truncate text-sm font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-200">Ideas selected</p>
                <p className="truncate text-xs font-medium text-slate-400 dark:text-slate-500">{selectedTheme ? `Topic: ${selectedTheme.title}` : "Select ideas for your script"}</p>
              </div>
            </div>
            <div className="selection-actions max-sm:!w-auto max-sm:!flex-nowrap max-sm:min-w-0 max-sm:flex-1 max-sm:justify-end">
              <button
                type="button"
                disabled={selectedIds.length === 0}
                onClick={() => setShowSelectedReview(true)}
                aria-label={`Review ${selectedIds.length} selected ideas`}
                className="flex h-11 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold uppercase tracking-wider text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <Squares2X2Icon className="h-4 w-4" />
                <span className="max-sm:hidden">Review ({selectedIds.length})</span>
                <span className="sm:hidden">Review</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedIds([]);
                  setSelectedIdeas([]);
                  setShowSelectedReview(false);
                  handleThemeChange("");
                }}
                className="flex h-11 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold uppercase tracking-wider text-slate-500 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-800 max-sm:!flex-none max-sm:w-11 max-sm:!px-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                aria-label="Cancel selection"
              >
                <XMarkIcon className="h-5 w-5 sm:hidden" />
                <span className="max-sm:hidden">Cancel</span>
              </button>
                <>
                <button disabled={selectedIds.length === 0} onClick={() => void addSelectedToRecording()} className="flex h-11 cursor-pointer items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 text-sm font-bold text-rose-700 transition hover:bg-rose-100 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 max-sm:w-11 max-sm:justify-center max-sm:px-0 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200 dark:hover:bg-rose-500/20" aria-label="Add selected ideas to the Recording List" title="Record these myself"><VideoCameraIcon className="h-5 w-5" /> <span className="max-sm:hidden">Record</span></button>
                {missions.length > 0 && (
                  <button disabled={selectedMissionList.length === 0} onClick={() => { setShowSelectedReview(false); setSettingMission(true); }} className="flex h-11 cursor-pointer items-center gap-2 rounded-xl border border-pink-200 bg-pink-50 px-4 text-sm font-bold text-pink-700 transition hover:bg-pink-100 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 max-sm:w-11 max-sm:justify-center max-sm:px-0 dark:border-pink-500/30 dark:bg-pink-500/10 dark:text-pink-200 dark:hover:bg-pink-500/20" aria-label="Set the mission of the selected ideas" title={selectedMissionList.length ? "Set mission" : "Select ideas of a game with a mission list"}><FlagIcon className="h-5 w-5" /> <span className="max-sm:hidden">Mission</span></button>
                )}
                <button disabled={selectedIds.length === 0} onClick={() => { setShowSelectedReview(false); setCollectionTarget({ ids: [...selectedIds], label: selectedIds.map((id) => (selectedIdeas.find((idea) => idea.id === id) ?? ideas.find((idea) => idea.id === id))?.title ?? `Idea #${id}`).slice(0, 3).join(" · ") + (selectedIds.length > 3 ? ` · +${selectedIds.length - 3} more` : "") }); }} className="flex h-11 cursor-pointer items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 text-sm font-bold text-sky-700 transition hover:bg-sky-100 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 max-sm:w-11 max-sm:justify-center max-sm:px-0 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-200 dark:hover:bg-sky-500/20" aria-label="Put selected ideas in a collection" title="Put in a collection"><FolderIcon className="h-5 w-5" /> <span className="max-sm:hidden">Collection</span></button>
                <button disabled={selectedIds.length === 0} onClick={() => { setShowSelectedReview(false); setShowAddToProject(true); }} className="flex h-11 cursor-pointer items-center gap-2 rounded-xl border border-blue-200 bg-accent-soft px-4 text-sm font-bold text-accent transition hover:bg-blue-100 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 max-sm:w-11 max-sm:justify-center max-sm:px-0 dark:border-blue-500/30 dark:hover:bg-blue-500/20" aria-label="Add selected ideas to an existing project" title="Add to an existing project"><FolderPlusIcon className="h-5 w-5" /> <span className="max-sm:hidden">Add to project</span></button>
                <button disabled={selectedIds.length === 0} onClick={() => void openScriptEditor()} className="flex h-11 cursor-pointer items-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-bold text-white shadow-lg transition hover:bg-blue-700 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"><PlayCircleIcon className="h-5 w-5" /> <span className="max-sm:hidden">Create Script</span><span className="sm:hidden">Create</span></button>
                </>
            </div>
          </div>
        </div>
      )}

      <AppSidebar
        hideTabBar={isSelectMode}
        activePage="ideas"
        groups={groups}
        groupCounts={groupCounts}
        selectedGroupId={groupId}
        showCollections
        showCreateGroup={showCreateGroup}
        newGroupName={newGroupName}
        onToggleCreateGroup={() => setShowCreateGroup(!showCreateGroup)}
        onNewGroupNameChange={setNewGroupName}
        onCreateGroup={createGroup}
        onDeleteGroup={deleteGroup}
        onRenameGroup={renameGroup}
        onSelectGroup={(id) => { setPinnedOnly(false); setGroupId(id); }}
        onSelectAllIdeas={() => { setGroupId(""); setPinnedOnly(false); setQ(""); }}
        pinnedSelected={pinnedOnly}
        pinnedCount={pinnedCount}
        onSelectPinned={selectPinned}
      />

      <main className={`${appPageMainClass} pb-32`}>
        <div className="app-container library-container">
          <AppPageHeader
            title={pinnedOnly ? "Pinned" : activeGroup?.name || (gta6Only ? "GTA VI Ideas" : "All Ideas")}
            description={pinnedOnly ? (isSelectMode ? "Pick from your pinned ideas. Ideas you already selected stay selected." : "Every idea you starred. Unpin a card to take it out of this list.") : activeGroup ? "Remove ideas that don't fit this collection. They stay in All Ideas." : "Choose a topic, search your library, and build the next video from the ideas you already have."}
            icon={pinnedOnly ? <StarSolidIcon className="h-5 w-5 text-amber-500" /> : <Squares2X2Icon className="h-5 w-5" />}
            className="mb-4"
            action={
              <span className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={toggleGta6}
                  aria-pressed={gta6Only}
                  title={gta6Only ? "Show all games again" : `Only GTA VI ideas${gta6Games.length > 1 ? ` (${gta6Games.map((game) => game.title).join(", ")})` : ""}`}
                  className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full pl-1 pr-3 text-sm font-black tracking-tight transition active:scale-[0.98] ${
                    gta6Only
                      ? "bg-gradient-to-r from-pink-500 via-fuchsia-500 to-orange-400 text-white shadow-md shadow-pink-500/30 ring-2 ring-pink-300/60"
                      : "border border-pink-300 bg-pink-50 text-pink-700 hover:bg-pink-100 dark:border-pink-500/40 dark:bg-pink-500/10 dark:text-pink-200 dark:hover:bg-pink-500/20"
                  }`}
                >
                  <span className="relative flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-pink-500 to-orange-400 text-[10px] font-black text-white">
                    {gta6Cover ? <CoverImage src={gta6Cover} sizes="28px" /> : "VI"}
                  </span>
                  GTA VI
                  {gta6Only && <XMarkIcon className="h-4 w-4" aria-hidden="true" />}
                </button>
                <span className="inline-flex h-9 items-center rounded-full bg-surface-sunken px-3.5 text-sm font-semibold tabular-nums text-fg-2" aria-live="polite">
                  {loading && ideas.length === 0 ? "Loading…" : `${totalCount.toLocaleString()} ${totalCount === 1 ? "idea" : "ideas"}`}
                </span>
                {!isSelectMode && (
                  <Button variant="secondary" size="sm" onClick={() => setIsSelectMode(true)} title="Pick several ideas to add to a project or the Recording List">
                    <CheckCircleIcon className="h-4 w-4" /> Select
                  </Button>
                )}
              </span>
            }
          />

          <div className="relative z-[45] mb-4">
              <VideoThemeBoard
                value={selectedThemeId}
                themes={videoThemes}
                onChange={handleThemeChange}
                onCreate={handleCreateTheme}
                onUpdate={handleUpdateTheme}
                onDelete={handleDeleteTheme}
                onReorder={handleReorderThemes}
              />
            </div>

          <div className="library-toolbar mb-6 rounded-3xl border border-line bg-surface/90 p-2.5 shadow-sm backdrop-blur-md">
            <div className="library-filter-fields">
              <div className="library-search relative min-w-0 max-sm:flex max-sm:gap-2">
                <div className="relative min-w-0 flex-1">
                <MagnifyingGlassIcon className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-fg-4" />
                <input
                  className="h-11 w-full rounded-full border border-line bg-surface px-11 text-sm font-medium text-fg shadow-sm outline-none transition placeholder:text-fg-4 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 sm:h-10"
                  placeholder="Search titles, content, games, or ID..."
                  type="search"
                  enterKeyHint="search"
                  aria-label="Search ideas"
                  value={q}
                  onChange={e=>setQ(e.target.value)}
                />
                {q && (
                  <button type="button" onClick={() => setQ("")} className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-fg-4 transition hover:bg-surface-sunken hover:text-fg" aria-label="Clear search">
                    <XMarkIcon className="h-4 w-4" />
                  </button>
                )}
                </div>
                <button
                  type="button"
                  onClick={() => setShowFilterSheet(true)}
                  className={`relative inline-flex h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-4 text-sm font-semibold shadow-sm transition active:scale-[0.98] sm:hidden ${
                    phoneFilterCount > 0 ? "border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-950" : "border-line bg-surface text-fg-2"
                  }`}
                  aria-haspopup="dialog"
                  aria-label={phoneFilterCount > 0 ? `Filters, ${phoneFilterCount} active` : "Filters"}
                >
                  <AdjustmentsHorizontalIcon className="h-5 w-5" />
                  Filters
                  {phoneFilterCount > 0 && <span className="rounded-full bg-white/20 px-1.5 text-xs tabular-nums dark:bg-slate-950/10">{phoneFilterCount}</span>}
                </button>
              </div>
              <div className="library-game max-sm:hidden">
                <ComboBox placeholder="All games" items={games.map(g=>({id:g.id, name:g.title, coverUrl:g.cover_url}))} selectedId={gameId} onChange={selectGame} />
              </div>
              <div className="library-studio max-sm:hidden">
                <StudioFilterDropdown value={studioFilter} games={games} onChange={setStudioFilter} />
              </div>
              <div className="library-year max-sm:hidden">
                <YearFilterDropdown
                  value={releaseYear}
                  years={Array.from(new Set(games.map((game) => game.release_year).filter((year): year is number => typeof year === "number"))).sort((a, b) => b - a)}
                  onChange={setReleaseYear}
                />
              </div>
              <div className="library-type max-sm:hidden">
                <TypeFilterDropdown value={type} onChange={setType} />
              </div>
              <div className="library-usage max-sm:hidden">
                <UsageFilterDropdown value={usageFilter} onChange={setUsageFilter} />
              </div>
              <div className="library-sort flex min-w-0 items-center justify-between gap-2 max-sm:hidden">
                <SortToggle value={sortOrder} onChange={handleSortChange} />
                {(q||gameId||groupId||type||releaseYear!==""||pinnedOnly||usageFilter||studioFilter||gta6Only||missionFilter) && (
                  <button
                    type="button"
                    onClick={()=>{setQ("");setGameId("");setGroupId("");setType("");setReleaseYear("");setPinnedOnly(false);setUsageFilter("");setStudioFilter("");setGta6Only(false);setMissionFilter("")}}
                    className="h-10 shrink-0 cursor-pointer rounded-full px-3 text-sm font-semibold text-rose-500 transition hover:bg-danger-soft hover:text-rose-600 dark:hover:text-rose-300"
                  >
                    Clear filters
                  </button>
                )}
              </div>
            </div>
          </div>

          <Modal open={showFilterSheet} onClose={() => setShowFilterSheet(false)} size="md" zClass="z-[150]" labelledBy="filter-sheet-title">
            <ModalHeader id="filter-sheet-title" title="Filters" onClose={() => setShowFilterSheet(false)} />
            <ModalBody className="space-y-5">
                <div>
                  <FieldLabel>Collection</FieldLabel>
                  <div className="flex flex-wrap gap-2">
                    {[
                      { key: "all", label: "All ideas", active: !groupId && !pinnedOnly, onClick: () => { setGroupId(""); setPinnedOnly(false); } },
                      { key: "pinned", label: `Pinned${typeof pinnedCount === "number" ? ` · ${pinnedCount}` : ""}`, active: pinnedOnly, onClick: selectPinned },
                      ...groups.map((group) => ({
                        key: `g${group.id}`,
                        label: `${group.name} · ${groupCounts.get(group.id) || 0}`,
                        active: groupId === group.id,
                        onClick: () => { setPinnedOnly(false); setGroupId(group.id); },
                      })),
                    ].map((chip) => (
                      <button
                        key={chip.key}
                        type="button"
                        onClick={chip.onClick}
                        aria-pressed={chip.active}
                        className={`inline-flex h-10 max-w-full cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold transition active:scale-[0.98] ${
                          chip.active ? "border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-950" : "border-line bg-surface text-fg-2"
                        }`}
                      >
                        {chip.key === "pinned" && <StarSolidIcon className={`h-4 w-4 ${chip.active ? "" : "text-amber-400"}`} aria-hidden="true" />}
                        <span className="truncate">{chip.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              <div>
                <FieldLabel>Game</FieldLabel>
                <ComboBox placeholder="All games" items={games.map(g=>({id:g.id, name:g.title, coverUrl:g.cover_url}))} selectedId={gameId} onChange={selectGame} />
              </div>
              <div>
                <FieldLabel>Studio</FieldLabel>
                <StudioFilterDropdown value={studioFilter} games={games} onChange={setStudioFilter} />
              </div>
              <div>
                <FieldLabel>Type</FieldLabel>
                <div className="grid grid-cols-2 gap-2">
                  {TYPE_FILTER_OPTIONS.map((option) => {
                    const active = type === option.value;
                    const Icon = option.Icon;
                    return (
                      <button
                        key={option.value || "all"}
                        type="button"
                        onClick={() => setType(option.value)}
                        aria-pressed={active}
                        className={`flex h-11 cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm font-semibold transition active:scale-[0.98] ${
                          active ? "border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-950" : "border-line bg-surface text-fg-2"
                        }`}
                      >
                        {Icon && <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />}
                        <span className="truncate">{option.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
              <div>
                <FieldLabel>Usage</FieldLabel>
                <div className="grid grid-cols-2 gap-2">
                  {USAGE_FILTER_OPTIONS.map((option) => {
                    const active = usageFilter === option.value;
                    return (
                      <button
                        key={option.value || "any"}
                        type="button"
                        onClick={() => setUsageFilter(option.value)}
                        aria-pressed={active}
                        className={`flex h-11 cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm font-semibold transition active:scale-[0.98] ${
                          active ? "border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-950" : "border-line bg-surface text-fg-2"
                        }`}
                      >
                        <span className="truncate">{option.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
              <div>
                <FieldLabel>Release year</FieldLabel>
                <YearFilterDropdown
                  value={releaseYear}
                  years={Array.from(new Set(games.map((game) => game.release_year).filter((year): year is number => typeof year === "number"))).sort((a, b) => b - a)}
                  onChange={setReleaseYear}
                />
              </div>
              <div>
                <FieldLabel>Order</FieldLabel>
                <SortToggle value={sortOrder} onChange={handleSortChange} block />
              </div>
            </ModalBody>
            <ModalFooter className="flex-nowrap">
              <Button
                variant="ghost"
                disabled={phoneFilterCount === 0}
                onClick={() => { setGameId(""); setGta6Only(false); setMissionFilter(""); setGroupId(""); setType(""); setReleaseYear(""); setPinnedOnly(false); handleSortChange("newest"); }}
              >
                Reset
              </Button>
              <Button variant="primary" className="flex-1" onClick={() => setShowFilterSheet(false)}>
                {loading ? "Show ideas" : `Show ${totalCount.toLocaleString()} ${totalCount === 1 ? "idea" : "ideas"}`}
              </Button>
            </ModalFooter>
          </Modal>

          {browsedMissions.length > 0 && (
            <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-pink-200 bg-pink-50/70 p-2.5 dark:border-pink-500/30 dark:bg-pink-500/10">
              <FlagIcon className="ml-1 h-4 w-4 shrink-0 text-pink-600 dark:text-pink-300" />
              <label htmlFor="mission-filter" className="text-xs font-bold text-pink-800 dark:text-pink-200">Mission</label>
              <div className="min-w-0 flex-[1_1_14rem] sm:max-w-sm">
                <MissionSelect id="mission-filter" missions={browsedMissions} value={typeof activeMissionFilter === "number" ? activeMissionFilter : null} onChange={(value) => setMissionFilter(value ?? "")} emptyLabel="All missions" className="h-9 text-xs" />
              </div>
              <button type="button" onClick={() => setMissionFilter(activeMissionFilter === "none" ? "" : "none")} aria-pressed={activeMissionFilter === "none"} className={`h-9 cursor-pointer rounded-xl px-3 text-xs font-bold transition ${activeMissionFilter === "none" ? "bg-pink-600 text-white" : "border border-pink-200 bg-surface text-pink-700 hover:bg-pink-100 dark:border-pink-500/30 dark:text-pink-200 dark:hover:bg-pink-500/20"}`}>No mission yet</button>
              <Link href="/missions" className="ml-auto text-xs font-bold text-pink-700 hover:underline dark:text-pink-200">Missions page →</Link>
            </div>
          )}
          {loading && currentIdeas.length === 0 ? (
            <IdeaGridSkeleton />
          ) : (
            <ul className={`idea-grid transition-opacity duration-150 ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
              {currentIdeas.map((r, index) => (
                 <IdeaItem key={r.id} priority={index < 6} r={r} game={games.find(g => g.id === r.game_id)} isSelectMode={isSelectMode} isSelected={selectedIds.includes(r.id)} onToggleSelect={toggleSelection} onTogglePin={togglePin} usage={usageData ? usageOf(r.id) : null} onToggleRecord={(idea) => void toggleRecord(idea)} onEditCollections={(idea) => setCollectionTarget({ ids: [idea.id], label: idea.title })} onAddToProject={(idea) => void openAddToProject(idea)} onDelete={(idea) => void deleteIdea(idea)} mission={r.mission_id != null ? missionById.get(r.mission_id) ?? null : null} onEditGame={setEditingGame} onQuickView={setPreviewIdea} onRemoveFromGroup={groupId && loadedGroupId === groupId ? removeIdeaFromGroup : undefined} groupName={activeGroup?.name} removingFromGroup={removingGroupItems.has(`${groupId}:${r.id}`)} />
              ))}
            </ul>
          )}

          {!loading && currentIdeas.length === 0 && (
            <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm font-medium text-fg-3 dark:border-slate-700">
              {pinnedOnly ? (pinnedCount === 0 ? "No pinned ideas yet. Hover a card and press the star to pin it." : "No pinned ideas match your filters.") : activeGroup ? "No ideas in this collection match your filters." : "No ideas match your filters."}
            </div>
          )}

          {!loading && totalPages > 1 && (
            <nav className="mt-12 flex flex-wrap items-center justify-center gap-2 pb-10" aria-label="Pagination">
               <button
                 type="button"
                 disabled={currentPage === 1}
                 onClick={() => goToPage(1)}
                 className={btnPage}
                 title="First page"
                 aria-label="Go to first page"
               >
                 <ChevronDoubleLeftIcon className="h-4 w-4" />
               </button>
               <button
                 type="button"
                 disabled={currentPage === 1}
                 onClick={() => goToPage(currentPage - 1)}
                 className={btnPage}
                 title="Previous page"
                 aria-label="Go to previous page"
               >
                 <ChevronLeftIcon className="h-4 w-4" />
               </button>
               <span className="mx-1 rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold uppercase tracking-wider text-slate-600 shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
                 Page {currentPage} / {totalPages}
               </span>
               <button
                 type="button"
                 disabled={currentPage === totalPages}
                 onClick={() => goToPage(currentPage + 1)}
                 className={btnPage}
                 title="Next page"
                 aria-label="Go to next page"
               >
                 <ChevronRightIcon className="h-4 w-4" />
               </button>
               <button
                 type="button"
                 disabled={currentPage === totalPages}
                 onClick={() => goToPage(totalPages)}
                 className={btnPage}
                 title="Last page"
                 aria-label="Go to last page"
               >
                 <ChevronDoubleRightIcon className="h-4 w-4" />
               </button>
            </nav>
          )}
        </div>
      </main>
    </div>
  );
}
