import { NextResponse } from "next/server";
import { db } from "@/db";
import { messages } from "@/db/schema";
import { runJarvis } from "@/lib/jarvis/brain";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { message?: string; tz?: string };
  const message = (body.message ?? "").toString().trim().slice(0, 1000);
  if (!message) return NextResponse.json({ error: "Empty message" }, { status: 400 });

  const result = await runJarvis(message, { tz: body.tz || "UTC" });

  await db.insert(messages).values([
    { role: "user", content: message },
    { role: "assistant", content: result.reply },
  ]);

  return NextResponse.json(result);
}
