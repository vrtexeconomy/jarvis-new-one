import { NextResponse } from "next/server";
import { db } from "@/db";
import { desc, sql } from "drizzle-orm";
import { transcripts, voiceSessions } from "@/db/schema";

export const dynamic = "force-dynamic";

/** GET /api/transcripts?limit=120 — the feed, newest first. */
export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const limit = Math.min(500, Number(url.searchParams.get("limit") ?? 120) || 120);
    const rows = await db
      .select()
      .from(transcripts)
      .orderBy(desc(transcripts.createdAt))
      .limit(limit);
    return NextResponse.json({ ok: true, rows: rows.reverse() });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: (e as Error).message, rows: [] },
      { status: 500 },
    );
  }
}

/** POST /api/transcripts — persist one line of the transcript feed. */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const lines: any[] = Array.isArray(body?.lines) ? body.lines : [body];
    const inserted: any[] = [];

    for (const l of lines.slice(0, 50)) {
      if (!l || typeof l.text !== "string" || !l.text.trim()) continue;
      const role = ["user", "jarvis", "system"].includes(l.role) ? l.role : "system";
      const [row] = await db
        .insert(transcripts)
        .values({
          role,
          text: l.text.slice(0, 4000),
          intent: l.intent ?? null,
          confidence: typeof l.confidence === "number" ? l.confidence : null,
          language: l.language ?? null,
          durationMs: typeof l.durationMs === "number" ? Math.round(l.durationMs) : 0,
          meta: l.meta ?? {},
          sessionId: typeof l.sessionId === "string" ? l.sessionId : null,
        })
        .returning();
      inserted.push(row);
    }
    return NextResponse.json({ ok: true, rows: inserted });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 500 });
  }
}

/** DELETE /api/transcripts — clear the feed (the "clear log" voice command). */
export async function DELETE() {
  try {
    await db.delete(transcripts);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 500 });
  }
}

/** Kept for the settings drawer: create/refresh the session row. */
export async function PATCH() {
  try {
    const [row] = await db
      .insert(voiceSessions)
      .values({})
      .returning({ id: voiceSessions.id });
    await db.execute(sql`select 1`);
    return NextResponse.json({ ok: true, sessionId: row.id });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 500 });
  }
}
