from dataclasses import dataclass, field
from typing import Any


@dataclass
class PluginContext:
    """Shared context passed through chat input plugins."""

    raw_message: str
    code_snippet: dict[str, Any] | None = None
    question_text: str = ''
    display_markdown: str = ''
    rag_query: str = ''
    prompt_sections: list[str] = field(default_factory=list)
    metadata: dict[str, Any] = field(default_factory=dict)

    def __post_init__(self):
        if not self.question_text:
            self.question_text = self.raw_message
        if not self.display_markdown:
            self.display_markdown = self.raw_message
        if not self.rag_query:
            self.rag_query = self.raw_message


class ChatInputPlugin:
    """Base interface for TanyaPacil chat input plugins."""

    name: str = 'base'
    enabled: bool = True

    def process(self, ctx: PluginContext) -> PluginContext:
        return ctx
