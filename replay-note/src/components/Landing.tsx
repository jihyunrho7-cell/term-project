import { useEffect, useRef } from 'react';
import '../landing.css';
import Icon, { type IconName } from './Icon';
import Showcase from './Showcase';

const REVEAL_TARGETS =
  '.lp-section > *, .lp-audience article, .lp-features li, .lp-steps li, .lp-plan, .sc-tabs, .sc-stage, .lp-bottom > *';

/** 화면을 내리면 요소가 아래에서 부드럽게 나타나게 한다. 모션 줄이기 설정에서는 쓰지 않는다. */
function useScrollReveal(root: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const container = root.current;
    if (!container || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    if (!('IntersectionObserver' in window)) return undefined;
    const items = Array.from(container.querySelectorAll<HTMLElement>(REVEAL_TARGETS));
    items.forEach((item) => {
      const siblings = Array.from(item.parentElement?.children ?? []).filter((el) => el.matches(REVEAL_TARGETS));
      item.style.setProperty('--reveal-delay', `${Math.min(siblings.indexOf(item), 5) * 80}ms`);
      item.classList.add('reveal');
    });
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('in');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: '0px 0px -6% 0px' },
    );
    items.forEach((item) => observer.observe(item));
    return () => observer.disconnect();
  }, [root]);
}

type Props = {
  onStart: () => void;
  onLibrary: () => void;
};

const AUDIENCES: { icon: IconName; title: string; text: string }[] = [
  {
    icon: 'pen',
    title: '교사·강사',
    text: '수업 자료에 필기하고 설명 과정을 반복해서 쓰는 분께 가장 잘 맞아요. 한 번 쓴 풀이를 쓴 순서 그대로 다시 보여 주세요.',
  },
  {
    icon: 'highlighter',
    title: '학생·수험생',
    text: '강의 자료와 풀이 과정을 복습하려는 분께 좋아요. 정답만이 아니라 풀이의 흐름을 다시 따라가 보세요.',
  },
];

const FEATURES: { icon: IconName; title: string; text: string }[] = [
  {
    icon: 'pen',
    title: '문서 위에 바로 필기',
    text: 'PDF·Word·PowerPoint·한글 문서를 열어 펜, 형광펜, 지우개로 쓰세요. 원본 문서는 수정되지 않아요.',
  },
  {
    icon: 'notebook',
    title: '빈 노트북도 그대로',
    text: '백지, 점선, 줄 노트, 모눈, 코넬, 법률 노트까지. 종이를 골라 바로 쓰고 쪽을 늘려 가요.',
  },
  {
    icon: 'play',
    title: '쓴 과정 그대로 재생',
    text: '획의 위치와 시간이 자동으로 기록돼요. 0.5배·1배·2배속으로, 3초 구간 단위로 이동하며 다시 봐요.',
  },
  {
    icon: 'sidebar',
    title: '쪽 미리보기와 확대·축소',
    text: '왼쪽에서 모든 쪽의 필기를 한눈에 보고, 50%부터 300%까지 배율을 바꿔 가며 정확히 써요.',
  },
  {
    icon: 'rect',
    title: '도형과 Shift 보정',
    text: '직선·사각형·원을 끌어서 그려요. Shift를 누르면 정사각형, 정원, 45° 직선으로 바로잡아 줘요.',
  },
  {
    icon: 'save',
    title: '내 기기에만 저장',
    text: '가입도 서버도 없어요. 문서와 필기는 이 브라우저에만 저장되고, 작업 중인 내용은 자동으로 임시 저장돼요.',
  },
];

const STEPS = [
  { n: '1', title: '열기', text: '노트북을 만들거나 수업 자료를 불러와요.' },
  { n: '2', title: '쓰기', text: '평소처럼 쓰면 순서와 속도가 저절로 기록돼요.' },
  { n: '3', title: '다시 보기', text: '재생 버튼으로 쓴 과정을 그대로 되짚어요.' },
];

const COMING = ['텍스트 상자', '이미지 삽입', '올가미 선택', '판 파일 내보내기', '필기 입힌 PDF 저장'];

export default function Landing({ onStart, onLibrary }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  useScrollReveal(rootRef);
  return (
    <div className="lp" ref={rootRef}>
      <section className="lp-hero">
        <p className="lp-eyebrow">수업 판서를 과정까지 남기는 노트</p>
        <h1>
          쓰는 과정까지
          <br />
          기록하는 노트
        </h1>
        <p className="lp-lead">
          문서 위에 필기하면 쓴 순서와 속도가 그대로 남아요.
          <br />
          수업 판서를 한 번만 쓰고, 몇 번이든 다시 보여 주세요.
        </p>
        <div className="lp-cta">
          <button className="lp-btn primary" onClick={onStart}>
            무료로 시작하기
          </button>
          <button className="lp-btn" onClick={() => document.getElementById('features')?.scrollIntoView({ behavior: 'smooth' })}>
            기능 살펴보기
          </button>
        </div>
        <p className="lp-note">무료 회원가입 후 바로 시작 · 문서는 내 기기에만 저장돼요</p>
        <DemoScreen />
      </section>

      <Showcase />

      <section className="lp-section" aria-labelledby="who">
        <p className="lp-kicker">대상</p>
        <h2 id="who">가르치고 배우는 모든 분께</h2>
        <div className="lp-audience">
          {AUDIENCES.map((item) => (
            <article key={item.title}>
              <span className="lp-ico">
                <Icon name={item.icon} size={22} />
              </span>
              <h3>{item.title}</h3>
              <p>{item.text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="lp-section" id="features" aria-labelledby="features-title">
        <p className="lp-kicker">기능</p>
        <h2 id="features-title">필기에 필요한 것만, 한 화면에</h2>
        <p className="lp-sub">익숙한 필기 앱의 편안함에 ‘과정 재생’을 더했어요.</p>
        <ul className="lp-features">
          {FEATURES.map((item) => (
            <li key={item.title}>
              <span className="lp-ico line">
                <Icon name={item.icon} size={22} />
              </span>
              <div>
                <h3>{item.title}</h3>
                <p>{item.text}</p>
              </div>
            </li>
          ))}
        </ul>
        <p className="lp-coming">
          <strong>준비 중</strong> {COMING.join(' · ')}
        </p>
      </section>

      <section className="lp-section" aria-labelledby="how-title">
        <p className="lp-kicker">사용 방법</p>
        <h2 id="how-title">세 단계면 충분해요</h2>
        <ol className="lp-steps">
          {STEPS.map((step) => (
            <li key={step.n}>
              <span className="lp-step-n">{step.n}</span>
              <h3>{step.title}</h3>
              <p>{step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="lp-section" id="pricing" aria-labelledby="pricing-title">
        <p className="lp-kicker">요금</p>
        <h2 id="pricing-title">2개월 무료로 시작하세요</h2>
        <p className="lp-sub">처음 2개월은 모든 기능을 무료로 써 보세요. 이후에는 아래 두 요금제 중 맞는 것을 고르면 돼요. 요금은 정식 출시 때 적용할 예정입니다.</p>
        <div className="lp-plans">
          <article className="lp-plan">
            <h3>무료 체험</h3>
            <p className="lp-price">
              0원<span> / 처음 2개월</span>
            </p>
            <p className="lp-for">처음 오신 모든 분</p>
            <ul>
              <li>Pro의 모든 기능을 2개월간 그대로</li>
              <li>노트북·문서 개수 제한 없음</li>
              <li>무료 가입 후 바로 시작 (주 5쪽)</li>
              <li>2개월 뒤 학생 또는 Pro 요금제 선택</li>
            </ul>
            <button className="lp-btn" onClick={onStart}>
              무료로 시작
            </button>
          </article>
          <article className="lp-plan">
            <h3>학생</h3>
            <p className="lp-price">
              월 1,900원<span> / 학생 인증 시</span>
            </p>
            <p className="lp-for">재학 중인 학생</p>
            <ul>
              <li>Pro의 모든 기능</li>
              <li>재학 확인 후 적용 (예정)</li>
              <li>복습·오답 정리용으로 부담 없이</li>
            </ul>
            <button className="lp-btn" onClick={onLibrary}>
              보관함 열기
            </button>
          </article>
          <article className="lp-plan featured">
            <span className="lp-badge">추천</span>
            <h3>Pro</h3>
            <p className="lp-price">
              월 3,900원<span> / 연 결제 시 월 2,900원</span>
            </p>
            <p className="lp-for">선생님·학원 강사 등 학생 외 모든 분</p>
            <ul>
              <li>노트북·문서 무제한</li>
              <li>판 파일 내보내기, 필기 입힌 PDF (예정)</li>
              <li>텍스트 상자·이미지·올가미 (출시 순서대로)</li>
              <li>백업과 기기 간 동기화 (예정)</li>
            </ul>
            <button className="lp-btn primary" onClick={onStart}>
              2개월 무료로 시작
            </button>
          </article>
        </div>
        <p className="lp-fine">요금과 제공 범위는 정식 출시 전에 바뀔 수 있어요. 결제 기능은 아직 연결되어 있지 않습니다.</p>
      </section>

      <section className="lp-bottom" aria-labelledby="cta-title">
        <h2 id="cta-title">지금 수업 자료 하나로 써 보세요</h2>
        <p>가입도 설치도 필요 없어요. 브라우저에서 바로 열려요.</p>
        <div className="lp-cta">
          <button className="lp-btn primary" onClick={onStart}>
            무료로 시작하기
          </button>
        </div>
      </section>

      <section className="lp-section lp-info" aria-labelledby="env">
        <h2 id="env">이용 안내</h2>
        <ul>
          <li>PC와 태블릿의 최신 웹 브라우저에서 쓸 수 있어요. 마우스·전용 펜으로 필기하고 손가락으로 화면을 옮겨요.</li>
          <li>문서와 필기는 현재 브라우저의 로컬 저장소에만 저장돼요. 브라우저 데이터를 지우면 함께 삭제될 수 있어요.</li>
          <li>
            사용 소감이나 불편한 점은{' '}
            <a href="https://github.com/jihyunrho7-cell/term-project/issues" target="_blank" rel="noreferrer">
              GitHub Issues
            </a>
            에 남겨 주세요.
          </li>
        </ul>
      </section>
    </div>
  );
}

/** 실제 편집 화면처럼 움직이는 데모: 쓰는 장면 → 같은 과정을 재생하는 장면을 반복한다. */
function DemoScreen() {
  return (
    <div
      className="demo"
      role="img"
      aria-label="T.note 사용 장면: 문서 위에 형광펜과 펜으로 필기하고, 같은 과정을 재생 패널로 다시 보여 주는 반복 화면"
    >
      <div className="demo-bar">
        <span className="demo-tools">
          <Icon name="hand" size={17} />
          <span className="on">
            <Icon name="pen" size={17} />
          </span>
          <Icon name="highlighter" size={17} />
          <Icon name="eraser" size={17} />
          <Icon name="rect" size={17} />
        </span>
        <span className="demo-title">이차방정식 풀이.pdf</span>
        <span className="demo-zoom">100%</span>
      </div>
      <div className="demo-body">
        <div className="demo-side">
          <span className="on" />
          <span />
          <span />
        </div>
        <div className="demo-page">
          <p className="demo-h">3. 이차방정식</p>
          <p className="demo-q">
            <span className="demo-hl-target">x² − 5x + 6 = 0</span> 의 해를 구하시오.
          </p>
          <svg viewBox="0 0 440 210" aria-hidden="true">
            <path className="s s1" pathLength="1" d="M5 0 L 84 0" stroke="#facc15" strokeWidth="17" strokeLinecap="butt" opacity=".4" />
            <path className="s s2" pathLength="1" d="M30 76 C 70 64, 100 90, 140 78 S 210 66, 250 80 S 320 90, 380 72" stroke="#2563eb" strokeWidth="3.4" />
            <path className="s s3" pathLength="1" d="M34 122 C 60 108, 70 138, 96 122 M116 116 L 156 134 M156 116 L 116 134 M176 126 L 236 126 M176 134 L 236 134 M256 114 C 276 104, 292 124, 276 136 S 258 148, 292 144" stroke="#2563eb" strokeWidth="3.4" />
            <path className="s s4" pathLength="1" d="M214 168 C 214 152, 300 152, 300 172 C 300 192, 214 192, 214 168 Z" stroke="#dc2626" strokeWidth="3.2" />
            <path className="s s5" pathLength="1" d="M60 190 L 190 190" stroke="#15803d" strokeWidth="3.4" />
          </svg>
        </div>
        <div className="demo-play">
          <strong>필기 과정</strong>
          <div className="demo-state">
            <span className="writing">● 쓰는 중</span>
            <span className="replay">▶ 재생 중 · 2x</span>
          </div>
          <div className="demo-speed">
            <span>0.5x</span>
            <span>1x</span>
            <span className="on">2x</span>
          </div>
          <div className="demo-progress">
            <span />
          </div>
          <div className="demo-seg">
            <i />
            <i />
            <i />
            <i />
          </div>
        </div>
      </div>
    </div>
  );
}
