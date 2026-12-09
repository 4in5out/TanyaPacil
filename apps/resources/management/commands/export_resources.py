import json
from pathlib import Path

from django.core.management.base import BaseCommand
from django.utils.text import slugify

from apps.resources.models import Resource, ResourceCategory


class Command(BaseCommand):
    help = 'Export all ResourceCategory and active Resource records to apps/resources/fixtures/ddp1_resources.json.'

    def add_arguments(self, parser):
        parser.add_argument(
            '--include-inactive',
            action='store_true',
            help='Also include inactive resources in the exported fixture.',
        )

    def handle(self, *args, **options):
        fixture_path = Path(__file__).resolve().parents[2] / 'fixtures' / 'ddp1_resources.json'
        fixture_path.parent.mkdir(parents=True, exist_ok=True)

        categories = [
            {
                'name': c.name,
                'slug': c.slug or slugify(c.name),
                'description': c.description or '',
            }
            for c in ResourceCategory.objects.all().order_by('name')
        ]

        qs = Resource.objects.select_related('category').order_by('category__name', 'title')
        if not options['include_inactive']:
            qs = qs.filter(is_active=True)

        resources = [
            {
                'title': r.title,
                'category_name': r.category.name if r.category else '',
                'resource_type': r.resource_type,
                'source_url': r.source_url or '',
                'summary': r.summary or '',
                'extracted_text': r.extracted_text or '',
                'is_active': r.is_active,
            }
            for r in qs
        ]

        payload = {
            'categories': categories,
            'resources': resources,
        }
        fixture_path.write_text(
            json.dumps(payload, ensure_ascii=False, indent=2) + '\n',
            encoding='utf-8',
        )
        self.stdout.write(
            self.style.SUCCESS(
                f'Exported {len(categories)} category(ies) and {len(resources)} resource(s) to {fixture_path}'
            )
        )
