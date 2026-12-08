from typing import Any

from django.conf import settings

from .base import ChatInputPlugin, PluginContext
from .code_reader import CodeReaderPlugin

_DEFAULT_PLUGINS: list[ChatInputPlugin] = [
    CodeReaderPlugin(),
]


def get_active_plugins() -> list[ChatInputPlugin]:
    plugins: list[ChatInputPlugin] = []
    for plugin in _DEFAULT_PLUGINS:
        if plugin.name == 'code_reader' and not getattr(settings, 'ENABLE_CODE_READER_PLUGIN', True):
            continue
        if plugin.enabled:
            plugins.append(plugin)
    return plugins


def run_input_plugins(
    raw_message: str,
    code_snippet: dict[str, Any] | None = None,
) -> PluginContext:
    ctx = PluginContext(raw_message=raw_message, code_snippet=code_snippet)
    for plugin in get_active_plugins():
        ctx = plugin.process(ctx)
    return ctx
