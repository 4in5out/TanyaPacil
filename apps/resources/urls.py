from django.urls import path

from . import views

app_name = 'resources'

urlpatterns = [
    path('', views.resource_list_api, name='list_api'),
    path('<int:resource_id>/', views.resource_detail_api, name='detail_api'),
    path('<int:resource_id>/view/', views.resource_view_pdf, name='view_pdf'),
    path('<int:resource_id>/download/', views.resource_download_pdf, name='download_pdf'),
]
