from django.urls import path

from routing import views

urlpatterns = [
    path("health/", views.health, name="health"),
    path("geocode/", views.geocode, name="geocode"),
    path("routes/analyze/", views.analyze, name="analyze-routes"),
]
