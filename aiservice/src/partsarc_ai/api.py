"""Private local inference API. Bind to 127.0.0.1 for development."""

from __future__ import annotations

import os
from threading import BoundedSemaphore

from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool

from .inference import inspect, model_status


app = FastAPI(title="PartsArc Vehicle Inspection", version="0.1.0", docs_url=None, redoc_url=None)
_inference_slots = BoundedSemaphore(2)


def _authorize(token: str | None) -> None:
    expected = os.getenv("AI_SERVICE_TOKEN", "")
    if expected:
        import hmac
        if not token or not hmac.compare_digest(token, expected):
            raise HTTPException(401, "Inference service authentication failed")


@app.get("/health")
def health() -> dict:
    models = model_status()
    return {"service": "partsarc-ai", "ready": models[0]["available"], "models": models}


@app.get("/models")
def models(x_ai_service_token: str | None = Header(default=None)) -> dict:
    _authorize(x_ai_service_token)
    return {"models": model_status()}


async def _run(model: str, image: UploadFile, angle: str, threshold: float, token: str | None) -> dict:
    _authorize(token)
    if image.content_type not in {"image/jpeg", "image/png"}:
        raise HTTPException(415, "Upload a JPEG or PNG image")
    data = await image.read(5 * 1024 * 1024 + 1)
    if not data or len(data) > 5 * 1024 * 1024:
        raise HTTPException(413, "Image must be between 1 byte and 5 MiB")
    if not _inference_slots.acquire(blocking=False):
        raise HTTPException(429, "Inference service is busy; retry shortly")
    try:
        try:
            return await run_in_threadpool(inspect, data, model, angle, threshold)
        except FileNotFoundError as error:
            raise HTTPException(503, str(error)) from error
        except ValueError as error:
            raise HTTPException(400, str(error)) from error
    finally:
        _inference_slots.release()


@app.post("/inspect/{model}")
async def inspect_model(model: str, image: UploadFile = File(...), angle: str = Form("unspecified"),
                        threshold: float = Form(0.30), x_ai_service_token: str | None = Header(default=None)) -> dict:
    if model not in {"damage", "parts", "tyres"}:
        raise HTTPException(404, "Inspection model not found")
    return await _run(model, image, angle, threshold, x_ai_service_token)


@app.post("/inspect")
async def inspect_default(image: UploadFile = File(...), angle: str = Form("unspecified"),
                          threshold: float = Form(0.30), x_ai_service_token: str | None = Header(default=None)) -> dict:
    return await _run("damage", image, angle, threshold, x_ai_service_token)
