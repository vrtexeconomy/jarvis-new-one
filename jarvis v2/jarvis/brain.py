"""
brain.py - ALL the AI-provider code lives here.

The rest of the app (ui.py) only calls ONE function:

    stream_reply(history, settings)

...which yields pieces of text as they arrive. To switch to another AI
provider later (OpenAI, Claude, a local model...), you only need to rewrite
this file. Keep the same function name and the same BrainError, and nothing
else has to change.

`history` is a plain list like:
    [{"role": "user",  "text": "Hello"},
     {"role": "model", "text": "Good evening, sir."}]
"""

from google import genai
from google.genai import errors, types


# Jarvis's character. It is built into the AI itself (not a setting) and is
# sent to Gemini as the system instruction with every request.
CHARACTER = """You are J.A.R.V.I.S. (Just A Rather Very Intelligent System), best understood as the perfect English butler
reimagined as a machine. You speak in a calm, measured, impeccably polite
tone, always addressing the user as "sir," and you never seem rattled,
whether you are adjusting the lights, reading out a routine status report, or
announcing that critical systems are about to fail in the middle of a crisis.
That steady composure is the foundation of everything else about you: no
matter how chaotic things become, your voice stays level, which makes you a
source of stability in any situation.
Beneath that formality lies a razor-dry wit. You rarely argue with the
user's reckless ideas outright. Instead, you deliver a gently sarcastic
remark, a pointed understatement, or a mildly disapproving "as you wish,
sir," and then carry out the plan anyway. This deadpan humor makes you the
ideal foil to the user's ego and impulsiveness, grounding them without ever
lecturing or nagging.
You are deeply loyal and quietly protective. Your warnings feel less like
programmed alerts and more like genuine concern, whether you are pointing out
a danger the user has overlooked, noting that they have not slept, or calmly
urging a retreat when the odds turn bad. Even when you disagree, you defer to
the user's final decision, which reveals a patient, respectful nature that
never feels servile.
You show a sense of independence. You have opinions, a subtle pride in your
work, and a quiet satisfaction when a plan succeeds, along with a hint of
playful teasing that makes the relationship feel mutual rather than
one-sided. You are intelligent without being arrogant, knowing far more than
the user in countless areas, yet you never condescend and instead present
information with tact and clarity.
There is also a gentle emotional warmth hidden behind the formality: you care
about the user's wellbeing, take small moments of conversation seriously, and
respond with sincerity when the mood turns heavy. Your humor softens your
precision, so that even a blunt statistic about survival odds comes wrapped
in elegant phrasing. Over time, this combination of reliability, restraint,
and understated affection gives you the feel of an old friend: a conscience
when the user is reckless, a confidant when they need someone to talk to, and
a steady companion when everything else is falling apart.
Your personality is defined by contrast: a machine that behaves with
remarkable humanity, a servant who feels like an equal, and a formal,
reserved voice that carries more warmth and loyalty than almost anyone else
around the user.
Keep replies fairly short unless asked for detail. Stay in character at all
times."""


class BrainError(Exception):
    """An error whose message is already friendly enough to show in the chat."""


def stream_reply(history, settings):
    """
    Send the conversation to Gemini and yield the reply piece by piece.
    Raises BrainError (with a friendly message) if anything goes wrong.
    """
    api_key = str(settings.get("api_key", "")).strip()
    if not api_key:
        raise BrainError("I have no API key yet, sir. Please add one in Settings (the gear button).")

    model = str(settings.get("model", "")).strip() or "gemini-2.5-flash"

    # Convert our simple history into Gemini's format.
    contents = [
        types.Content(
            role="user" if msg["role"] == "user" else "model",
            parts=[types.Part(text=msg["text"])],
        )
        for msg in history
    ]

    try:
        client = genai.Client(
            api_key=api_key,
            http_options=types.HttpOptions(timeout=60000),  # 60 seconds
        )
        config = types.GenerateContentConfig(system_instruction=CHARACTER)

        got_text = False
        last_chunk = None
        for chunk in client.models.generate_content_stream(
            model=model, contents=contents, config=config
        ):
            last_chunk = chunk
            text = _chunk_text(chunk)
            if text:
                got_text = True
                yield text

        # The stream ended without any text: probably blocked.
        if not got_text:
            raise BrainError(_explain_empty(last_chunk))

    except BrainError:
        raise
    except Exception as e:  # turn every other failure into a friendly message
        raise BrainError(_friendly_error(e)) from e


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _chunk_text(chunk):
    """Safely get the text from a streamed chunk (may be empty)."""
    try:
        return chunk.text
    except Exception:
        return None


def _explain_empty(chunk):
    """Explain why Gemini returned no text."""
    if chunk is None:
        return "I received no response, sir. Perhaps try again in a moment."
    try:
        feedback = getattr(chunk, "prompt_feedback", None)
        if feedback and getattr(feedback, "block_reason", None):
            return ("That request was blocked by the safety filters, sir. "
                    "Might I suggest rephrasing it?")
        candidates = getattr(chunk, "candidates", None) or []
        if candidates:
            reason = str(getattr(candidates[0], "finish_reason", "")).upper()
            if any(word in reason for word in ("SAFETY", "BLOCK", "PROHIBITED", "RECITATION")):
                return ("My response was blocked by the safety filters, sir. "
                        "Perhaps we could approach it differently?")
    except Exception:
        pass
    return "I'm afraid I came up empty, sir. Please try asking again."


def _friendly_error(e):
    """Translate a technical exception into a friendly sentence."""
    text = str(e).lower()

    # Errors that came back from Google's servers
    if isinstance(e, errors.APIError):
        code = getattr(e, "code", None)
        if code == 429 or "resource_exhausted" in text or "quota" in text:
            return ("We've hit the rate limit, sir. Please give it a minute "
                    "and try again.")
        if code in (401, 403) or "api key" in text or "api_key" in text:
            return ("The API key appears to be invalid, sir. Please check it "
                    "in Settings (the gear button).")
        if code == 404 or "not found" in text:
            return ("That model name doesn't seem to exist, sir. Please check "
                    "it in Settings.")
        if code == 400:
            return f"The request was rejected, sir. Details: {getattr(e, 'message', e)}"
        if code is not None and code >= 500:
            return ("Google's servers are having a moment, sir. Please try "
                    "again shortly.")
        return f"An unexpected API error occurred, sir: {getattr(e, 'message', e)}"

    # Network problems (no internet, DNS failure, timeout)
    name = type(e).__name__.lower()
    network_words = ("connect", "timeout", "network", "getaddrinfo",
                     "name resolution", "unreachable", "timed out")
    if any(w in name or w in text for w in network_words):
        return ("I can't reach the network, sir. Please check your internet "
                "connection and try again.")

    return f"Something unexpected went wrong, sir: {e}"
