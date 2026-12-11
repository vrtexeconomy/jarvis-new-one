import { db } from "@/db";
import { desc } from "drizzle-orm";
import { transcripts } from "@/db/schema";
import Console from "@/components/Console";
import { SignalPath, SpecSheet, HowToRun, Footer } from "@/components/Sections";

export const dynamic = "force-dynamic";

async function loadLines() {
  try {
    const rows = await db
      .select({
        id: transcripts.id,
        role: transcripts.role,
        text: transcripts.text,
        intent: transcripts.intent,
        language: transcripts.language,
        confidence: transcripts.confidence,
        durationMs: transcripts.durationMs,
        at: transcripts.createdAt,
      })
      .from(transcripts)
      .orderBy(desc(transcripts.createdAt))
      .limit(60);
    return rows.reverse().map((r) => ({
      ...r,
      at: new Date(r.at).getTime(),
    }));
  } catch {
    return [];
  }
}

export default async function HomePage() {
  const initialLines = await loadLines();

  // The instrument rail is fixed over the left 72px, so the whole document —
  // not just the console — is inset behind it. Padding on only one section
  // would slide the signal-path band underneath the rail.
  return (
    <div className="min-h-screen bg-void lg:pl-[72px]">
      <Console initialLines={initialLines} />
      <SignalPath />
      <SpecSheet />
      <HowToRun />
      <Footer />
    </div>
  );
}
