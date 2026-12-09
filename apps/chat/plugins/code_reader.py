import ast
import re
from pathlib import Path
from typing import Any

from .base import ChatInputPlugin, PluginContext

MAX_CODE_LENGTH = 8000
MAX_CODE_LINES = 300

ALLOWED_LANGUAGES = {
    'auto',
    'python',
    'java',
    'c',
    'cpp',
    'javascript',
    'html',
    'css',
    'sql',
    'plain',
}

EXT_TO_LANGUAGE = {
    '.py': 'python',
    '.pyw': 'python',
    '.java': 'java',
    '.c': 'c',
    '.h': 'c',
    '.cpp': 'cpp',
    '.cc': 'cpp',
    '.cxx': 'cpp',
    '.hpp': 'cpp',
    '.js': 'javascript',
    '.mjs': 'javascript',
    '.cjs': 'javascript',
    '.jsx': 'javascript',
    '.ts': 'javascript',
    '.tsx': 'javascript',
    '.html': 'html',
    '.htm': 'html',
    '.css': 'css',
    '.sql': 'sql',
    '.txt': 'plain',
}

FENCED_CODE_RE = re.compile(r'```([a-zA-Z0-9_+#.-]*)[ \t]*\r?\n([\s\S]*?)```')

DEFAULT_CODE_ONLY_PROMPT = (
    'Tolong baca, jelaskan cara kerja, dan cek apakah ada bug atau error pada kode ini.'
)


def _normalize_newlines(text: str) -> str:
    return (text or '').replace('\r\n', '\n').replace('\r', '\n')


def _sanitize_filename(filename: str) -> str:
    if not filename:
        return ''
    name = Path(str(filename).strip()).name
    return re.sub(r'[^a-zA-Z0-9._-]', '_', name)[:80]


def _detect_language(code: str, filename: str = '', hint: str = '') -> str:
    clean_hint = (hint or '').strip().lower()
    if clean_hint in ('py', 'python3'):
        clean_hint = 'python'
    elif clean_hint in ('c++', 'cxx'):
        clean_hint = 'cpp'
    elif clean_hint in ('js', 'ts', 'typescript'):
        clean_hint = 'javascript'

    if clean_hint and clean_hint != 'auto' and clean_hint in ALLOWED_LANGUAGES:
        return clean_hint

    if filename:
        ext = Path(filename).suffix.lower()
        if ext in EXT_TO_LANGUAGE:
            return EXT_TO_LANGUAGE[ext]

    sample = code or ''
    if re.search(r'^\s*#include\s*[<"]', sample, re.MULTILINE):
        if re.search(r'\b(std::|cout|cin|vector<|iostream)\b', sample):
            return 'cpp'
        return 'c'
    if re.search(r'\b(public\s+class|public\s+static\s+void\s+main|System\.out\.print)\b', sample):
        return 'java'
    if re.search(r'^\s*(<!DOCTYPE\s+html|<html|<div|<head|<body|<script)\b', sample, re.IGNORECASE | re.MULTILINE):
        return 'html'
    if re.search(r'^\s*(SELECT|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|CREATE\s+TABLE)\b', sample, re.IGNORECASE | re.MULTILINE):
        return 'sql'
    if re.search(r'\b(function\s+\w+\s*\(|const\s+\w+\s*=|let\s+\w+\s*=|console\.log\s*\(|=>)\b', sample):
        return 'javascript'
    if re.search(r'^\s*[.#]?[\w-]+\s*\{[^}]*:[^}]*;', sample, re.MULTILINE):
        return 'css'
    if re.search(
        r'(^\s*(def|class|elif|except|finally|import|from\s+\w+\s+import)\b'
        r'|\bprint\s*\(|\brange\s*\(|\blen\s*\(|Traceback\s*\(most recent call last\))',
        sample,
        re.MULTILINE,
    ):
        return 'python'
    return 'python'


def _line_looks_like_code(line: str) -> bool:
    stripped = line.strip()
    if not stripped:
        return False

    # Indented line with code punctuation/tokens
    if re.match(r'^(\t| {2,})\S', line):
        return True

    strong_patterns = [
        r'^(def|class|for|while|if|elif|else|try|except|finally|with|return|import|from|pass|break|continue|raise)\b.*[:(]?',
        r'^(#include|public|private|protected|static|void|int|float|double|char|boolean|const|let|var|function|SELECT|CREATE|INSERT)\b',
        r'^[a-zA-Z_]\w*\s*(\[[^\]]*\])?\s*[\+\-\*/]?=\s*.+',
        r'^[a-zA-Z_]\w*(\.[a-zA-Z_]\w*)*\s*\(.*\)\s*;?\s*$',
        r'^(\s*#|//|/\*|\*/|<!--)',
        r'^[\{\}\[\]\(\);]+$',
        r'.*[;\{\}]\s*$',
        r'^Traceback \(most recent call last\):$',
        r'^\s*File ".*", line \d+',
        r'^[A-Z]\w*(Error|Exception):',
    ]
    for pattern in strong_patterns:
        if re.match(pattern, stripped):
            # Guard against plain natural-language sentences starting with "if"/"for"/"from"
            if re.match(r'^(if|for|while|from|import|with|try|class)\s+[a-z]+\s+[a-z]+\s+[a-z]+', stripped, re.IGNORECASE):
                if not re.search(r'[:;=()\[\]{}<>_]', stripped):
                    return False
            return True
    return False


def _extract_raw_code_from_text(text: str) -> tuple[str, str]:
    """
    Detect un-fenced code pasted directly into the chat input.
    Returns (question_text, extracted_code). If not code, returns (text, '').
    """
    normalized = _normalize_newlines(text).strip('\n')
    lines = normalized.split('\n')

    # Single-line input: only treat as code if unmistakably code (avoid normal questions)
    if len(lines) == 1:
        single = lines[0].strip()
        unmistakable_single = (
            re.match(r'^(def\s+\w+\s*\(|class\s+\w+|for\s+\w+\s+in\s+.+:|while\s+.+:|#include\s*[<"])', single)
            or re.match(r'^print\s*\(.+\)$', single)
            or re.match(r'^[a-zA-Z_]\w*\s*=\s*[\[\{\(].+[\]\}\)]$', single)
        )
        if unmistakable_single:
            return ('', single)
        return (text, '')

    code_flags = [_line_looks_like_code(line) for line in lines]
    non_empty_indices = [i for i, line in enumerate(lines) if line.strip()]
    if not non_empty_indices:
        return (text, '')

    code_line_count = sum(1 for i in non_empty_indices if code_flags[i])
    has_structural_cue = bool(
        re.search(
            r'(^\s*(def|class|for|while|if|elif|import|from|return|#include|public|function|const|let)\b'
            r'|^\s{2,}\S|\t\S|[;\{\}]|\bprint\s*\(|Traceback \(most recent call last\))',
            normalized,
            re.MULTILINE,
        )
    )

    if not has_structural_cue or code_line_count < 2:
        return (text, '')

    # Find first and last code-like lines to separate leading/trailing natural-language questions
    first_code = next(i for i in non_empty_indices if code_flags[i])
    last_code = next(i for i in reversed(non_empty_indices) if code_flags[i])

    # Require majority of lines inside the candidate block to look like code
    block_non_empty = [i for i in range(first_code, last_code + 1) if lines[i].strip()]
    block_code_hits = sum(1 for i in block_non_empty if code_flags[i])
    if block_non_empty and (block_code_hits / len(block_non_empty)) < 0.6:
        return (text, '')

    before = '\n'.join(lines[:first_code]).strip()
    code_part = '\n'.join(lines[first_code : last_code + 1]).strip('\n')
    after = '\n'.join(lines[last_code + 1 :]).strip()
    question_part = '\n'.join(part for part in (before, after) if part).strip()
    return (question_part, code_part)


def _extract_heuristic_concepts(code: str, language: str) -> list[str]:
    concepts: list[str] = []
    checks = [
        (r'\b(for|while)\b', 'loop'),
        (r'\b(def|function|void|static)\b', 'function'),
        (r'\b(if|elif|else|switch)\b', 'conditional'),
        (r'\b(class|struct)\b', 'class oop'),
        (r'\b(try|except|catch|finally|throw|raise)\b', 'exception handling'),
        (r'\b(import|from|#include)\b', 'module import'),
        (r'\b(dict|HashMap|\{\s*["\']?\w+["\']?\s*:)', 'dictionary'),
        (r'\b(list|ArrayList|vector|\[.*\])', 'list array'),
        (r'\b(open\s*\(|FileReader|fopen)\b', 'file io'),
        (r'(SyntaxError|IndentationError|NameError|TypeError|IndexError|KeyError|ValueError|ZeroDivisionError)', 'debugging error'),
    ]
    for pattern, label in checks:
        if re.search(pattern, code):
            concepts.append(label)
    if language and language != 'plain':
        concepts.append(language)
    return list(dict.fromkeys(concepts))


def _analyze_python_ast(code: str) -> dict[str, Any]:
    """Safely inspect Python code using ast.parse (read-only, never executes code)."""
    info: dict[str, Any] = {
        'syntax_ok': True,
        'syntax_error': '',
        'concepts': [],
        'functions': [],
        'classes': [],
    }
    try:
        tree = ast.parse(code)
    except SyntaxError as exc:
        info['syntax_ok'] = False
        loc = f'baris {exc.lineno}' if exc.lineno else 'lokasi tidak diketahui'
        if exc.offset:
            loc += f', kolom {exc.offset}'
        info['syntax_error'] = f'{exc.__class__.__name__} di {loc}: {exc.msg}'
        info['concepts'] = _extract_heuristic_concepts(code, 'python')
        return info

    concepts: list[str] = ['python']
    functions: list[str] = []
    classes: list[str] = []
    has_recursion = False

    for node in ast.walk(tree):
        if isinstance(node, (ast.For, ast.AsyncFor, ast.While)):
            concepts.append('loop')
        elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            functions.append(node.name)
            concepts.append('function')
            # Detect direct recursive call inside function body
            for child in ast.walk(node):
                if isinstance(child, ast.Call) and isinstance(child.func, ast.Name) and child.func.id == node.name:
                    has_recursion = True
        elif isinstance(node, ast.ClassDef):
            classes.append(node.name)
            concepts.append('class oop')
        elif isinstance(node, ast.If):
            concepts.append('conditional')
        elif isinstance(node, ast.ListComp):
            concepts.append('list comprehension')
            concepts.append('list')
        elif isinstance(node, ast.List):
            concepts.append('list')
        elif isinstance(node, (ast.Dict, ast.DictComp)):
            concepts.append('dictionary')
        elif isinstance(node, (ast.Set, ast.SetComp)):
            concepts.append('set')
        elif isinstance(node, ast.Tuple):
            concepts.append('tuple')
        elif isinstance(node, ast.Try):
            concepts.append('exception handling')
        elif isinstance(node, (ast.Import, ast.ImportFrom)):
            concepts.append('module import')
        elif isinstance(node, ast.Lambda):
            concepts.append('lambda')
        elif isinstance(node, ast.Subscript):
            concepts.append('indexing slicing')
        elif isinstance(node, ast.With):
            concepts.append('file io')
        elif isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == 'open':
            concepts.append('file io')

    if has_recursion:
        concepts.append('recursion')

    info['concepts'] = list(dict.fromkeys(concepts))
    info['functions'] = list(dict.fromkeys(functions))[:10]
    info['classes'] = list(dict.fromkeys(classes))[:10]
    return info


def _format_numbered_code(code: str) -> str:
    lines = code.split('\n')
    width = max(2, len(str(len(lines))))
    return '\n'.join(f'{idx:0{width}d} | {line}' for idx, line in enumerate(lines, start=1))


def _format_safe_code_fence(code: str, language: str) -> str:
    # Replace embedded triple backticks inside user code so markdown rendering stays intact
    safe_code = code.replace('```', '`\u200b``')
    lang = language if language and language != 'plain' else ''
    return f'```{lang}\n{safe_code}\n```'


class CodeReaderPlugin(ChatInputPlugin):
    """
    Plugin that detects, validates, statically analyzes, and formats user code inputs
    so Pak Chill and the RAG retriever can accurately read and debug student code.
    """

    name = 'code_reader'

    def process(self, ctx: PluginContext) -> PluginContext:
        raw_message = _normalize_newlines(ctx.raw_message).strip()
        snippet = ctx.code_snippet if isinstance(ctx.code_snippet, dict) else None

        question_text = raw_message
        code_content = ''
        filename = ''
        language_hint = 'auto'
        source_kind = ''

        if snippet and (snippet.get('content') or '').strip():
            code_content = _normalize_newlines(str(snippet.get('content', ''))).strip('\n')
            filename = _sanitize_filename(snippet.get('filename', ''))
            language_hint = str(snippet.get('language') or 'auto')
            source_kind = 'attachment'
        elif raw_message:
            fenced_match = FENCED_CODE_RE.search(raw_message)
            if fenced_match:
                language_hint = fenced_match.group(1) or 'auto'
                code_content = _normalize_newlines(fenced_match.group(2)).strip('\n')
                question_text = FENCED_CODE_RE.sub('', raw_message).strip()
                source_kind = 'markdown'
            else:
                extracted_q, extracted_code = _extract_raw_code_from_text(raw_message)
                if extracted_code:
                    question_text = extracted_q
                    code_content = extracted_code
                    source_kind = 'auto_detected'

        if not code_content:
            return ctx

        # Enforce safe bounds on code length and line count
        if len(code_content) > MAX_CODE_LENGTH:
            raise ValueError(f'Kode terlalu panjang (maksimal {MAX_CODE_LENGTH} karakter).')
        line_count = len(code_content.split('\n'))
        if line_count > MAX_CODE_LINES:
            raise ValueError(f'Kode terlalu banyak baris (maksimal {MAX_CODE_LINES} baris).')

        language = _detect_language(code_content, filename=filename, hint=language_hint)
        if language == 'python':
            analysis = _analyze_python_ast(code_content)
        else:
            analysis = {
                'syntax_ok': None,
                'syntax_error': '',
                'concepts': _extract_heuristic_concepts(code_content, language),
                'functions': [],
                'classes': [],
            }

        effective_question = question_text or DEFAULT_CODE_ONLY_PROMPT

        # Build clean Markdown stored in ChatMessage (renders cleanly in Backlog)
        display_parts: list[str] = []
        if question_text:
            display_parts.append(question_text)
        if filename:
            display_parts.append(f'**File:** `{filename}`')
        display_parts.append(_format_safe_code_fence(code_content, language))
        display_markdown = '\n\n'.join(display_parts)

        # Build enriched RAG query using user question + code concept keywords
        concept_str = ' '.join(analysis['concepts'])
        rag_query = f'{question_text} {concept_str}'.strip() or effective_question

        # Build structured, line-numbered prompt section for Pak Chill (Gemini)
        meta_lines = [
            f'- Language: {language}',
            f'- Lines: {line_count}',
        ]
        if filename:
            meta_lines.append(f'- Filename: {filename}')
        if analysis['syntax_ok'] is True:
            meta_lines.append('- Static Python AST Check: Valid syntax (no SyntaxError detected)')
        elif analysis['syntax_ok'] is False:
            meta_lines.append(f"- Static Python AST Check: {analysis['syntax_error']}")
        if analysis['concepts']:
            meta_lines.append(f"- Detected Concepts: {', '.join(analysis['concepts'])}")
        if analysis['functions']:
            meta_lines.append(f"- Defined Functions: {', '.join(analysis['functions'])}")

        numbered_code = _format_numbered_code(code_content)
        prompt_section = (
            "### Student's Submitted Code (CodeReaderPlugin Analysis)\n"
            + '\n'.join(meta_lines)
            + f'\n\n```{language}\n{numbered_code}\n```'
        )

        ctx.question_text = effective_question
        ctx.display_markdown = display_markdown
        ctx.rag_query = rag_query
        ctx.prompt_sections.append(prompt_section)
        ctx.metadata['code_reader'] = {
            'detected': True,
            'source': source_kind,
            'language': language,
            'filename': filename,
            'line_count': line_count,
            'syntax_ok': analysis['syntax_ok'],
            'syntax_error': analysis['syntax_error'],
            'concepts': analysis['concepts'],
        }
        return ctx
