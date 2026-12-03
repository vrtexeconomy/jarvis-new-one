import { NextResponse } from "next/server";
import { desc, asc } from "drizzle-orm";
import { db } from "@/db";
import { messages, notes, projects, tasks, memory } from "@/db/schema";
import { llmConfigured } from "@/lib/jarvis/brain";

export const dynamic = "force-dynamic";

export async function GET() {
  const [msgs, taskRows, noteRows, projectRows, mem] = await Promise.all([
    db.select().from(messages).orderBy(desc(messages.id)).limit(30),
    db.select().from(tasks).orderBy(asc(tasks.done), desc(tasks.id)).limit(50),
    db.select().from(notes).orderBy(desc(notes.id)).limit(30),
    db
      .select({ id: projects.id, title: projects.title, createdAt: projects.createdAt })
      .from(projects)
      .orderBy(desc(projects.id))
      .limit(20),
    db.select().from(memory),
  ]);
  return NextResponse.json({
    mode: llmConfigured() ? "llm" : "local",
    messages: msgs.reverse(),
    tasks: taskRows,
    notes: noteRows,
    projects: projectRows,
    memory: Object.fromEntries(mem.map((m) => [m.key, m.value])),
  });
}
