import json
from pathlib import Path

from django.core.management.base import BaseCommand
from django.utils.text import slugify

from apps.resources.models import Resource, ResourceCategory


class Command(BaseCommand):
    help = 'Seed all DDP1 categories and indexed faculty resources (from ddp1_resources.json).'

    def handle(self, *args, **options):
        fixture_path = Path(__file__).resolve().parents[2] / 'fixtures' / 'ddp1_resources.json'
        if not fixture_path.exists():
            self.stderr.write(self.style.ERROR(f'Fixture not found: {fixture_path}'))
            return

        payload = json.loads(fixture_path.read_text(encoding='utf-8'))

        cat_created = 0
        cat_map = {}
        for c in payload.get('categories', []):
            cat, created = ResourceCategory.objects.get_or_create(
                name=c['name'],
                defaults={
                    'slug': c.get('slug') or slugify(c['name']),
                    'description': c.get('description', ''),
                },
            )
            cat_map[cat.name] = cat
            if created:
                cat_created += 1

        res_created = 0
        for r in payload.get('resources', []):
            cat = cat_map.get(r.get('category_name', ''))
            _, created = Resource.objects.get_or_create(
                title=r['title'],
                defaults={
                    'category': cat,
                    'resource_type': r.get('resource_type', Resource.TYPE_PDF),
                    'source_url': r.get('source_url', ''),
                    'summary': r.get('summary', ''),
                    'extracted_text': r.get('extracted_text', ''),
                    'is_active': r.get('is_active', True),
                },
            )
            if created:
                res_created += 1

        self.stdout.write(
            self.style.SUCCESS(
                f'Seeded {cat_created} new category(ies) and {res_created} new resource(s). '
                f'Total active resources: {Resource.objects.filter(is_active=True).count()}'
            )
        )
