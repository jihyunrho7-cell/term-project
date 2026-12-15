import type { Point, Stroke } from '../types';

export const PAGE_UNITS = 10000;
export const PARAGRAPH_IDLE_MS = 5000;
export const HIGHLIGHTER_SCALE = 3;
export const HIGHLIGHTER_ALPHA = 0.38;

function strokeStyle(ctx: CanvasRenderingContext2D, stroke: Stroke, width: number) {
  ctx.globalCompositeOperation = stroke.tool === 'eraser' ? 'destination-out' : 'source-over';
  ctx.globalAlpha = stroke.tool === 'highlighter' ? 0.32 : 1;
  ctx.strokeStyle = stroke.color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = width;
}

function drawStroke(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  canvas: HTMLCanvasElement,
  timeLimit = Number.POSITIVE_INFINITY,
) {
  const points = stroke.points.filter((point) => point.t <= timeLimit);
  if (points.length === 0) return;
  const scale = canvas.width / PAGE_UNITS;
  const baseWidth = stroke.width * scale;
  if (stroke.tool === 'highlighter') {
    // 형광펜: 한 번에 그려야 겹치는 부분이 진해지지 않고, 굵고 반투명하게 보인다.
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = HIGHLIGHTER_ALPHA;
    ctx.strokeStyle = stroke.color;
    ctx.lineCap = 'square';
    ctx.lineJoin = 'round';
    ctx.lineWidth = baseWidth * HIGHLIGHTER_SCALE;
    ctx.beginPath();
    ctx.moveTo((points[0].x / PAGE_UNITS) * canvas.width, (points[0].y / PAGE_UNITS) * canvas.height);
    if (points.length === 1) {
      ctx.lineTo((points[0].x / PAGE_UNITS) * canvas.width + 0.01, (points[0].y / PAGE_UNITS) * canvas.height);
    }
    for (let index = 1; index < points.length; index += 1) {
      ctx.lineTo((points[index].x / PAGE_UNITS) * canvas.width, (points[index].y / PAGE_UNITS) * canvas.height);
    }
    ctx.stroke();
    ctx.restore();
    return;
  }
  ctx.save();
  strokeStyle(ctx, stroke, baseWidth);
  if (points.length === 1) {
    ctx.beginPath();
    ctx.arc(
      (points[0].x / PAGE_UNITS) * canvas.width,
      (points[0].y / PAGE_UNITS) * canvas.height,
      (baseWidth * Math.max(0.35, points[0].pressure || 0.5) * 2) / 2,
      0,
      Math.PI * 2,
    );
    ctx.fillStyle = stroke.color;
    ctx.fill();
    ctx.restore();
    return;
  }
  // 점과 점 사이의 중점을 이어 부드러운 곡선으로 그린다(손으로 쓴 획이 각져 보이지 않게).
  const px = (point: Point) => (point.x / PAGE_UNITS) * canvas.width;
  const py = (point: Point) => (point.y / PAGE_UNITS) * canvas.height;
  const count = points.length;
  for (let index = 1; index < count; index += 1) {
    const previous = points[index - 1];
    const point = points[index];
    // 압력 0.5(마우스·손가락 기본값)일 때 슬라이더 굵기와 같은 굵기가 되도록 2배로 그린다.
    ctx.lineWidth = baseWidth * Math.max(0.35, point.pressure || 0.5) * 2;
    ctx.beginPath();
    const startX = index === 1 ? px(previous) : (px(previous) + px(points[index - 2])) / 2;
    const startY = index === 1 ? py(previous) : (py(previous) + py(points[index - 2])) / 2;
    ctx.moveTo(startX, startY);
    if (index === count - 1) {
      ctx.quadraticCurveTo(px(previous), py(previous), px(point), py(point));
    } else {
      ctx.quadraticCurveTo(px(previous), py(previous), (px(previous) + px(point)) / 2, (py(previous) + py(point)) / 2);
    }
    ctx.stroke();
  }  ctx.restore();
}

export function redrawPage(
  canvas: HTMLCanvasElement,
  strokes: Stroke[],
  timeLimit = Number.POSITIVE_INFINITY,
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (const stroke of strokes) drawStroke(ctx, stroke, canvas, timeLimit);
}

export function drawLiveSegment(
  canvas: HTMLCanvasElement,
  stroke: Stroke,
  from: Point,
  to: Point,
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const scale = canvas.width / PAGE_UNITS;
  const pts = stroke.points;
  const n = pts.length;
  const px = (point: Point) => (point.x / PAGE_UNITS) * canvas.width;
  const py = (point: Point) => (point.y / PAGE_UNITS) * canvas.height;
  ctx.save();
  strokeStyle(ctx, stroke, stroke.width * scale * Math.max(0.35, to.pressure || 0.5) * 2);
  ctx.beginPath();
  if (n >= 3 && pts[n - 1] === to) {
    // 직전 두 점의 중점에서 새 점 쪽 중점까지 곡선으로 잇는다(최종 그림과 같은 모양).
    const p0 = pts[n - 3];
    const p1 = pts[n - 2];
    ctx.moveTo((px(p0) + px(p1)) / 2, (py(p0) + py(p1)) / 2);
    ctx.quadraticCurveTo(px(p1), py(p1), (px(p1) + px(to)) / 2, (py(p1) + py(to)) / 2);
  } else {
    ctx.moveTo(px(from), py(from));
    ctx.lineTo(px(to), py(to));
  }
  ctx.stroke();
  ctx.restore();
}
export type Bounds = { minX: number; minY: number; maxX: number; maxY: number };

/** 획들이 차지하는 영역(선 굵기 반영). 지우개 획은 제외한다. */
export function strokeBounds(strokes: Stroke[]): Bounds | null {
  let bounds: Bounds | null = null;
  for (const stroke of strokes) {
    if (stroke.tool === 'eraser') continue;
    const pad = (stroke.width * (stroke.tool === 'highlighter' ? HIGHLIGHTER_SCALE : 1)) / 2;
    for (const point of stroke.points) {
      if (!bounds) {
        bounds = { minX: point.x - pad, minY: point.y - pad, maxX: point.x + pad, maxY: point.y + pad };
      } else {
        bounds.minX = Math.min(bounds.minX, point.x - pad);
        bounds.minY = Math.min(bounds.minY, point.y - pad);
        bounds.maxX = Math.max(bounds.maxX, point.x + pad);
        bounds.maxY = Math.max(bounds.maxY, point.y + pad);
      }
    }
  }
  return bounds;
}

/** 획의 모든 점을 바꾼다. 시간(t)은 그대로라 재생 순서는 유지된다. */
export function mapStroke(stroke: Stroke, convert: (point: Point) => { x: number; y: number }, widthScale = 1): Stroke {
  return {
    ...stroke,
    width: Math.max(6, Math.round(stroke.width * widthScale)),
    points: stroke.points.map((point) => {
      const next = convert(point);
      return {
        ...point,
        x: Math.round(Math.min(PAGE_UNITS, Math.max(0, next.x))),
        y: Math.round(Math.min(PAGE_UNITS, Math.max(0, next.y))),
      };
    }),
  };
}

export type ShapeKind = 'free' | 'line' | 'rect' | 'ellipse';

type XY = { x: number; y: number };

/**
 * Shift를 누르고 도형을 그릴 때 끝점을 보정한다.
 * 사각형·원은 정사각형·정원, 직선은 45° 단위로 맞춘다.
 * 좌표는 가로·세로 모두 0~PAGE_UNITS라서, 실제 화면 비율(aspect = 높이/너비)을 반영해 계산한다.
 */
export function constrainShape(kind: Exclude<ShapeKind, 'free'>, origin: XY, end: XY, aspect: number): XY {
  const dx = end.x - origin.x;
  const dy = (end.y - origin.y) * aspect;
  if (kind === 'line') {
    const step = Math.PI / 4;
    const angle = Math.round(Math.atan2(dy, dx) / step) * step;
    const length = Math.hypot(dx, dy);
    return {
      x: origin.x + Math.cos(angle) * length,
      y: origin.y + (Math.sin(angle) * length) / aspect,
    };
  }
  const size = Math.max(Math.abs(dx), Math.abs(dy));
  return {
    x: origin.x + (dx < 0 ? -size : size),
    y: origin.y + ((dy < 0 ? -size : size) / aspect),
  };
}

/** 도형을 획(점 목록)으로 만든다. 재생할 때 그려지는 과정이 보이도록 시간(t)을 점마다 나눠 준다. */
export function shapePoints(
  kind: Exclude<ShapeKind, 'free'>,
  from: XY,
  to: XY,
  startTime: number,
  duration = 400,
): Point[] {
  const path: XY[] = [];
  const side = (a: XY, b: XY, steps: number, skipFirst: boolean) => {
    for (let index = skipFirst ? 1 : 0; index <= steps; index += 1) {
      const ratio = index / steps;
      path.push({ x: a.x + (b.x - a.x) * ratio, y: a.y + (b.y - a.y) * ratio });
    }
  };

  if (kind === 'line') {
    side(from, to, 24, false);
  } else if (kind === 'rect') {
    const corners: XY[] = [from, { x: to.x, y: from.y }, to, { x: from.x, y: to.y }, from];
    for (let index = 0; index < 4; index += 1) side(corners[index], corners[index + 1], 16, index > 0);
  } else {
    const cx = (from.x + to.x) / 2;
    const cy = (from.y + to.y) / 2;
    const rx = Math.abs(to.x - from.x) / 2;
    const ry = Math.abs(to.y - from.y) / 2;
    const steps = 72;
    for (let index = 0; index <= steps; index += 1) {
      const angle = -Math.PI / 2 + (index / steps) * Math.PI * 2;
      path.push({ x: cx + rx * Math.cos(angle), y: cy + ry * Math.sin(angle) });
    }
  }

  const last = Math.max(1, path.length - 1);
  return path.map((point, index) => ({
    x: Math.round(point.x),
    y: Math.round(point.y),
    t: startTime + Math.round((index / last) * duration),
    pressure: 0.5,
  }));
}

export function pageDuration(strokes: Stroke[]): number {
  return strokes.reduce((latest, stroke) => {
    const last = stroke.points[stroke.points.length - 1];
    return last ? Math.max(latest, last.t) : latest;
  }, 0);
}
