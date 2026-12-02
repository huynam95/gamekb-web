import { redirect } from "next/navigation";

// Old long-video links land on Long Projects.
export default function LongVideosRemoved() {
  redirect("/long-projects");
}
