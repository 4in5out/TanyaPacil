from pathlib import Path

from django.http import FileResponse, HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404
from django.utils.text import slugify
from django.views.decorators.http import require_GET

from .models import Resource
from .services.pdf_generator import generate_resource_pdf


@require_GET
def resource_list_api(request):
    resources = (
        Resource.objects.filter(is_active=True)
        .select_related('category')
        .order_by('category__name', 'title')
    )
    data = [
        {
            'id': r.id,
            'title': r.title,
            'category': r.category.name if r.category else 'General',
            'resource_type': r.resource_type,
            'summary': r.summary,
            'source_url': r.source_url,
            'file_url': r.file.url if r.file else '',
            'download_url': f'/api/resources/{r.id}/download/',
            'indexed': bool(r.extracted_text),
        }
        for r in resources
    ]
    return JsonResponse({'resources': data})


@require_GET
def resource_detail_api(request, resource_id: int):
    resource = get_object_or_404(
        Resource.objects.select_related('category'),
        pk=resource_id,
        is_active=True,
    )
    return JsonResponse({
        'id': resource.id,
        'title': resource.title,
        'category': resource.category.name if resource.category else 'General',
        'resource_type': resource.resource_type,
        'summary': resource.summary,
        'source_url': resource.source_url,
        'file_url': resource.file.url if resource.file else '',
        'download_url': f'/api/resources/{resource.id}/download/',
        'content': resource.extracted_text or resource.summary or '',
    })


@require_GET
def resource_download_pdf(request, resource_id: int):
    resource = get_object_or_404(
        Resource.objects.select_related('category'),
        pk=resource_id,
        is_active=True,
    )
    safe_name = (slugify(resource.title) or f'resource-{resource.id}')[:90] + '.pdf'

    # If an original uploaded PDF exists on disk, download it directly
    if resource.file:
        try:
            file_path = Path(resource.file.path)
            if file_path.exists():
                return FileResponse(
                    file_path.open('rb'),
                    as_attachment=True,
                    filename=file_path.name,
                    content_type='application/pdf',
                )
        except Exception:
            pass

    # Otherwise generate a clean downloadable PDF from the indexed resource content
    pdf_bytes = generate_resource_pdf(
        title=resource.title,
        content=resource.extracted_text or resource.summary or resource.title,
        category=resource.category.name if resource.category else 'General',
        summary=resource.summary or '',
    )
    response = HttpResponse(pdf_bytes, content_type='application/pdf')
    response['Content-Disposition'] = f'attachment; filename="{safe_name}"'
    return response
