"""CPU-only Ultralytics ONNX inference for PartsArc vehicle inspections."""

from __future__ import annotations

import ast
import os
from dataclasses import dataclass
from pathlib import Path
from threading import Lock
from time import perf_counter
from uuid import uuid4

import cv2
import numpy as np
import onnxruntime as ort


REVISION = "e7339008e63e60891ad7d030735561072439a362"
MODEL_REPOSITORY = "beaunix/colcar-vision"
MODEL_FILES = {
    "damage": "car_defects_model.onnx",
    "parts": "car_parts_model.onnx",
    "tyres": "tyres_defect_model.onnx",
}
MODEL_DIR = Path(os.getenv("AI_MODEL_DIR", Path(__file__).resolve().parents[3] / ".local" / "ai-models"))
_locks = {name: Lock() for name in MODEL_FILES}
_sessions: dict[str, "LoadedModel"] = {}


@dataclass
class LoadedModel:
    session: ort.InferenceSession
    names: dict[int, str]
    task: str
    shape: tuple[int, int]
    version: str


def model_status() -> list[dict]:
    return [
        {
            "name": name,
            "available": (MODEL_DIR / filename).is_file(),
            "loaded": name in _sessions,
            "capability": "segmentation" if name != "tyres" else "detection",
            "repository": MODEL_REPOSITORY,
            "revision": REVISION,
        }
        for name, filename in MODEL_FILES.items()
    ]


def load_model(name: str) -> LoadedModel:
    if name not in MODEL_FILES:
        raise ValueError("Unknown inspection model")
    with _locks[name]:
        if name in _sessions:
            return _sessions[name]
        path = MODEL_DIR / MODEL_FILES[name]
        if not path.is_file():
            raise FileNotFoundError(f"{name} model is not installed")
        # Keep only the most recently used session on the CPU service.
        _sessions.clear()
        options = ort.SessionOptions()
        options.intra_op_num_threads = 1
        options.inter_op_num_threads = 1
        options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_BASIC
        options.enable_cpu_mem_arena = False
        options.enable_mem_pattern = False
        options.add_session_config_entry("session.disable_prepacking", "1")
        session = ort.InferenceSession(str(path), sess_options=options, providers=["CPUExecutionProvider"])
        meta = session.get_modelmeta().custom_metadata_map
        raw_names = ast.literal_eval(meta["names"])
        names = {int(key): str(value) for key, value in raw_names.items()}
        shape = session.get_inputs()[0].shape
        if len(shape) != 4 or not isinstance(shape[2], int) or not isinstance(shape[3], int):
            raise ValueError("Unsupported model input dimensions")
        model = LoadedModel(session, names, meta.get("task", "detect"), (shape[3], shape[2]), meta.get("version", "unknown"))
        _sessions[name] = model
        return model


def _iou(box: np.ndarray, others: np.ndarray) -> np.ndarray:
    xy1 = np.maximum(box[:2], others[:, :2])
    xy2 = np.minimum(box[2:], others[:, 2:])
    wh = np.maximum(xy2 - xy1, 0)
    intersection = wh[:, 0] * wh[:, 1]
    area_a = (box[2] - box[0]) * (box[3] - box[1])
    area_b = (others[:, 2] - others[:, 0]) * (others[:, 3] - others[:, 1])
    return intersection / np.maximum(area_a + area_b - intersection, 1e-8)


def _nms(boxes: np.ndarray, scores: np.ndarray, classes: np.ndarray, threshold: float = 0.7) -> list[int]:
    order = np.argsort(-scores)
    retained: list[int] = []
    while order.size and len(retained) < 100:
        best = int(order[0])
        retained.append(best)
        if order.size == 1:
            break
        remaining = order[1:]
        overlap = _iou(boxes[best], boxes[remaining])
        order = remaining[(classes[remaining] != classes[best]) | (overlap <= threshold)]
    return retained


def _mask_polygon(coefficients: np.ndarray, prototype: np.ndarray, box: np.ndarray,
                  input_w: int, input_h: int, pad_x: int, pad_y: int, resized_w: int, resized_h: int,
                  original_w: int, original_h: int) -> list[list[int]]:
    channels, mask_h, mask_w = prototype.shape
    logits = coefficients @ prototype.reshape(channels, -1)
    mask = (1 / (1 + np.exp(-np.clip(logits, -80, 80)))).reshape(mask_h, mask_w)
    x1, y1, x2, y2 = box
    mask_x1 = max(0, int(np.floor(x1 * mask_w / input_w)))
    mask_y1 = max(0, int(np.floor(y1 * mask_h / input_h)))
    mask_x2 = min(mask_w, int(np.ceil(x2 * mask_w / input_w)))
    mask_y2 = min(mask_h, int(np.ceil(y2 * mask_h / input_h)))
    cropped = np.zeros_like(mask)
    cropped[mask_y1:mask_y2, mask_x1:mask_x2] = mask[mask_y1:mask_y2, mask_x1:mask_x2]
    resized_mask = cv2.resize(cropped, (input_w, input_h), interpolation=cv2.INTER_LINEAR)
    unpadded = resized_mask[pad_y:pad_y + resized_h, pad_x:pad_x + resized_w]
    original = cv2.resize(unpadded, (original_w, original_h), interpolation=cv2.INTER_LINEAR)
    contours, _ = cv2.findContours((original > 0.5).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not contours:
        return []
    contour = max(contours, key=cv2.contourArea)
    if cv2.contourArea(contour) < 8:
        return []
    epsilon = max(1.0, cv2.arcLength(contour, True) * 0.003)
    points = cv2.approxPolyDP(contour, epsilon, True).reshape(-1, 2)
    if len(points) > 200:
        points = points[:: int(np.ceil(len(points) / 200))]
    return [[int(x), int(y)] for x, y in points]


def inspect(image_bytes: bytes, model_name: str = "damage", angle: str = "unspecified",
            confidence: float = 0.30, request_id: str | None = None) -> dict:
    if not 0.05 <= confidence <= 0.95:
        raise ValueError("Confidence must be between 0.05 and 0.95")
    model = load_model(model_name)
    encoded = np.frombuffer(image_bytes, dtype=np.uint8)
    original = cv2.imdecode(encoded, cv2.IMREAD_COLOR)
    if original is None:
        raise ValueError("Invalid image data")
    height, width = original.shape[:2]
    if height > 8000 or width > 8000 or height * width > 40_000_000:
        raise ValueError("Image dimensions exceed the limit")
    input_w, input_h = model.shape
    scale = min(input_w / width, input_h / height)
    resized_w, resized_h = round(width * scale), round(height * scale)
    pad_x, pad_y = (input_w - resized_w) // 2, (input_h - resized_h) // 2
    canvas = np.full((input_h, input_w, 3), 114, dtype=np.uint8)
    canvas[pad_y:pad_y + resized_h, pad_x:pad_x + resized_w] = cv2.resize(original, (resized_w, resized_h))
    tensor = cv2.cvtColor(canvas, cv2.COLOR_BGR2RGB).transpose(2, 0, 1)[None].astype(np.float32) / 255.0
    start = perf_counter()
    with _locks[model_name]:
        outputs = model.session.run(None, {model.session.get_inputs()[0].name: tensor})
    duration_ms = round((perf_counter() - start) * 1000, 1)
    predictions = outputs[0][0]
    if predictions.shape[0] < predictions.shape[1]:
        predictions = predictions.T
    class_count = len(model.names)
    if predictions.shape[1] < 4 + class_count:
        raise ValueError("Model output does not match its class metadata")
    class_scores = predictions[:, 4:4 + class_count]
    classes = class_scores.argmax(axis=1)
    scores = class_scores[np.arange(len(classes)), classes]
    candidates = np.flatnonzero(scores >= confidence)
    boxes = predictions[candidates, :4].copy()
    xyxy = np.empty_like(boxes)
    xyxy[:, :2] = boxes[:, :2] - boxes[:, 2:] / 2
    xyxy[:, 2:] = boxes[:, :2] + boxes[:, 2:] / 2
    kept = _nms(xyxy, scores[candidates], classes[candidates])
    detections = []
    prototype = outputs[1][0] if model.task == "segment" and len(outputs) > 1 else None
    for index in kept:
        row = int(candidates[index])
        raw_box = xyxy[index]
        left = max(0, min(width, (raw_box[0] - pad_x) / scale))
        top = max(0, min(height, (raw_box[1] - pad_y) / scale))
        right = max(0, min(width, (raw_box[2] - pad_x) / scale))
        bottom = max(0, min(height, (raw_box[3] - pad_y) / scale))
        if right <= left or bottom <= top:
            continue
        class_id = int(classes[row])
        polygon = []
        if prototype is not None and predictions.shape[1] >= 4 + class_count + prototype.shape[0]:
            coefficients = predictions[row, 4 + class_count:4 + class_count + prototype.shape[0]]
            polygon = _mask_polygon(coefficients, prototype, raw_box, input_w, input_h, pad_x, pad_y, resized_w, resized_h, width, height)
        detections.append({
            "id": str(uuid4()), "classId": class_id, "label": model.names[class_id],
            "confidence": round(float(scores[row]), 5),
            "box": [round(float(v), 1) for v in (left, top, right, bottom)],
            "polygon": polygon, "part": None,
        })
    return {
        "requestId": request_id or str(uuid4()), "model": model_name,
        "modelRepository": MODEL_REPOSITORY, "modelRevision": REVISION,
        "modelVersion": model.version, "task": model.task, "angle": angle,
        "width": width, "height": height, "threshold": confidence,
        "durationMs": duration_ms, "detectionCount": len(detections),
        "detections": detections, "warnings": [],
    }
