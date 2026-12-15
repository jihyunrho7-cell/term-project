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
  /** 캔버스 해상도 배율(기본 2). 작은 창은 낮춰서 그리기 비용을 줄인다. */
  density?: number;
};

const pageBitmapCache = new WeakMap<object, Map<string, Promise<HTMLCanvasElement>>>();

function cachedPageBitmap(pdf: PdfDocument, pageNumber: number, width: number, density: number): Promise<HTMLCanvasElement> {
  let perDoc = pageBitmapCache.get(pdf);
  if (!perDoc) {
    perDoc = new Map();
    pageBitmapCache.set(pdf, perDoc);
  }
  const key = `${pageNumber}:${width}:${density}`;
  let found = perDoc.get(key);
  if (!found) {
    found = (async () => {
      const page = await pdf.getPage(pageNumber);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: (width * density) / base.width });
      const offscreen = window.document.createElement('canvas');
      offscreen.width = Math.ceil(viewport.width);
      offscreen.height = Math.ceil(viewport.height);
      const context = offscreen.getContext('2d');
      if (!context) throw new Error('canvas');
      await page.render({ canvasContext: context, viewport }).promise;
      return offscreen;
    })();
    perDoc.set(key, found);
    found.catch(() => perDoc?.delete(key));
  }
  return found;
}
export function Thumbnail({ pdf, aspect: initialAspect, pageNumber, strokes, paper, usePaper, width = THUMB_WIDTH, eager = false, density = 2 }: ThumbnailProps) {
  const holderRef = useRef<HTMLDivElement>(null);
  const pageCanvasRef = useRef<HTMLCanvasElement>(null);
  const inkCanvasRef = useRef<HTMLCanvasElement>(null);
  const [aspect, setAspect] = useState(initialAspect);

  useEffect(() => {
    const holder = holderRef.current;
    const canvas = pageCanvasRef.current;
    if (!pdf || !holder || !canvas) return undefined;
    let cancelled = false;
    let started = false;

    const render = async () => {
      if (started) return;
      started = true;
      // 같은 쪽의 배경은 한 번만 그려 두고 여러 창이 복사해서 쓴다(레이어 창이 많아도 PDF를 다시 그리지 않는다).
      const source = await cachedPageBitmap(pdf, pageNumber, width, density);
      if (cancelled) return;
      canvas.width = source.width;
      canvas.height = source.height;
      setAspect(source.height / source.width);
      canvas.getContext('2d')?.drawImage(source, 0, 0);
    };
    if (eager) {
      void render().catch(() => undefined);
      return () => {
        cancelled = true;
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
    };
  }, [pdf, pageNumber, eager, width, density]);

  useEffect(() => {
    const canvas = inkCanvasRef.current;
    if (!canvas) return;
    // 크기가 같을 때 width/height를 다시 쓰면 캔버스가 초기화되고 느려지므로 바뀔 때만 쓴다.
    const w = Math.round(width * density);
    const h = Math.round(width * density * aspect);
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    redrawPage(canvas, strokes);
  }, [aspect, strokes, width, density]);

  return (
    <div className="thumb-page" ref={holderRef} style={{ aspectRatio: `1 / ${aspect}`, ...(usePaper ? paperStyle(paper, width) : {}) }}>
      <canvas ref={pageCanvasRef} className="thumb-canvas" />
      <canvas ref={inkCanvasRef} className="thumb-canvas thumb-ink" />
    </div>
  );
}
