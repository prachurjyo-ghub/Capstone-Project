"""Exercise the real CPU model on the attributed demo photo."""

import json
from pathlib import Path

import cv2
import numpy as np

from partsarc_ai.inference import inspect


root = Path(__file__).resolve().parents[1]
image = root / "demo-assets" / "damaged-vehicle.jpg"
result = inspect(image.read_bytes(), angle="front", confidence=0.30)
output = root / "results"
output.mkdir(exist_ok=True)
(output / "damage-result.json").write_text(json.dumps(result, indent=2))
canvas = cv2.imread(str(image))
for finding in result["detections"]:
    left, top, right, bottom = (int(v) for v in finding["box"])
    cv2.rectangle(canvas, (left, top), (right, bottom), (35, 80, 245), 2)
    if finding["polygon"]:
        cv2.polylines(canvas, [np.asarray(finding["polygon"], dtype=np.int32)], True, (10, 220, 220), 2)
    cv2.putText(canvas, f"{finding['label']} {finding['confidence']:.2f}",
                (left, max(20, top - 6)), cv2.FONT_HERSHEY_SIMPLEX, 0.65, (35, 80, 245), 2)
cv2.imwrite(str(output / "damage-annotated.jpg"), canvas)
print(json.dumps({"detections": result["detectionCount"], "durationMs": result["durationMs"],
                  "labels": [item["label"] for item in result["detections"]],
                  "result": str(output / "damage-result.json"), "annotated": str(output / "damage-annotated.jpg")}, indent=2))
