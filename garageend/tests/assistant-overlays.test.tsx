import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AnnotationOverlay } from "../components/assistant/assistant-overlay";
import { boxGeometry } from "../components/assistant/assistant-geometry";

test("renders correctly positioned, selectable labels for valid Gemini coordinates", () => {
  const view = renderToStaticMarkup(
    <AnnotationOverlay
      regions={[
        { label: "Air filter", box: [75, 220, 475, 820] },
        { label: "Missing box" },
        { label: "Invalid box", box: [200, 40, 100, 1100] },
      ]}
      select={() => undefined}
      selected={0}
    />,
  );
  assert.match(view, /viewBox="0 0 1000 1000"/);
  assert.match(view, /aria-label="Air filter"/);
  assert.match(
    view,
    /class="assistant-box-outline" x="220" y="75" width="600" height="400"/,
  );
  assert.doesNotMatch(view, /Missing box|Invalid box/);
});

test("omits invalid or empty geometry", () => {
  for (const invalid of [
    [1, 2, 1, 3],
    [0, -1, 20, 20],
    [0, 1, 20, 1001],
    [0, 0.1, 20, 30],
    [0, 0, 0, 0],
  ] as const) {
    assert.equal(boxGeometry([...invalid]), null);
  }
  assert.deepEqual(boxGeometry([0, 0, 1000, 1000]), {
    x: 0,
    y: 0,
    width: 1000,
    height: 1000,
  });
});
