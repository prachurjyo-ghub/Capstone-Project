import type { Box } from "./assistant-data";

export function boxGeometry(box?: Box) {
  if (
    !box ||
    box.length !== 4 ||
    box.some((value) => !Number.isInteger(value) || value < 0 || value > 1000)
  )
    return null;
  const [top, left, bottom, right] = box;
  if (left >= right || top >= bottom) return null;
  return { x: left, y: top, width: right - left, height: bottom - top };
}
