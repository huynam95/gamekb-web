import { NextResponse } from "next/server";
import { getAdminSupabase, requireAdminSession } from "@/lib/serverSupabase";

/** Only these platforms can be chosen when creating a project (Short vs Long Projects). */
const PLATFORMS = new Set(["YouTube Shorts", "YouTube"]);

export async function POST(request: Request) {
  if (!(await requireAdminSession())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const body = (await request.json().catch(() => ({}))) as { platform?: unknown };
    const platform = typeof body.platform === "string" && PLATFORMS.has(body.platform) ? body.platform : "YouTube Shorts";
    const { data, error } = await getAdminSupabase().from("scripts").insert({
      title: "Untitled project",
      content: "",
      description: "",
      topic: "",
      assets: [],
      tags: [],
      hashtags: [],
      status: "Draft",
      platform,
    }).select("*").single();
    if (error || !data) return NextResponse.json({ error: "Could not create project" }, { status: 500 });
    return NextResponse.json(data, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Could not create project" }, { status: 500 });
  }
}
