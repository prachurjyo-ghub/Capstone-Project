# PartsArc AI inference service

This private FastAPI service performs real CPU inference with the pretrained ColCar Vision ONNX models. It does not train models, call a paid AI API, or generate findings from fixed data.

```bash
cd aiservice
python3.11 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
PYTHONPATH=src .venv/bin/python scripts/download_models.py damage parts tyres
PYTHONPATH=src .venv/bin/python -m unittest discover -s tests -v
PYTHONPATH=src .venv/bin/uvicorn partsarc_ai.api:app --host 127.0.0.1 --port 8001
```

The download script verifies SHA-256 checksums and caches model weights in the repository's ignored `.local/ai-models` directory. Downloading only `damage` is enough for the initial workflow. `GET /health`, `GET /models`, `POST /inspect/damage`, `POST /inspect/parts`, `POST /inspect/tyres`, and `POST /inspect` are available. Images must be JPEG or PNG, at most 5 MiB, and at most 8000 pixels per side / 40 megapixels. The default confidence threshold is 0.30.

Keep the service bound to localhost for development. To place it on a private network, set the same strong `AI_SERVICE_TOKEN` in the AI service and Express backend and restrict network access. The optional corrosion model is intentionally not loaded because it is a PyTorch checkpoint and is outside the tested ONNX workflow.

See [the full feature documentation](../docs/AI_VEHICLE_INSPECTION.md) for architecture, model licenses, integration, demonstration, and deployment considerations.
