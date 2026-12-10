import json
import time
from pathlib import Path

from django.conf import settings
from django.http import JsonResponse
from django.shortcuts import render
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_GET, require_POST

from .models import ChatMessage, ChatSession
from .plugins import run_input_plugins
from .plugins.code_reader import MAX_CODE_LENGTH
from .services.gemini_client import ask_pak_chill
from .services.retriever import retrieve_relevant_resources


def _find_custom_asset(rel_folder: str, base_name: str, extensions: tuple[str, ...]) -> str:
    """Detect drop-in custom art/audio files under static/assets/ automatically."""
    static_root = Path(settings.BASE_DIR) / 'static' / 'assets' / rel_folder
    for ext in extensions:
        candidate = static_root / f"{base_name}.{ext}"
        if candidate.exists():
            return f"{settings.STATIC_URL}assets/{rel_folder}/{base_name}.{ext}"
    return ''


def _get_or_create_session(request) -> ChatSession:
    session_key = request.session.get('pak_chill_session_key')
    if session_key:
        session = ChatSession.objects.filter(session_key=session_key).first()
        if session:
            return session
    session = ChatSession.objects.create(title='Classroom Study Session')
    request.session['pak_chill_session_key'] = str(session.session_key)
    return session


@ensure_csrf_cookie
def index(request):
    session = _get_or_create_session(request)
    bgm_exts = ('mp3', 'ogg', 'webm', 'wav')
    bgm_menu_audio = _find_custom_asset('audio', 'bgm_menu', bgm_exts)
    bgm_classroom_audio = (
        _find_custom_asset('audio', 'bgm_classroom', bgm_exts)
        or _find_custom_asset('audio', 'bgm', bgm_exts)
    )
    custom_assets = {
        'bg_video': _find_custom_asset('bg', 'classroom', ('mp4', 'webm')),
        'bg_image': _find_custom_asset('bg', 'classroom', ('webp', 'gif', 'png', 'jpg', 'jpeg')),
        'mascot_idle': _find_custom_asset('mascot', 'idle', ('webp', 'gif', 'png')),
        'mascot_thinking': _find_custom_asset('mascot', 'thinking', ('webp', 'gif', 'png')),
        'mascot_found': _find_custom_asset('mascot', 'found', ('webp', 'gif', 'png')),
        'mascot_answering': _find_custom_asset('mascot', 'answering', ('webp', 'gif', 'png')),
        'mascot_table': _find_custom_asset('mascot', 'table', ('webp', 'gif', 'png')),
        'bgm_menu_audio': bgm_menu_audio,
        'bgm_classroom_audio': bgm_classroom_audio,
        'bgm_audio': bgm_classroom_audio,
        'voice_audio': _find_custom_asset('audio', 'voice_blip', ('webm', 'wav', 'mp3', 'ogg')),
    }
    return render(
        request,
        'chat/index.html',
        {
            'session_key': str(session.session_key),
            'custom_assets': custom_assets,
            'asset_version': str(int(time.time())) if settings.DEBUG else '4',
        },
    )


MAX_MESSAGE_LENGTH = 2000
RATE_LIMIT_WINDOW_SECONDS = 60
RATE_LIMIT_MAX_REQUESTS = 15


def _is_rate_limited(request) -> bool:
    now = time.time()
    timestamps = [
        ts for ts in request.session.get('pak_chill_req_times', [])
        if now - ts < RATE_LIMIT_WINDOW_SECONDS
    ]
    if len(timestamps) >= RATE_LIMIT_MAX_REQUESTS:
        request.session['pak_chill_req_times'] = timestamps
        return True
    timestamps.append(now)
    request.session['pak_chill_req_times'] = timestamps
    return False


@require_POST
def send_message_api(request):
    if _is_rate_limited(request):
        return JsonResponse(
            {'error': 'Santai dulu sebentar ya — kamu kirim terlalu banyak pertanyaan dalam 1 menit. Tunggu sebentar lalu coba lagi!'},
            status=429,
        )

    try:
        payload = json.loads(request.body.decode('utf-8'))
    except (json.JSONDecodeError, UnicodeDecodeError):
        return JsonResponse({'error': 'Invalid JSON payload.'}, status=400)

    user_text = (payload.get('message') or '').strip()
    raw_snippet = payload.get('code_snippet')
    if raw_snippet is not None and not isinstance(raw_snippet, dict):
        return JsonResponse({'error': 'Invalid code_snippet format.'}, status=400)

    has_code_snippet = bool(raw_snippet and str(raw_snippet.get('content') or '').strip())
    if not user_text and not has_code_snippet:
        return JsonResponse({'error': 'Message or code cannot be empty.'}, status=400)

    max_raw_message = MAX_MESSAGE_LENGTH + MAX_CODE_LENGTH
    if len(user_text) > max_raw_message:
        return JsonResponse(
            {'error': f'Message is too long (max {max_raw_message} characters including code).'},
            status=400,
        )

    try:
        plugin_ctx = run_input_plugins(user_text, code_snippet=raw_snippet)
    except ValueError as exc:
        return JsonResponse({'error': str(exc)}, status=400)

    code_meta = plugin_ctx.metadata.get('code_reader')
    if not code_meta and len(user_text) > MAX_MESSAGE_LENGTH:
        return JsonResponse(
            {'error': f'Message is too long (max {MAX_MESSAGE_LENGTH} characters).'},
            status=400,
        )
    if code_meta and len(plugin_ctx.question_text) > MAX_MESSAGE_LENGTH:
        return JsonResponse(
            {'error': f'Question text is too long (max {MAX_MESSAGE_LENGTH} characters).'},
            status=400,
        )

    session = _get_or_create_session(request)

    # Fetch recent messages before saving the new one so we don't duplicate it in the prompt
    recent_messages = list(session.messages.order_by('-created_at')[:6])
    recent_messages.reverse()

    ChatMessage.objects.create(
        session=session,
        sender=ChatMessage.SENDER_USER,
        content=plugin_ctx.display_markdown,
    )

    if session.title == 'Classroom Study Session':
        if code_meta and code_meta.get('filename') and not user_text:
            session.title = f"Code: {code_meta['filename']}"[:60]
        else:
            session.title = plugin_ctx.question_text[:60]
        session.save(update_fields=['title', 'updated_at'])

    retrieved = retrieve_relevant_resources(plugin_ctx.rag_query, top_k=4)
    extra_context = '\n\n'.join(plugin_ctx.prompt_sections)
    reply_text = ask_pak_chill(
        plugin_ctx.question_text,
        retrieved,
        recent_messages,
        extra_context=extra_context,
    )

    bot_msg = ChatMessage.objects.create(
        session=session,
        sender=ChatMessage.SENDER_BOT,
        content=reply_text,
    )

    unique_resources = []
    seen_ids = set()
    for chunk in retrieved:
        if chunk.resource.id not in seen_ids:
            seen_ids.add(chunk.resource.id)
            unique_resources.append(chunk.resource)

    if unique_resources:
        bot_msg.cited_resources.set(unique_resources)

    citations = [
        {
            'id': r.id,
            'title': r.title,
            'resource_type': r.resource_type,
            'source_url': r.source_url,
            'file_url': r.file.url if r.file else '',
        }
        for r in unique_resources
    ]

    return JsonResponse({
        'reply': reply_text,
        'citations': citations,
        'session_key': str(session.session_key),
        'message_id': bot_msg.id,
        'code_analysis': code_meta,
    })


@require_GET
def history_api(request):
    session = _get_or_create_session(request)
    msgs = session.messages.prefetch_related('cited_resources').all()
    history = [
        {
            'id': m.id,
            'sender': m.sender,
            'content': m.content,
            'created_at': m.created_at.strftime('%H:%M'),
            'citations': [
                {
                    'title': r.title,
                    'resource_type': r.resource_type,
                    'source_url': r.source_url,
                    'file_url': r.file.url if r.file else '',
                }
                for r in m.cited_resources.all()
            ],
        }
        for m in msgs
    ]
    return JsonResponse({'session_key': str(session.session_key), 'messages': history})


@require_POST
def reset_session_api(request):
    session = ChatSession.objects.create(title='Classroom Study Session')
    request.session['pak_chill_session_key'] = str(session.session_key)
    return JsonResponse({'session_key': str(session.session_key), 'status': 'reset'})
