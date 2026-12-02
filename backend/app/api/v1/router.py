from fastapi import APIRouter

from app.api.v1.endpoints import (
    alerts,
    analytics,
    audit_logs,
    auth,
    factories,
    jarvis,
    machines,
    predictions,
    reports,
    sensors,
    users,
    work_orders,
)

api_router = APIRouter()
api_router.include_router(auth.router)
api_router.include_router(users.router)
api_router.include_router(factories.router)
api_router.include_router(machines.router)
api_router.include_router(sensors.router)
api_router.include_router(predictions.router)
api_router.include_router(alerts.router)
api_router.include_router(work_orders.router)
api_router.include_router(analytics.router)
api_router.include_router(reports.router)
api_router.include_router(jarvis.router)
api_router.include_router(audit_logs.router)
