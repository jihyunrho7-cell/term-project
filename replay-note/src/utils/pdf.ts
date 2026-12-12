import type { PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

export type PdfDocument = PDFDocumentProxy;

export async function openPdf(file: Blob): Promise<PdfDocument> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const data = new Uint8Array(await file.arrayBuffer());
  return pdfjs.getDocument({ data }).promise;
}

export function pdfErrorMessage(error: unknown): string | null {
  if (!(error instanceof Error)) return null;
  if (error.name === 'PasswordException') {
    return '암호로 보호된 PDF는 현재 열 수 없습니다.';
  }
  if (
    error.name === 'InvalidPDFException' ||
    error.name === 'MissingPDFException' ||
    error.name === 'UnexpectedResponseException'
  ) {
    return 'PDF를 열 수 없습니다. 파일이 손상되지 않았는지 확인해 주세요.';
  }
  return null;
}

export async function fingerprint(file: File): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    return `${file.name}:${file.size}:${file.lastModified}`;
  }
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
