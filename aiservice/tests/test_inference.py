"""Real model checks; run with python -m unittest discover -s tests."""

import io
import unittest
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image

from partsarc_ai.inference import load_model
from partsarc_ai.api import app


class InferenceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        cls.photo = (Path(__file__).resolve().parents[1] / "demo-assets" / "damaged-vehicle.jpg").read_bytes()

    def post(self, data: bytes, model: str = "damage"):
        return self.client.post(f"/inspect/{model}", files={"image": ("sample.jpg", data, "image/jpeg")},
                                data={"angle": "front", "threshold": "0.30"})

    def test_health_and_model_metadata(self):
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["ready"])
        self.assertEqual(load_model("damage").names[1], "dent")

    def test_real_damage_masks_and_original_coordinates(self):
        response = self.post(self.photo)
        self.assertEqual(response.status_code, 200)
        result = response.json()
        self.assertGreater(result["durationMs"], 0)
        self.assertGreater(result["detectionCount"], 0)
        self.assertEqual(result["detectionCount"], len(result["detections"]))
        for finding in result["detections"]:
            self.assertIn(finding["label"], load_model("damage").names.values())
            self.assertGreaterEqual(finding["confidence"], 0.30)
            x1, y1, x2, y2 = finding["box"]
            self.assertTrue(0 <= x1 < x2 <= result["width"])
            self.assertTrue(0 <= y1 < y2 <= result["height"])
            self.assertTrue(all(0 <= x <= result["width"] and 0 <= y <= result["height"] for x, y in finding["polygon"]))

    def test_blank_image_and_invalid_input(self):
        buffer = io.BytesIO()
        Image.new("RGB", (640, 480), "white").save(buffer, format="JPEG")
        response = self.post(buffer.getvalue())
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["detectionCount"], 0)
        self.assertEqual(self.post(b"not an image").status_code, 400)

    def test_secondary_models_are_real(self):
        for model in ("parts", "tyres"):
            response = self.post(self.photo, model)
            self.assertEqual(response.status_code, 200)
            self.assertGreater(response.json()["durationMs"], 0)
            self.assertEqual(response.json()["model"], model)


if __name__ == "__main__":
    unittest.main()
