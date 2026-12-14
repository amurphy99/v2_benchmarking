import os
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'backend.settings')

# Needs to be done before we can import QueryAuthMiddleware
import django
django.setup() 

from channels.routing             import ProtocolTypeRouter, URLRouter
from django.core.asgi             import get_asgi_application
from chat_app.websocket.routing   import websocket_urlpatterns
from chat_app.services.middleware import QueryAuthMiddleware
from chat_app.services.activity_services.profiling_runner import ProfilingBackgroundApp
from chat_app.services.activity_services.activity_compilation_runner import ActivityCompilationBackgroundApp

# Recover queued profiling and instruction compilation in the existing backend.
application = ActivityCompilationBackgroundApp(ProfilingBackgroundApp(ProtocolTypeRouter({
    "http"     : get_asgi_application(),
    "websocket": QueryAuthMiddleware(URLRouter(websocket_urlpatterns)),
})))
