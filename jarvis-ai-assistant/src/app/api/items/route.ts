import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { messages, notes, projects, tasks } from "@/db/schema";

export const dynamic = "force-dynamic";

type Body = { type?: string; op?: string; id?: number; title?: string };

export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as Body;
  const id = Number(b.id);

  if (b.type === "task") {
    if (b.op === "add" && b.title?.trim()) await db.insert(tasks).values({ title: b.title.trim().slice(0, 300) });
    else if (b.op === "toggle" && id) {
      const [row] = await db.select().from(tasks).where(eq(tasks.id, id));
      if (row) await db.update(tasks).set({ done: !row.done }).where(eq(tasks.id, id));
    } else if (b.op === "delete" && id) await db.delete(tasks).where(eq(tasks.id, id));
  } else if (b.type === "note") {
    if (b.op === "delete" && id) await db.delete(notes).where(eq(notes.id, id));
  } else if (b.type === "project") {
    if (b.op === "delete" && id) await db.delete(projects).where(eq(projects.id, id));
  } else if (b.type === "message") {
    if (b.op === "clear") await db.delete(messages);
  } else {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
