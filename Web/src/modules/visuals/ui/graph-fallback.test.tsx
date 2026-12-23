import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import type { GraphDocument, GraphResult } from '../types.ts';
import { geometryRenderData } from '../services/geometry-renderer.ts';
import { GraphFallback } from './graph-fallback.tsx';

const document: GraphDocument = {
  dimension: 2,
  angleMode: 'radians',
  expressions: [],
  bounds: { min: -2, max: 2, y: { min: -2, max: 2 } },
};
test('the 2D fallback draws disjoint segments, shaded triangles, points and accessible labels from the sampled result', () => {
  const result: GraphResult = {
    plots: [
      {
        id: 'separate',
        kind: 'line',
        color: 'red',
        positions: [-2, 0, 0, -1, 0, 0, 1, 0, 0, 2, 0, 0],
      },
      {
        id: 'area',
        kind: 'surface',
        color: 'blue',
        opacity: 0.2,
        positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
      },
      { id: 'dot', kind: 'point', color: 'green', positions: [1, 2, 0] },
    ],
    labels: [{ text: 'Vertex A', position: [1, 2, 0] }],
    errors: {},
    parameters: [],
    values: {},
  };
  const html = renderToStaticMarkup(
    <GraphFallback document={document} result={result} interactive={false} />,
  );
  expect(html).toContain('Vertex A');
  expect(html).toMatch(/d="M0,160L120,160M360,160L480,160"/);
  expect(html).toContain('fill-opacity="0.2"');
  expect(html).toContain('cx="360" cy="0"');
  expect(html).not.toContain('<button');
});

test('a worksheet triangle keeps its geometry label and hides graph controls during capture', () => {
  const triangle = geometryRenderData({
    shape: 'right triangle',
    dimensions: { a: 5, b: 12 },
  });
  const markup = renderToStaticMarkup(
    <GraphFallback {...triangle} interactive={false} />,
  );
  expect(markup).toContain('Geometry drawing');
  expect(markup).toContain('>13</text>');
  expect(markup).not.toContain('<button');
  expect(markup).not.toContain('<line');
});
