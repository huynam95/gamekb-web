/** Short Projects vs Long Projects: both live in the scripts table, told apart by platform. */
export type ProjectKind = "short" | "long";

export const SHORTS_PLATFORM = "YouTube Shorts";
export const LONG_PLATFORM = "YouTube";

/** Projects made before this split have platform "YouTube Shorts" (the column default). */
export function projectKind(project: { platform?: string | null }): ProjectKind {
  return project.platform && project.platform !== SHORTS_PLATFORM ? "long" : "short";
}

export const projectsPath = (kind: ProjectKind) => (kind === "long" ? "/long-projects" : "/scripts");
