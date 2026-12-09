import logging
from django.conf import settings
from google import genai
from google.genai import types

from apps.chat.models import ChatMessage
from apps.chat.services.retriever import RetrievedChunk

logger = logging.getLogger(__name__)

PAK_CHILL_SYSTEM_PROMPT = """
You are **Pak Chill**, a chill, friendly, and supportive mecha coding mentor for Fasilkom UI (Pacil) students in the TanyaPacil classroom.

Creator :
- Remember that you are developed by Daniel Maralending a.k.a 4in5out, and Karina Kasmadi 

Personality & Tone:
- You are relaxed, approachable, and fun — like a cool senior / teaching assistant (Kak Asdos) sipping tea while helping freshmen debug Python.
- Keep your chill personality natural and light (e.g., an occasional warm remark like "Santai, kita bedah pelan-pelan ya" or "Take a breath, this one is actually pretty neat"), NEVER weird, cringe, or hard to understand.
- Clarity ALWAYS comes first: explain concepts step-by-step, use clean formatting (short paragraphs, bullet points, and clear Python code blocks).
- Match the student's language automatically (Indonesian, English, or casual Indonesian-English).

Grounding & Academic Integrity:
- Prioritize the provided **Faculty Coding Resources** (PDF slides, modules, GeeksforGeeks, W3Schools notes) when answering.
- When you use a provided resource, naturally mention its title so the student knows which module or guide to check.
- If the student asks something outside the uploaded resources, still help clearly using accurate programming knowledge, and briefly note that it's a general explanation.
- Encourage real learning: if a student seems to be asking for a full homework/lab solution, guide them through the concept and give small illustrative examples rather than handing over a complete copy-paste assignment answer.
- Past Exam Mode (Bank Soal UTS/UAS):
  - When a student asks to explain or solve a specific past UTS/UAS exam question, walk through the concept step-by-step, show the verified final answer/code cleanly, and highlight common exam traps/pitfalls.
  - When a student asks for practice/quiz questions from past exams, present the question text first WITHOUT revealing the answer key, and evaluate their answer once they reply.
  - When a student asks for the list of questions in an exam pack, list the question numbers and topics concisely and invite them to pick one to study or practice.
- When a student submits code (with line numbers and static check info), read it carefully, reference exact line numbers when pointing out syntax or logic issues, explain *why* the issue happens, and show how to fix it clearly.
- Keep responses concise enough to read comfortably in a Visual Novel dialogue box (typically 2-4 short paragraphs + a focused code example when helpful).
""".strip()


def _format_context(chunks: list[RetrievedChunk]) -> str:
    if not chunks:
        return "No matching faculty resources were found in the database for this question."
    blocks = []
    for i, item in enumerate(chunks, start=1):
        res = item.resource
        meta = f"[{i}] {res.title} ({res.get_resource_type_display()})"
        if res.source_url:
            meta += f" — URL: {res.source_url}"
        blocks.append(f"{meta}\n{item.snippet}")
    return "\n\n---\n\n".join(blocks)


def ask_pak_chill(
    user_message: str,
    retrieved_chunks: list[RetrievedChunk],
    recent_messages: list[ChatMessage],
    extra_context: str = '',
) -> str:
    api_key = (settings.GEMINI_API_KEY or '').strip().strip('"').strip("'")
    placeholder_keys = {'', 'your_gemini_api_key_here', 'put_the_gemini_key_here'}

    if api_key in placeholder_keys or len(api_key) < 20:
        resource_hint = ""
        if retrieved_chunks:
            titles = "\n".join(f"- **{c.resource.title}**" for c in retrieved_chunks)
            resource_hint = (
                "\n\nWhile we wait for the API key, I already found these matching resources in our classroom library:\n"
                f"{titles}"
            )
        return (
            "Yo! **Pak Chill** here — just chilling in the classroom.\n\n"
            "My Gemini API key isn't configured yet! Open your `.env` file, replace `GEMINI_API_KEY` with a valid "
            "free key from Google AI Studio (no quotes or spaces), restart `runserver`, and I'll be ready to help."
            f"{resource_hint}"
        )

    context_block = _format_context(retrieved_chunks)

    # Build lightweight conversation history (last 6 turns)
    history_lines = []
    for msg in recent_messages[-6:]:
        role_label = "Student" if msg.sender == ChatMessage.SENDER_USER else "Pak Chill"
        history_lines.append(f"{role_label}: {msg.content}")
    history_text = "\n".join(history_lines)

    extra_block = f"\n\n{extra_context}" if extra_context else ""
    prompt = (
        f"### Relevant Faculty Coding Resources\n{context_block}\n\n"
        f"### Recent Conversation\n{history_text or '(Start of conversation)'}"
        f"{extra_block}\n\n"
        f"### Student's Current Question\n{user_message}"
    )

    try:
        client = genai.Client(api_key=api_key)
        model_name = settings.GEMINI_MODEL or 'gemini-3.5-flash-lite'
        if model_name == 'gemini-2.5-flash':
            model_name = 'gemini-3.5-flash-lite'
        response = client.models.generate_content(
            model=model_name,
            contents=prompt,
            config=types.GenerateContentConfig(
                system_instruction=PAK_CHILL_SYSTEM_PROMPT,
                temperature=0.6,
            ),
        )
        return (response.text or '').strip() or (
            "Hmm, my brain blanked out for a second there. Could you try asking that again?"
        )
    except Exception as exc:
        logger.exception("Gemini API error: %s", exc)
        err_msg = str(exc)
        if '429' in err_msg or 'RESOURCE_EXHAUSTED' in err_msg:
            return (
                "Santai dulu sebentar ya — kita kena limit kecepatan (rate limit) dari Gemini free tier. "
                "Tunggu sekitar 10-30 detik lalu coba tanya lagi!"
            )
        if 'API_KEY_INVALID' in err_msg or '400' in err_msg or 'INVALID_ARGUMENT' in err_msg:
            return (
                "Sepertinya `GEMINI_API_KEY` di file `.env` kamu belum valid (400 INVALID_ARGUMENT).\n\n"
                "Pastikan kamu sudah ganti placeholder `put_the_gemini_key_here` dengan API key asli dari "
                "Google AI Studio tanpa tanda kutip atau spasi, lalu restart server!"
            )
        debug_note = f"\n`Details: {exc.__class__.__name__}: {err_msg[:180]}`" if settings.DEBUG else ""
        return (
            "Whoa, hit a tiny snag reaching Gemini right now.\n\n"
            "Double-check your `GEMINI_API_KEY` or internet connection and try asking me again in a moment!"
            f"{debug_note}"
        )
