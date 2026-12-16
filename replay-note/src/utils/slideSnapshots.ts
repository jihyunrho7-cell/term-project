/*
 * PPTX 슬라이드 스냅샷 저장소.
 * PPTX 뷰어는 화면 근처 슬라이드만 그리므로, 그려진 슬라이드를 복제해 두었다가
 * 사이드바 미리보기와 레이어 창에서 슬라이드 모습을 보여 준다.
 */

export type SlideSnapshot = { node: HTMLElement; width: number; height: number };

const snapshots = new Map<string, SlideSnapshot>();
const listeners = new Set<() => void>();
let version = 0;

const keyOf = (docId: string, pageNumber: number) => `${docId}:${pageNumber}`;

function emit() {
  version += 1;
  listeners.forEach((listener) => listener());
}

export function subscribeSlideSnapshots(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function slideSnapshotVersion(): number {
  return version;
}

export function hasSlideSnapshot(docId: string, pageNumber: number): boolean {
  return snapshots.has(keyOf(docId, pageNumber));
}

export function getSlideSnapshot(docId: string, pageNumber: number): SlideSnapshot | undefined {
  return snapshots.get(keyOf(docId, pageNumber));
}

export function clearSlideSnapshots(docId: string) {
  let changed = false;
  for (const key of [...snapshots.keys()]) {
    if (key.startsWith(`${docId}:`)) {
      snapshots.delete(key);
      changed = true;
    }
  }
  if (changed) emit();
}

/** 뷰어가 그린 슬라이드를 필기 캔버스 등을 뺀 복제본으로 저장한다. */
export function captureSlide(docId: string, pageNumber: number, slide: HTMLElement) {
  const clone = slide.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('.tnote-office-ink, canvas.ink-canvas, .fv-print-mask-canvas').forEach((element) => element.remove());
  clone.removeAttribute('id');
  clone.querySelectorAll('[id]').forEach((element) => element.removeAttribute('id'));
  const rect = slide.getBoundingClientRect();
  const zoomed = slide.offsetWidth || rect.width;
  const width = Number.parseFloat(slide.style.width) || zoomed || 1280;
  const height = Number.parseFloat(slide.style.height) || slide.offsetHeight || (width * 9) / 16;
  Object.assign(clone.style, { position: 'relative', width: `${width}px`, height: `${height}px`, margin: '0', transform: 'none' });
  snapshots.set(keyOf(docId, pageNumber), { node: clone, width, height });
  emit();
}
