import { useCallback, useEffect, useRef, useState } from 'react';
import FileViewer from '@file-viewer/react';
import hangulWorkerUrl from '@file-viewer/renderer-hangul/worker/hangul.worker.js?url';
import type { Board, DocumentFormat, Orientation, PaperKind, Stroke, Tool } from '../types';
import { redrawPage } from '../utils/drawing';
import type { PdfDocument } from '../utils/pdf';
import { documentPageSelector } from '../utils/document';
import { pageAspect, paperStyle } from '../utils/paper';
import { captureSlide, hasSlideSnapshot } from '../utils/slideSnapshots';

export type InkPointer = Pick<
  PointerEvent,
  'pointerId' | 'pointerType' | 'pressure' | 'clientX' | 'clientY' | 'shiftKey'
>;

const OFFICE_VIEWER_OPTIONS = {
  locale: 'ko-KR',
  styleIsolation: 'none',
  toolbar: false,
  docx: { visualPagination: true },
  hangul: { workerUrl: hangulWorkerUrl },
} as const;

type DrawHandlers = {
  onDrawStart: (canvas: HTMLCanvasElement, event: InkPointer, pageNumber: number) => void;
  onDrawMove: (canvas: HTMLCanvasElement, event: InkPointer) => void;
  onDrawEnd: (event?: InkPointer) => void;
};

type PdfDocumentPagesProps = DrawHandlers & {
  document: PdfDocument;
  pageCount: number;
  board: Board;
  activePage: number;
  playhead: number;
  isAnimating: boolean;
  tool: Tool;
  zoom: number;
  onActivePage: (pageNumber: number) => void;
  onRenderError: (reason: unknown) => void;
};

export function PdfDocumentPages({
  document,
  pageCount,
  board,
  activePage,
  playhead,
  isAnimating,
  tool,
  zoom,
  onActivePage,
  onRenderError,
  onDrawStart,
  onDrawMove,
  onDrawEnd,
}: PdfDocumentPagesProps) {
  const ratios = useRef(new Map<number, number>());
  const activePageRef = useRef(activePage);
  activePageRef.current = activePage;

  const handleVisibility = useCallback((pageNumber: number, ratio: number) => {
    ratios.current.set(pageNumber, ratio);
    const mostVisible = [...ratios.current.entries()].reduce(
      (best, entry) => (entry[1] > best[1] ? entry : best),
      [activePageRef.current, 0],
    )[0];
    if (mostVisible > 0) {
      activePageRef.current = mostVisible;
      onActivePage(mostVisible);
    }
  }, [onActivePage]);

  return (
    <div className="document-pages pdf-document-pages">
      {Array.from({ length: pageCount }, (_, index) => {
        const pageNumber = index + 1;
        const page = board.pages.find((item) => item.pageNumber === pageNumber);
        const visiblePlayhead = pageNumber === activePage && isAnimating ? playhead : undefined;
        return (
          <PdfPageSurface
            key={pageNumber}
            document={document}
            pageNumber={pageNumber}
            strokes={page?.strokes ?? []}
            playhead={visiblePlayhead}
            tool={tool}
            zoom={zoom}
            onVisibility={handleVisibility}
            onRenderError={onRenderError}
            onDrawStart={onDrawStart}
            onDrawMove={onDrawMove}
            onDrawEnd={onDrawEnd}
          />
        );
      })}
    </div>
  );
}

type PdfPageSurfaceProps = DrawHandlers & {
  document: PdfDocument;
  pageNumber: number;
  strokes: Stroke[];
  playhead?: number;
  tool: Tool;
  zoom: number;
  onVisibility: (pageNumber: number, ratio: number) => void;
  onRenderError: (reason: unknown) => void;
};

const MAX_CANVAS_SIDE = 4096;

function PdfPageSurface({
  document,
  pageNumber,
  strokes,
  playhead,
  tool,
  zoom,
  onVisibility,
  onRenderError,
  onDrawStart,
  onDrawMove,
  onDrawEnd,
}: PdfPageSurfaceProps) {
  const pageWrapRef = useRef<HTMLDivElement>(null);
  const pdfCanvasRef = useRef<HTMLCanvasElement>(null);
  const inkCanvasRef = useRef<HTMLCanvasElement>(null);
  const inkStateRef = useRef({ strokes, playhead });
  inkStateRef.current = { strokes, playhead };

  useEffect(() => {
    const wrapper = pageWrapRef.current;
    if (!wrapper) return;
    const observer = new IntersectionObserver(([entry]) => {
      onVisibility(pageNumber, entry?.intersectionRatio ?? 0);
    }, { threshold: [0, 0.2, 0.5, 0.8, 1] });
    observer.observe(wrapper);
    return () => {
      observer.disconnect();
      onVisibility(pageNumber, 0);
    };
  }, [onVisibility, pageNumber]);

  useEffect(() => {
    const wrapper = pageWrapRef.current;
    if (!wrapper || !pdfCanvasRef.current || !inkCanvasRef.current) return;
    const stage = wrapper.closest<HTMLElement>('.document-reading-stage');
    let cancelled = false;
    let isNearViewport = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;
    let generation = 0;
    let renderChain: Promise<void> = Promise.resolve();

    const renderPage = () => {
      const currentGeneration = ++generation;
      renderTask?.cancel();
      renderChain = renderChain.catch(() => undefined).then(async () => {
        if (cancelled || currentGeneration !== generation) return;
        const page = await document.getPage(pageNumber);
        if (cancelled || currentGeneration !== generation) return;
        const base = page.getViewport({ scale: 1 });
        const stageWidth = (stage ?? wrapper.parentElement)?.clientWidth ?? 900;
        const fitWidth = Math.max(280, Math.min(stageWidth - 48, 1100));
        const viewport = page.getViewport({ scale: (fitWidth * zoom) / base.width });
        const outputScale = Math.max(
          0.5,
          Math.min(
            window.devicePixelRatio || 1,
            2,
            MAX_CANVAS_SIDE / Math.max(viewport.width, viewport.height),
          ),
        );
        const pdfCanvas = pdfCanvasRef.current;
        const inkCanvas = inkCanvasRef.current;
        if (!pdfCanvas || !inkCanvas) return;

        pdfCanvas.width = Math.ceil(viewport.width * outputScale);
        pdfCanvas.height = Math.ceil(viewport.height * outputScale);
        inkCanvas.width = pdfCanvas.width;
        inkCanvas.height = pdfCanvas.height;
        for (const canvas of [pdfCanvas, inkCanvas]) {
          canvas.style.width = `${viewport.width}px`;
          canvas.style.height = `${viewport.height}px`;
        }
        wrapper.style.width = `${viewport.width}px`;
        wrapper.style.height = `${viewport.height}px`;

        redrawPage(inkCanvas, inkStateRef.current.strokes, inkStateRef.current.playhead);
        const context = pdfCanvas.getContext('2d');
        if (!context) throw new Error('PDF 화면을 준비하지 못했습니다.');
        const task = page.render({
          canvasContext: context,
          viewport,
          transform: outputScale === 1 ? undefined : [outputScale, 0, 0, outputScale, 0, 0],
        });
        renderTask = task;
        await task.promise;
        if (renderTask === task) renderTask = null;
      }).catch((reason: unknown) => {
        if (reason instanceof Error && reason.name === 'RenderingCancelledException') return;
        if (!cancelled) onRenderError(reason);
      });
    };

    const visibilityObserver = new IntersectionObserver(([entry]) => {
      isNearViewport = Boolean(entry?.isIntersecting);
      if (isNearViewport) renderPage();
    }, { rootMargin: '900px 0px' });
    visibilityObserver.observe(wrapper);
    const resizeObserver = new ResizeObserver(() => {
      if (isNearViewport) renderPage();
    });
    const observed = stage ?? wrapper.parentElement;
    if (observed) resizeObserver.observe(observed);
    return () => {
      cancelled = true;
      generation += 1;
      visibilityObserver.disconnect();
      resizeObserver.disconnect();
      renderTask?.cancel();
    };
  }, [document, onRenderError, pageNumber, zoom]);

  useEffect(() => {
    const canvas = inkCanvasRef.current;
    if (canvas) redrawPage(canvas, strokes, playhead);
  }, [playhead, strokes]);

  return (
    <div className="pdf-workspace document-page" ref={pageWrapRef} data-page-number={pageNumber}>
      <canvas ref={pdfCanvasRef} className="pdf-canvas" aria-label={`${pageNumber}쪽 문서`} />
      <canvas
        ref={inkCanvasRef}
        className={`ink-canvas${tool === 'eraser' ? ' eraser-cursor' : ''}`}
        onPointerDown={(event) => onDrawStart(event.currentTarget, event, pageNumber)}
        onPointerMove={(event) => onDrawMove(event.currentTarget, event)}
        onPointerUp={onDrawEnd}
        onPointerCancel={onDrawEnd}
        aria-label={`${pageNumber}쪽 필기 영역`}
      />
    </div>
  );
}

type OfficeDocumentSurfaceProps = DrawHandlers & {
  documentId: string;
  file: Blob;
  filename: string;
  format: Exclude<DocumentFormat, 'pdf' | 'note'>;
  board: Board;
  activePage: number;
  playhead: number;
  isAnimating: boolean;
  tool: Tool;
  zoom: number;
  onPageCount: (count: number) => void;
  onActivePage: (pageNumber: number) => void;
  onError: (reason: unknown) => void;
};

export function OfficeDocumentSurface({
  documentId,
  file,
  filename,
  format,
  board,
  activePage,
  playhead,
  isAnimating,
  tool,
  zoom,
  onPageCount,
  onActivePage,
  onError,
  onDrawStart,
  onDrawMove,
  onDrawEnd,
}: OfficeDocumentSurfaceProps) {
  const viewerRef = useRef<HTMLDivElement>(null);
  const handlersRef = useRef<DrawHandlers>({ onDrawStart, onDrawMove, onDrawEnd });
  const stateRef = useRef({ board, activePage, playhead, isAnimating, tool });
  const pageCountRef = useRef(0);
  const sweepingRef = useRef(false);
  const [preparing, setPreparing] = useState(false);
  handlersRef.current = { onDrawStart, onDrawMove, onDrawEnd };
  stateRef.current = { board, activePage, playhead, isAnimating, tool };

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    const selector = documentPageSelector(format);
    let resizeObserver: ResizeObserver | null = null;
    let frame = 0;
    let disposed = false;
    let closeMountedPpt: (() => Promise<void>) | null = null;
    let closePptRuntime: (() => Promise<void>) | null = null;

    const drawPage = (canvas: HTMLCanvasElement, pageNumber: number) => {
      const page = stateRef.current.board.pages.find((item) => item.pageNumber === pageNumber);
      const clippedAt =
        pageNumber === stateRef.current.activePage && stateRef.current.isAnimating
          ? stateRef.current.playhead
          : undefined;
      redrawPage(canvas, page?.strokes ?? [], clippedAt);
    };

    const scheduleScan = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(scan);
    };

    const updateActivePage = (pages: HTMLElement[]) => {
      if (!pages.length || sweepingRef.current) return;
      const bounds = viewer.getBoundingClientRect();
      const center = bounds.top + Math.min(bounds.height, window.innerHeight) / 2;
      const nearest = pages.reduce((best, page) => {
        const rect = page.getBoundingClientRect();
        return Math.abs(rect.top + rect.height / 2 - center) <
          Math.abs(best.getBoundingClientRect().top + best.getBoundingClientRect().height / 2 - center)
          ? page
          : best;
      });
      const pageNumber = Number(nearest.dataset.tnotePageNumber);
      if (Number.isInteger(pageNumber) && pageNumber > 0) onActivePage(pageNumber);
    };

    const scan = () => {
      const pages = Array.from(viewer.querySelectorAll<HTMLElement>(selector));
      let highestPage = 0;
      pages.forEach((page, index) => {
        const indexedPage =
          page.dataset.slideIndex ??
          page.dataset.docxPageNumber ??
          page.dataset.pageIndex ??
          page.dataset.pageNumber ??
          page.parentElement?.dataset.slideNumber;
        const parsedIndex = indexedPage === undefined ? NaN : Number(indexedPage);
        const pageNumber = Number.isInteger(parsedIndex)
          ? (page.dataset.slideIndex !== undefined || page.dataset.pageIndex !== undefined
            ? parsedIndex + 1
            : parsedIndex)
          : index + 1;
        highestPage = Math.max(highestPage, pageNumber);
        page.dataset.tnotePageNumber = String(pageNumber);
        if (format === 'pptx' && !hasSlideSnapshot(documentId, pageNumber)) captureSlide(documentId, pageNumber, page);
        if (getComputedStyle(page).position === 'static') page.style.position = 'relative';
        // 슬라이드 안의 z-index 가 화면 전체(도구 모음·안내창)로 새지 않게 독립된 쌓임 맥락으로 만든다.
        page.style.isolation = 'isolate';
        let canvas = page.querySelector<HTMLCanvasElement>(':scope > .tnote-office-ink');
        if (!canvas) {
          canvas = page.ownerDocument.createElement('canvas');
          canvas.className = `ink-canvas tnote-office-ink${stateRef.current.tool === 'eraser' ? ' eraser-cursor' : ''}`;
          canvas.setAttribute('aria-label', `${pageNumber}쪽 필기 영역`);
          Object.assign(canvas.style, {
            position: 'absolute',
            inset: '0',
            width: '100%',
            height: '100%',
            // 실제 문서(특히 PPTX)의 도형은 z-index 가 수천까지 올라가므로, 필기 캔버스는 항상 맨 위에 둔다.
            zIndex: '2147483000',
            pointerEvents: 'auto',
            touchAction: 'none',
          });
          canvas.addEventListener('pointerdown', (event) => {
            handlersRef.current.onDrawStart(canvas!, event, pageNumber);
          });
          canvas.addEventListener('pointermove', (event) => {
            handlersRef.current.onDrawMove(canvas!, event);
          });
          canvas.addEventListener('pointerup', (up) => handlersRef.current.onDrawEnd(up));
          canvas.addEventListener('pointercancel', (up) => handlersRef.current.onDrawEnd(up));
          page.append(canvas);
        }
        const scale = Math.min(window.devicePixelRatio || 1, 2);
        const width = Math.max(1, Math.round(page.clientWidth * scale));
        const height = Math.max(1, Math.round(page.clientHeight * scale));
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
          canvas.style.width = '100%';
          canvas.style.height = '100%';
        }
        resizeObserver?.observe(page);
        canvas.classList.toggle('eraser-cursor', stateRef.current.tool === 'eraser');
        drawPage(canvas, pageNumber);
      });
      // PPTX 뷰어는 화면 근처 슬라이드만 그린다(나머지는 빈 칸). 빈 칸도 쪽으로 세어야 쪽 수·미리보기·쪽 이동이 맞는다.
      if (format === 'pptx') {
        viewer.querySelectorAll<HTMLElement>('.flyfish-pptx-slide-slot').forEach((slot, index) => {
          const parsed = Number(slot.dataset.slideNumber);
          const slotNumber = Number.isInteger(parsed) && parsed > 0 ? parsed : index + 1;
          slot.dataset.tnotePageNumber = String(slotNumber);
          highestPage = Math.max(highestPage, slotNumber);
        });
      }
      if (highestPage > pageCountRef.current) {
        pageCountRef.current = highestPage;
        onPageCount(highestPage);
      }
      updateActivePage(pages);
    };

    // PPTX: 뷰어가 화면 근처 슬라이드만 그리므로, 처음에 한 번 문서를 훑어 모든 슬라이드를 미리보기용으로 저장한다.
    const sweep = async () => {
      const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));
      for (let attempt = 0; attempt < 40 && !disposed; attempt += 1) {
        if (viewer.querySelectorAll('.flyfish-pptx-slide-slot').length > 0 && viewer.querySelector('.flyfish-pptx-slide-slot > .slide')) break;
        await wait(150);
      }
      // 뷰어가 슬라이드 칸을 다 만들 때까지(개수가 잠시 변하지 않을 때까지) 기다린다.
      let lastCount = -1;
      let stableFor = 0;
      for (let attempt = 0; attempt < 120 && !disposed && stableFor < 5; attempt += 1) {
        const count = viewer.querySelectorAll('.flyfish-pptx-slide-slot').length;
        stableFor = count === lastCount ? stableFor + 1 : 0;
        lastCount = count;
        await wait(150);
      }
      if (disposed) return;
      const slots = Array.from(viewer.querySelectorAll<HTMLElement>('.flyfish-pptx-slide-slot')).slice(0, 150);
      const missing = slots.filter((slot) => !hasSlideSnapshot(documentId, Number(slot.dataset.slideNumber)));
      if (missing.length === 0) return;
      let scroller: HTMLElement | null = slots[0].parentElement;
      while (scroller && !(scroller.scrollHeight > scroller.clientHeight + 40 && ['auto', 'scroll'].includes(getComputedStyle(scroller).overflowY))) {
        scroller = scroller.parentElement;
      }
      if (!scroller) return;
      const startTop = scroller.scrollTop;
      const previousBehavior = scroller.style.scrollBehavior;
      sweepingRef.current = true;
      setPreparing(true);
      scroller.style.scrollBehavior = 'auto';
      viewer.style.visibility = 'hidden';
      try {
        for (const slot of missing) {
          if (disposed) break;
          const number = Number(slot.dataset.slideNumber);
          if (hasSlideSnapshot(documentId, number)) continue;
          slot.scrollIntoView({ block: 'start' });
          for (let attempt = 0; attempt < 40 && !slot.querySelector(':scope > .slide'); attempt += 1) await wait(30);
          await wait(60);
          scan();
        }
      } finally {
        scroller.scrollTop = startTop;
        scroller.style.scrollBehavior = previousBehavior;
        viewer.style.visibility = '';
        sweepingRef.current = false;
        setPreparing(false);
        scheduleScan();
      }
    };
    if (format === 'pptx') void sweep();

    const observer = new MutationObserver(() => {
      scheduleScan();
    });
    observer.observe(viewer, { childList: true, subtree: true });
    resizeObserver = new ResizeObserver(scheduleScan);
    resizeObserver.observe(viewer);
    const scrollRoot = viewer.parentElement;
    viewer.addEventListener('scroll', scheduleScan, true);
    scrollRoot?.addEventListener('scroll', scheduleScan, true);
    window.addEventListener('resize', scheduleScan);

    if (format === 'ppt') {
      void (async () => {
        const { loadPptViewer } = await import('@file-viewer/ppt');
        const runtime = await loadPptViewer();
        if (disposed) {
          await runtime.close();
          return;
        }
        closePptRuntime = () => runtime.close();
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (disposed) {
          await runtime.close();
          return;
        }
        const mounted = await runtime.mount(
          viewer,
          bytes,
          { virtualize: true, scrollRoot },
        );
        if (disposed) {
          await mounted.close();
          await runtime.close();
          return;
        }
        closeMountedPpt = () => mounted.close();
        scheduleScan();
      })().catch((reason: unknown) => {
        if (!disposed) onError(reason);
      });
    }

    scan();
    return () => {
      disposed = true;
      observer.disconnect();
      resizeObserver?.disconnect();
      viewer.removeEventListener('scroll', scheduleScan, true);
      scrollRoot?.removeEventListener('scroll', scheduleScan, true);
      window.removeEventListener('resize', scheduleScan);
      window.cancelAnimationFrame(frame);
      if (closeMountedPpt) {
        void closeMountedPpt().then(() => closePptRuntime?.()).catch(onError);
      } else if (closePptRuntime) {
        void closePptRuntime().catch(onError);
      }
    };
  }, [documentId, file, format, onActivePage, onError, onPageCount]);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    const pages = viewer.querySelectorAll<HTMLElement>(documentPageSelector(format));
    pages.forEach((page) => {
      const pageNumber = Number(page.dataset.tnotePageNumber);
      const canvas = page.querySelector<HTMLCanvasElement>(':scope > .tnote-office-ink');
      if (canvas && Number.isInteger(pageNumber)) {
        canvas.classList.toggle('eraser-cursor', tool === 'eraser');
        const pageData = board.pages.find((item) => item.pageNumber === pageNumber);
        redrawPage(canvas, pageData?.strokes ?? [], pageNumber === activePage && isAnimating ? playhead : undefined);
      }
    });
  }, [activePage, board, format, isAnimating, playhead, tool]);

  return (
    <div className="office-stage document-pages">
      {preparing && <div className="office-preparing">미리보기를 준비하고 있어요…</div>}
      <div
        className="office-viewer"
        ref={viewerRef}
        style={{ zoom, '--office-zoom': zoom } as React.CSSProperties}
      >
        {format !== 'ppt' && (
          <FileViewer
            file={file}
            filename={filename}
            name={filename}
            options={OFFICE_VIEWER_OPTIONS}
          />
        )}
      </div>
    </div>
  );
}

type NotePagesProps = DrawHandlers & {
  pageCount: number;
  board: Board;
  activePage: number;
  playhead: number;
  isAnimating: boolean;
  tool: Tool;
  zoom: number;
  paper: PaperKind | undefined;
  orientation: Orientation | undefined;
  onActivePage: (pageNumber: number) => void;
};

/** 문서 없이 쓰는 빈 노트. 종이 무늬 위에 같은 방식으로 필기하고 기록한다. */
export function NotePages({
  pageCount,
  board,
  activePage,
  playhead,
  isAnimating,
  tool,
  zoom,
  paper,
  orientation,
  onActivePage,
  onDrawStart,
  onDrawMove,
  onDrawEnd,
}: NotePagesProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [stageWidth, setStageWidth] = useState(900);
  const ratios = useRef(new Map<number, number>());
  const activePageRef = useRef(activePage);
  activePageRef.current = activePage;

  useEffect(() => {
    const stage = rootRef.current?.closest<HTMLElement>('.document-reading-stage');
    if (!stage) return undefined;
    const update = () => setStageWidth(stage.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  const handleVisibility = useCallback((pageNumber: number, ratio: number) => {
    ratios.current.set(pageNumber, ratio);
    const mostVisible = [...ratios.current.entries()].reduce(
      (best, entry) => (entry[1] > best[1] ? entry : best),
      [activePageRef.current, 0],
    )[0];
    if (mostVisible > 0) {
      activePageRef.current = mostVisible;
      onActivePage(mostVisible);
    }
  }, [onActivePage]);

  const maxWidth = orientation === 'landscape' ? 1100 : 820;
  const fitWidth = Math.max(280, Math.min(stageWidth - 48, maxWidth));
  const width = fitWidth * zoom;
  const height = width * pageAspect(orientation);

  return (
    <div className="document-pages pdf-document-pages" ref={rootRef}>
      {Array.from({ length: pageCount }, (_, index) => {
        const pageNumber = index + 1;
        const page = board.pages.find((item) => item.pageNumber === pageNumber);
        return (
          <NotePageSurface
            key={pageNumber}
            pageNumber={pageNumber}
            strokes={page?.strokes ?? []}
            playhead={pageNumber === activePage && isAnimating ? playhead : undefined}
            tool={tool}
            width={width}
            height={height}
            paper={paper}
            onVisibility={handleVisibility}
            onDrawStart={onDrawStart}
            onDrawMove={onDrawMove}
            onDrawEnd={onDrawEnd}
          />
        );
      })}
    </div>
  );
}

type NotePageSurfaceProps = DrawHandlers & {
  pageNumber: number;
  strokes: Stroke[];
  playhead?: number;
  tool: Tool;
  width: number;
  height: number;
  paper: PaperKind | undefined;
  onVisibility: (pageNumber: number, ratio: number) => void;
};

function NotePageSurface({
  pageNumber,
  strokes,
  playhead,
  tool,
  width,
  height,
  paper,
  onVisibility,
  onDrawStart,
  onDrawMove,
  onDrawEnd,
}: NotePageSurfaceProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const inkRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const wrapper = wrapRef.current;
    if (!wrapper) return undefined;
    const observer = new IntersectionObserver(([entry]) => {
      onVisibility(pageNumber, entry?.intersectionRatio ?? 0);
    }, { threshold: [0, 0.2, 0.5, 0.8, 1] });
    observer.observe(wrapper);
    return () => {
      observer.disconnect();
      onVisibility(pageNumber, 0);
    };
  }, [onVisibility, pageNumber]);

  useEffect(() => {
    const canvas = inkRef.current;
    if (!canvas) return;
    const scale = Math.max(
      0.5,
      Math.min(window.devicePixelRatio || 1, 2, MAX_CANVAS_SIDE / Math.max(width, height)),
    );
    const nextWidth = Math.ceil(width * scale);
    const nextHeight = Math.ceil(height * scale);
    if (canvas.width !== nextWidth || canvas.height !== nextHeight) {
      canvas.width = nextWidth;
      canvas.height = nextHeight;
    }
    redrawPage(canvas, strokes, playhead);
  }, [height, playhead, strokes, width]);

  return (
    <div
      className="pdf-workspace document-page note-page"
      ref={wrapRef}
      data-page-number={pageNumber}
      style={{ width, height, ...paperStyle(paper, width) }}
    >
      <canvas
        ref={inkRef}
        className={`ink-canvas${tool === 'eraser' ? ' eraser-cursor' : ''}`}
        style={{ width, height }}
        onPointerDown={(event) => onDrawStart(event.currentTarget, event, pageNumber)}
        onPointerMove={(event) => onDrawMove(event.currentTarget, event)}
        onPointerUp={onDrawEnd}
        onPointerCancel={onDrawEnd}
        aria-label={`${pageNumber}쪽 필기 영역`}
      />
    </div>
  );
}