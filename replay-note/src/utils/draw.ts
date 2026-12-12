import type { Point, Stroke } from '../types';

export const CANVAS_W = 1000;
export const CANVAS_H = 600;

function applyStyle(ctx: CanvasRenderingContext2D, stroke: Stroke) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = stroke.width;
  ctx.strokeStyle = stroke.color;
  // 지우개는 투명하게 지워서 재생·다시 그리기에서도 같은 결과가 나오게 한다
  ctx.globalCompositeOperation =
    stroke.tool === 'eraser' ? 'destination-out' : 'source-over';
}

/** 두 점 사이 선분 하나만 그린다 (필기 중 실시간 표시용). a === b 이면 점이 찍힌다 */
export function drawSegment(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  a: Point,
  b: Point,
) {
  ctx.save();
  applyStyle(ctx, stroke);
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  ctx.restore();
}

/** tLimit 시각까지 기록된 점만 이용해 획을 그린다 */
function drawStroke(ctx: CanvasRenderingContext2D, stroke: Stroke, tLimit: number) {
  const pts = stroke.points;
  if (pts.length === 0 || pts[0].t > tLimit) return;

  ctx.save();
  applyStyle(ctx, stroke);
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  if (pts.length === 1) ctx.lineTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length && pts[i].t <= tLimit; i++) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.stroke();
  ctx.restore();
}

/** 캔버스를 비우고 tLimit 시각까지의 모든 획을 순서대로 다시 그린다 */
export function redraw(
  ctx: CanvasRenderingContext2D,
  strokes: Stroke[],
  tLimit = Infinity,
) {
  ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
  for (const s of strokes) {
    if (s.points.length > 0 && s.points[0].t > tLimit) break; // 획은 시간순
    drawStroke(ctx, s, tLimit);
  }
}

/** 판서의 전체 기록 시간(ms) */
export function totalDuration(strokes: Stroke[]): number {
  const last = strokes[strokes.length - 1];
  return last && last.points.length > 0 ? last.points[last.points.length - 1].t : 0;
}
