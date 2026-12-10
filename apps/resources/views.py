from pathlib import Path

from django.http import FileResponse, Http404, HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404
from django.utils.text import slugify
from django.views.decorators.http import require_GET

from .models import Resource
from .services.pdf_generator import generate_resource_pdf


def _get_original_file_path(resource: Resource) -> Path | None:
    if not resource.file:
        return None
    try:
        file_path = Path(resource.file.path)
        if file_path.exists():
            return file_path
    except Exception:
        return None
    return None


@require_GET
def resource_list_api(request):
    resources = (
        Resource.objects.filter(is_active=True)
        .select_related('category')
        .order_by('category__name', 'title')
    )
    data = []
    for r in resources:
        has_original = _get_original_file_path(r) is not None
        data.append({
            'id': r.id,
            'title': r.title,
            'category': r.category.name if r.category else 'General',
            'resource_type': r.resource_type,
            'summary': r.summary,
            'source_url': r.source_url,
            'file_url': r.file.url if has_original else '',
            'has_original_file': has_original,
            'view_file_url': f'/api/resources/{r.id}/view/' if has_original else '',
            'download_url': f'/api/resources/{r.id}/download/',
            'indexed': bool(r.extracted_text),
        })
    return JsonResponse({'resources': data})


@require_GET
def resource_detail_api(request, resource_id: int):
    resource = get_object_or_404(
        Resource.objects.select_related('category'),
        pk=resource_id,
        is_active=True,
    )
    has_original = _get_original_file_path(resource) is not None
    return JsonResponse({
        'id': resource.id,
        'title': resource.title,
        'category': resource.category.name if resource.category else 'General',
        'resource_type': resource.resource_type,
        'summary': resource.summary,
        'source_url': resource.source_url,
        'file_url': resource.file.url if has_original else '',
        'has_original_file': has_original,
        'view_file_url': f'/api/resources/{resource.id}/view/' if has_original else '',
        'download_url': f'/api/resources/{resource.id}/download/',
        'content': resource.extracted_text or resource.summary or '',
    })


@require_GET
def resource_view_pdf(request, resource_id: int):
    resource = get_object_or_404(
        Resource.objects.select_related('category'),
        pk=resource_id,
        is_active=True,
    )
    file_path = _get_original_file_path(resource)
    if file_path is None:
        raise Http404('Original PDF file not found on server.')
    return FileResponse(
        file_path.open('rb'),
        as_attachment=False,
        filename=file_path.name,
        content_type='application/pdf',
    )


@require_GET
def resource_download_pdf(request, resource_id: int):
    resource = get_object_or_404(
        Resource.objects.select_related('category'),
        pk=resource_id,
        is_active=True,
    )
    safe_name = (slugify(resource.title) or f'resource-{resource.id}')[:90] + '.pdf'

    # If an original uploaded PDF exists on disk, download it directly
    file_path = _get_original_file_path(resource)
    if file_path is not None:
        return FileResponse(
            file_path.open('rb'),
            as_attachment=True,
            filename=file_path.name,
            content_type='application/pdf',
        )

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
