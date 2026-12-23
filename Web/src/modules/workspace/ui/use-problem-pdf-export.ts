'use client';
import { useRef, useState } from 'react';
import type { ProblemLibrary } from '../../problems/index.ts';

/**
 * Downloads one problem or the full library from a snapshot taken at click time.
 * Ignores repeat requests while preparing a PDF and lets the user retry after failure.
 */
export function useProblemPdfExport() {
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfStatus, setPdfStatus] = useState('');
  const pdfPending = useRef(false);
  const exportPdf = async (source: ProblemLibrary, problemId?: string) => {
    if (pdfPending.current) return;
    pdfPending.current = true;
    setPdfBusy(true);
    setPdfStatus('Preparing your PDF…');
    try {
      const snapshot = structuredClone(source);
      const { downloadProblemsPdf } = await import('./problem-pdf.tsx');
      await downloadProblemsPdf(snapshot, problemId);
      setPdfStatus('Your PDF is ready. Check your downloads.');
    } catch {
      setPdfStatus('Couldn’t create the PDF. Your work is safe. Try again.');
    } finally {
      pdfPending.current = false;
      setPdfBusy(false);
    }
  };
  return { exportPdf, pdfBusy, pdfStatus };
}
