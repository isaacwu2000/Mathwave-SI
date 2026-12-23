'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { GraphDocument, GraphResult } from '../types.ts';
import { validateGraphRange } from '../services/graph.ts';
import { gridTicks } from '../services/gridTicks.ts';
import { graphPresentation } from '../services/presentation.ts';
import { graphTickStep, orthographicExtents } from '../services/viewExtent.ts';

type Bounds = GraphDocument['bounds'];
const tickText = (v: number) => Number(v.toPrecision(4)).toString();

/**
 * Draws existing samples as vectors when the browser cannot open a WebGL canvas.
 * - Uses the same axis settings and independent line segments, keeping gaps intact.
 * - Supports the existing point selection and view callbacks, including keyboard navigation.
 * - Does not recalculate expressions or create any saved work on mount.
 */
export function GraphFallback({
  document,
  result,
  interactive = true,
  onViewport,
  onRendered,
  onSelect,
}: {
  document: GraphDocument;
  result: GraphResult;
  interactive?: boolean;
  onViewport?: (bounds: Bounds) => void;
  onRendered?: (frame: GraphResult) => void;
  onSelect?: (point: { x: number; y: number }) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const id = useId();
  const [size, setSize] = useState({ width: 480, height: 320 });
  const presentation = graphPresentation(document);
  const original = document.bounds;
  const signature = [
    original.min,
    original.max,
    original.y?.min,
    original.y?.max,
  ].join(',');
  const [local, setLocal] = useState<{ signature: string; bounds: Bounds }>();
  const [error, setError] = useState('');
  const latestRendered = useRef(onRendered);
  useEffect(() => {
    latestRendered.current = onRendered;
  });
  useEffect(() => {
    latestRendered.current?.(result);
  }, [result]);
  useEffect(() => {
    const element = svg.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) setSize({ width, height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  let x = { min: original.min, max: original.max },
    y = original.y ?? x;
  if (!original.y || presentation.preset === 'geometry') {
    const { halfWidth, halfHeight } = orthographicExtents(
      x.max - x.min,
      size.width / size.height,
    );
    const cx = (x.min + x.max) / 2,
      cy = (y.min + y.max) / 2;
    x = { min: cx - halfWidth, max: cx + halfWidth };
    y = { min: cy - halfHeight, max: cy + halfHeight };
  }
  if (local?.signature === signature) {
    x = local.bounds;
    y = local.bounds.y!;
  }
  const { min: xmin, max: xmax } = x,
    { min: ymin, max: ymax } = y;
  const { width, height } = size;
  const sx = (v: number) => ((v - xmin) / (xmax - xmin)) * width;
  const sy = (v: number) => ((ymax - v) / (ymax - ymin)) * height;

  const shapes = useMemo(() => {
    const px = (v: number) =>
      +(((v - xmin) / (xmax - xmin)) * width).toFixed(3);
    const py = (v: number) =>
      +(((ymax - v) / (ymax - ymin)) * height).toFixed(3);
    return result.plots.map((plot) => {
      const pos = plot.positions;
      if (plot.kind === 'point') {
        const markers = [];
        for (let i = 0; i + 2 < pos.length; i += 3)
          markers.push(
            <circle key={i} cx={px(pos[i])} cy={py(pos[i + 1])} r={4} />,
          );
        return (
          <g key={plot.id} fill={plot.color}>
            {markers}
          </g>
        );
      }
      const path = [],
        filled = plot.kind === 'surface',
        stride = filled ? 9 : 6;
      // The canvas contract stores pairs for lines and triples for triangular faces.
      for (let i = 0; i + stride - 1 < pos.length; i += stride) {
        path.push(
          'M' +
            px(pos[i]) +
            ',' +
            py(pos[i + 1]) +
            'L' +
            px(pos[i + 3]) +
            ',' +
            py(pos[i + 4]),
        );
        if (filled)
          path.push('L' + px(pos[i + 6]) + ',' + py(pos[i + 7]) + 'Z');
      }
      return (
        <path
          key={plot.id}
          d={path.join('')}
          fill={filled ? plot.color : 'none'}
          fillOpacity={plot.opacity}
          stroke={filled ? 'none' : plot.color}
          strokeWidth={plot.width ?? 2}
          strokeOpacity={plot.opacity}
        />
      );
    });
  }, [result.plots, xmin, xmax, ymin, ymax, width, height]);
  const xt = gridTicks(xmin, xmax, graphTickStep(xmax - xmin)),
    yt = gridTicks(ymin, ymax, graphTickStep(ymax - ymin));
  const changeView = (dx: number, dy: number, scale: number) => {
    const shift = (min: number, max: number, delta: number) => {
      const middle = (min + max) / 2 + (max - min) * delta,
        half = ((max - min) * scale) / 2;
      return validateGraphRange({ min: middle - half, max: middle + half });
    };
    try {
      const bounds = { ...shift(xmin, xmax, dx), y: shift(ymin, ymax, dy) };
      setLocal({ signature, bounds });
      setError('');
      onViewport?.(bounds);
    } catch {
      setError(
        'That view is outside the supported range. Zoom in or pan toward the origin.',
      );
    }
  };
  return (
    <div className="absolute inset-0 graph-vector-view">
      <svg
        ref={svg}
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        aria-labelledby={id}
        onPointerUp={
          interactive && onSelect
            ? (event) => {
                const box = event.currentTarget.getBoundingClientRect();
                if (box.width > 0 && box.height > 0)
                  onSelect({
                    x:
                      xmin +
                      ((event.clientX - box.left) / box.width) * (xmax - xmin),
                    y:
                      ymax -
                      ((event.clientY - box.top) / box.height) * (ymax - ymin),
                  });
              }
            : undefined
        }
      >
        <title id={id}>
          {presentation.preset === 'geometry'
            ? 'Geometry drawing'
            : `Two-dimensional graph. Horizontal range ${tickText(xmin)} to ${tickText(xmax)}. Vertical range ${tickText(ymin)} to ${tickText(ymax)}.`}
        </title>
        {presentation.grid && (
          <g stroke="#eadfd7">
            {xt.map((v) => (
              <line key={'x' + v} x1={sx(v)} x2={sx(v)} y2={height} />
            ))}
            {yt.map((v) => (
              <line key={'y' + v} y1={sy(v)} y2={sy(v)} x2={width} />
            ))}
          </g>
        )}
        {presentation.axes.x && (
          <g>
            <line x1={0} x2={width} y1={sy(0)} y2={sy(0)} stroke="#706967" />
            <text
              x={width - 5}
              y={Math.max(12, Math.min(height - 4, sy(0) - 7))}
              textAnchor="end"
            >
              {presentation.labels.x}
            </text>
            {xt.map((v) => (
              <text
                key={v}
                x={Math.min(width - 5, Math.max(2, sx(v) + 3))}
                textAnchor={sx(v) > width - 32 ? 'end' : 'start'}
                y={Math.max(13, Math.min(height - 2, sy(0) + 14))}
              >
                {tickText(v)}
              </text>
            ))}
          </g>
        )}
        {presentation.axes.y && (
          <g>
            <line x1={sx(0)} x2={sx(0)} y1={0} y2={height} stroke="#706967" />
            <text
              x={Math.max(18, Math.min(width - 4, sx(0) - 6))}
              y={13}
              textAnchor="end"
            >
              {presentation.labels.y}
            </text>
            {yt
              .filter((v) => v !== 0)
              .map((v) => (
                <text
                  key={v}
                  x={Math.max(3, Math.min(width - 34, sx(0) + 4))}
                  y={Math.max(12, sy(v) - 3)}
                >
                  {tickText(v)}
                </text>
              ))}
          </g>
        )}
        {shapes}
        {result.labels?.map((label, i) => (
          <text
            key={i}
            x={sx(label.position[0]) + 5}
            y={sy(label.position[1]) - 6}
            className="graph-vector-label"
          >
            {label.text}
          </text>
        ))}
      </svg>
      {interactive && (
        <fieldset
          className="graph-vector-controls"
          aria-label="Graph view controls"
        >
          {(
            [
              ['←', 'Pan left', -0.2, 0, 1],
              ['→', 'Pan right', 0.2, 0, 1],
              ['↑', 'Pan up', 0, 0.2, 1],
              ['↓', 'Pan down', 0, -0.2, 1],
              ['+', 'Zoom in', 0, 0, 0.8],
              ['−', 'Zoom out', 0, 0, 1.25],
            ] as const
          ).map(([symbol, label, dx, dy, scale]) => (
            <button
              key={label}
              type="button"
              aria-label={label}
              title={label}
              onClick={() => changeView(dx, dy, scale)}
            >
              {symbol}
            </button>
          ))}
          {onSelect && (
            <button
              type="button"
              aria-label="Trace view center"
              title="Trace view center"
              onClick={() =>
                onSelect({ x: (xmin + xmax) / 2, y: (ymin + ymax) / 2 })
              }
            >
              ⌖
            </button>
          )}
        </fieldset>
      )}
      {error && (
        <p role="alert" className="graph-vector-error">
          {error}
        </p>
      )}
    </div>
  );
}
