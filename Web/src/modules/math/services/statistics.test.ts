import { expect, test } from 'vitest';
import { statistics } from '../index.ts';

test('a small observation survives cancellation of unequal positive and negative values', () => {
  const sample = statistics([1e12, -5e11, -5e11, 1e-6]);
  expect(sample.mean).toBe(2.5e-7);
  expect(sample.sum).toBe(1e-6);
});

test('the total retains a tiny observation between large opposite values', () => {
  const sample = statistics([1e12, 1e-6, -1e12]);
  expect(sample.sum).toBe(1e-6);
  expect(sample.mean).toBe(3.333333333333333e-7);
});

test('identical decimals still have zero variance', () => {
  const sample = statistics([0.1, 0.1, 0.1]);
  expect(sample.mean).toBe(0.1);
  expect(sample.populationVariance).toBe(0);
  expect(sample.sampleVariance).toBe(0);
});
