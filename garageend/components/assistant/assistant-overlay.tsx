import React from "react";
import type { Region } from "./assistant-data";
import { boxGeometry } from "./assistant-geometry";

export function AnnotationOverlay({
  regions,
  selected,
  select,
}: {
  regions: Region[];
  selected?: number;
  select?: (index: number) => void;
}) {
  return (
    <svg
      className="assistant-overlay"
      viewBox="0 0 1000 1000"
      preserveAspectRatio="none"
      aria-label="Approximate AI regions"
    >
      {regions.map(({ label, box }, index) => {
        const geometry = boxGeometry(box);
        if (!geometry) return null;
        const y = Math.min(945, geometry.y);
        const width = Math.min(345, 44 + label.length * 12);
        const x = Math.min(geometry.x, 1000 - width);
        return (
          <g
            key={index}
            className={selected === index ? "selected" : undefined}
            role={select ? "button" : undefined}
            tabIndex={select ? 0 : undefined}
            aria-label={label}
            onClick={() => select?.(index)}
            onKeyDown={(event) => {
              if (select && (event.key === "Enter" || event.key === " ")) {
                event.preventDefault();
                select(index);
              }
            }}
          >
            <title>{label}</title>
            <rect className="assistant-box-outline" {...geometry} />
            <rect
              className="assistant-box-label"
              x={x}
              y={y}
              width={width}
              height={46}
              rx={7}
            />
            <text x={x + 8} y={y + 32}>
              {label.length <= 25 ? label : label.slice(0, 24) + "…"}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
