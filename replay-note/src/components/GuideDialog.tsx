import { useEffect, useLayoutEffect, useState } from 'react';

type Props = { onClose: () => void };

type Step = { target: string; text: string; panel?: boolean };

/** 버튼 아래에 말풍선을 띄워 설명하고, 화면을 탭하면 다음 설명으로 넘어간다. */
const STEPS: Step[] = [
  { target: 'button[aria-label="펜"]', text: '펜이에요. 옆의 형광펜·직선·사각형·원도 같은 줄에 있어요. 색과 굵기는 바로 아래 줄에서 바꿔요.' },
  { target: 'button[aria-label="지우개"]', text: '지우개예요. 누르면 "픽셀 지우개"(닿은 부분만)와 "대상 지우개"(획 통째로)를 고를 수 있어요.' },
  { target: 'button[aria-label="레이저 포인터"]', text: '레이저 포인터예요. 누른 채 움직이면 빨간 점이 따라와요. 설명할 때 가리키는 용도라 기록에는 남지 않아요.' },
  { target: 'button[aria-label="필기 과정 재생 패널"]', text: '필기 과정 창을 열고 닫는 버튼이에요. 지금은 열려 있어요.' },
  { target: '.playback-buttons', panel: true, text: '▶ 재생을 누르면 쓴 순서와 속도 그대로 다시 써져요. 재생하는 도중에도 직접 써서 덧붙일 수 있어요.' },
  { target: '.playback-speeds', panel: true, text: '0.5배·1배·2배로 재생 속도를 바꿔요.' },
  { target: '.layer-tools', panel: true, text: '아래 "레이어"는 3초마다 한 장씩 쌓여요. (0–3초, 3–6초, …) 누르면 그 장면으로 이동하고, ◉로 숨기거나 ▲▼로 순서를 바꿔요. 이 화살표로 되돌릴 수 있어요.' },
  { target: 'button[aria-label="손가락 필기"]', text: '손가락 필기 버튼이에요. 켜면 손가락으로 쓰고, 두 손가락으로 화면을 옮겨요.' },
  { target: 'button[aria-label="PDF로 내보내기"]', text: '필기를 입힌 PDF로 내보내요.' },
  { target: '.gn-save', text: '저장은 내 기기에 보관돼요. 저장하지 않고 나가면 경고가 떠요.' },
  { target: 'button[aria-label="사용 가이드"]', text: '이 설명은 이 버튼으로 언제든 다시 볼 수 있어요.' },
];

export const GUIDE_KEY = 't-note-guide-seen';

type Place = { top: number; left: number; arrow: number; width: number; found: boolean };

function locate(selector: string): Place {
  const el = document.querySelector(selector) as HTMLElement | null;
  const width = Math.min(300, window.innerWidth - 16);
  if (!el) return { top: 80, left: Math.max(8, (window.innerWidth - width) / 2), arrow: width / 2, width, found: false };
  const r = el.getBoundingClientRect();
  const center = r.left + r.width / 2;
  const left = Math.min(Math.max(8, center - width / 2), window.innerWidth - width - 8);
  return { top: Math.min(r.bottom + 12, window.innerHeight - 160), left, arrow: Math.min(Math.max(16, center - left), width - 16), width, found: true };
}

export default function GuideDialog({ onClose }: Props) {
  const [index, setIndex] = useState(0);
  const [place, setPlace] = useState<Place>(() => locate(STEPS[0].target));
  const step = STEPS[index];
  const last = index === STEPS.length - 1;

  useLayoutEffect(() => {
    // 보이지 않는 대상(예: 창이 닫힌 패널)은 건너뛴다.
    if (!document.querySelector(step.target)) {
      if (index < STEPS.length - 1) setIndex(index + 1);
      else finish();
      return undefined;
    }
    const update = () => setPlace(locate(step.target));
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  useEffect(() => {
    const el = document.querySelector(step.target);
    el?.classList.add('guide-spot');
    return () => el?.classList.remove('guide-spot');
  }, [step]);

  function finish() {
    try {
      localStorage.setItem(GUIDE_KEY, '1');
    } catch {
      /* ignore */
    }
    onClose();
  }

  function next() {
    if (last) finish();
    else setIndex(index + 1);
  }

  return (
    <div className="guide-layer" onClick={next} role="presentation">
      <div className="guide-bubble" role="dialog" aria-label="사용 가이드" style={{ top: place.top, left: place.left, width: place.width }} onClick={(event) => event.stopPropagation()}>
        <span className="guide-arrow" style={{ left: place.arrow }} />
        <p className="guide-count">사용 가이드 {index + 1} / {STEPS.length}</p>
        <p className="guide-text">{step.text}</p>
        <div className="guide-foot">
          <button className="guide-skip" onClick={finish}>건너뛰기</button>
          <button className="guide-next" onClick={next}>{last ? '시작하기' : '다음'}</button>
        </div>
        <p className="guide-tap">화면을 탭해도 다음으로 넘어가요</p>
      </div>
    </div>
  );
}