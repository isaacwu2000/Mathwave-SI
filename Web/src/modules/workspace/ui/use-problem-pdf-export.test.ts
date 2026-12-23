import { expect, test, vi } from 'vitest';
import type { ProblemLibrary } from '../../problems/index.ts';
import { useProblemPdfExport } from './use-problem-pdf-export.ts';

const { download } = vi.hoisted(() => ({ download: vi.fn() }));
vi.mock('./problem-pdf.tsx', () => ({ downloadProblemsPdf: download }));
vi.mock('react', () => ({
  useRef: (current: unknown) => ({ current }),
  useState: (value: unknown) => [value, vi.fn()],
}));

test('snapshots the library, ignores a repeated click, and allows retry after failure', async () => {
  const firstDownload = Promise.withResolvers<void>();
  download
    .mockReturnValueOnce(firstDownload.promise)
    .mockResolvedValueOnce(undefined);
  const source = { problemId: 'first' } as ProblemLibrary;
  const { exportPdf } = useProblemPdfExport();

  const first = exportPdf(source, 'first');
  source.problemId = 'second';
  await exportPdf(source);
  await vi.waitFor(() => expect(download).toHaveBeenCalledTimes(1));
  expect(download).toHaveBeenNthCalledWith(1, { problemId: 'first' }, 'first');

  firstDownload.reject(new Error('Download failed'));
  await first;
  await exportPdf(source);
  expect(download).toHaveBeenCalledTimes(2);
  expect(download).toHaveBeenNthCalledWith(
    2,
    { problemId: 'second' },
    undefined,
  );
});
