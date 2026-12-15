import { useEffect, useRef, useState } from 'react';
import type { Board, DocumentFormat, Orientation, PaperKind, Stroke } from '../types';
import { redrawPage } from '../utils/drawing';
import type { PdfDocument } from '../utils/pdf';
import { pageAspect, paperStyle } from '../utils/paper';

const THUMB_WIDTH = 150;

type Props = {
  pdf: PdfDocument | null;
  format: DocumentFormat;
  pageCount: number;
  activePage: number;
  board: Board;
  documentName: string;
  paper?: PaperKind;
  orientation?: Orientation;
  onSelect: (pageNumber: number) => void;
};

function defaultAspect(format: DocumentFormat, orientation?: Orientation): number {
  if (format === 'note') return pageAspect(orientation);
  return format === 'ppt' || format === 'pptx' ? 9 / 16 : 1.414;
}

export function defaultThumbAspect(format: DocumentFormat, orientation?: Orientation): number {
  return defaultAspect(format, orientation);
}

export default function ThumbnailSidebar({
  pdf,
  format,
  pageCount,
  activePage,
  board,
  documentName,
  paper,
  orientation,
  onSelect,
}: Props) {
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const item = listRef.current?.querySelector<HTMLElement>(`[data-thumb="${activePage}"]`);
    item?.scrollIntoView({ block: 'nearest' });
  }, [activePage]);

  return (
    <aside className="thumb-sidebar" aria-label="페이지 미리보기">
      <div className="thumb-head">
        <strong>미리보기</strong>
        <span title={documentName}>{pageCount}쪽</span>
      </div>
      <ol className="thumb-list" ref={listRef}>
        {Array.from({ length: pageCount }, (_, index) => {
          const pageNumber = index + 1;
          const strokes = board.pages.find((page) => page.pageNumber === pageNumber)?.strokes ?? [];
          return (
            <li key={pageNumber} data-thumb={pageNumber}>
              <button
                className={`thumb-item${pageNumber === activePage ? ' current' : ''}`}
                onClick={() => onSelect(pageNumber)}
                aria-label={`${pageNumber}쪽으로 이동`}
                aria-current={pageNumber === activePage ? 'page' : undefined}
              >
                <Thumbnail pdf={pdf} aspect={defaultAspect(format, orientation)} pageNumber={pageNumber} strokes={strokes} paper={format === 'note' ? paper : undefined} usePaper={format === 'note'} />
                <span className="thumb-number">{pageNumber}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </aside>
  );
}

type ThumbnailProps = {
  width?: number;
  pdf: PdfDocument | null;
  aspect: number;
  pageNumber: number;
  strokes: Stroke[];
  paper?: PaperKind;
  usePaper: boolean;
  /** true면 화면에 보이기 전에도 바로 그린다(인쇄용). */
  eager?: boolean;
};

export function Thumbnail({ pdf, aspect: initialAspect, pageNumber, strokes, paper, usePaper, width = THUMB_WIDTH, eager = false }: ThumbnailProps) {
  const holderRef = useRef<HTMLDivElement>(null);
  const pageCanvasRef = useRef<HTMLCanvasElement>(null);
  const inkCanvasRef = useRef<HTMLCanvasElement>(null);
  const [aspect, setAspect] = useState(initialAspect);

  useEffect(() => {
    const holder = holderRef.current;
    const canvas = pageCanvasRef.current;
    if (!pdf || !holder || !canvas) return undefined;
    let cancelled = false;
    let task: { cancel: () => void; promise: Promise<void> } | null = null;
    let started = false;

    const render = async () => {
      if (started) return;
      started = true;
      const page = await pdf.getPage(pageNumber);
      if (cancelled) return;
      const base = page.getViewport({ scale: 1 });
      const scale = (width * 2) / base.width;
      const viewport = page.getViewport({ scale });
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      setAspect(base.height / base.width);
      const context = canvas.getContext('2d');
      if (!context) return;
      task = page.render({ canvasContext: context, viewport });
      await task.promise;
    };

    if (eager) {
      void render().catch(() => undefined);
      return () => {
        cancelled = true;
        task?.cancel();
      };
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          observer.disconnect();
          void render().catch((reason: unknown) => {
            if (reason instanceof Error && reason.name === 'RenderingCancelledException') return;
          });
        }
      },
      { rootMargin: '300px 0px' },
    );
    observer.observe(holder);
    return () => {
      cancelled = true;
      observer.disconnect();
      task?.cancel();
    };
  }, [pdf, pageNumber, eager]);

  useEffect(() => {
    const canvas = inkCanvasRef.current;
    if (!canvas) return;
    canvas.width = width * 2;
    canvas.height = Math.round(width * 2 * aspect);
    redrawPage(canvas, strokes);
  }, [aspect, strokes, width]);

  return (
    <div className="thumb-page" ref={holderRef} style={{ aspectRatio: `1 / ${aspect}`, ...(usePaper ? paperStyle(paper, width) : {}) }}>
      <canvas ref={pageCanvasRef} className="thumb-canvas" />
      <canvas ref={inkCanvasRef} className="thumb-canvas thumb-ink" />
    </div>
  );
}
