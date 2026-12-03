import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: "No OPENAI_API_KEY configured" }, { status: 501 });
  }

  const body = (await req.json().catch(() => ({}))) as { text?: string; voice?: string };
  const text = (body.text ?? "").toString().trim().slice(0, 1200);
  if (!text) {
    return NextResponse.json({ error: "Empty text" }, { status: 400 });
  }

  const base = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const voice = body.voice || process.env.OPENAI_TTS_VOICE || "fable";
  const model = process.env.OPENAI_TTS_MODEL || "tts-1";

  try {
    const res = await fetch(`${base}/audio/speech`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        voice,
        input: text,
        response_format: "mp3",
        speed: 1.04,
      }),
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) {
      return NextResponse.json({ error: `TTS upstream ${res.status}` }, { status: 502 });
    }

    const audio = await res.arrayBuffer();
    return new NextResponse(audio, {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return NextResponse.json({ error: "TTS request failed" }, { status: 504 });
  }
}
