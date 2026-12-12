import Icon, { type IconName } from './Icon';

type Props = {
  onStart: () => void;
  onLibrary: () => void;
};

const AUDIENCES = [
  { tone: 'yellow', title: '과외 선생님', text: '같은 교재로 여러 학생을 가르칠 때, 풀이 순서를 매번 다시 쓰지 않아도 돼요.' },
  { tone: 'blue', title: '학원·소규모 강의', text: '수업 자료 위에 쓴 판서를 쓴 순서 그대로 다시 보여 줄 수 있어요.' },
  { tone: 'green', title: '복습하는 학생', text: '완성된 필기만 보지 말고, 어떻게 풀었는지 과정을 다시 따라가 보세요.' },
];

const BENTO: { tone: string; icon: IconName; title: string; text: string; wide?: boolean }[] = [
  {
    tone: 'pink',
    icon: 'pen',
    title: '문서 위에 바로 필기',
    text: 'PDF·Word·PowerPoint·한글 문서를 열고, 펜·형광펜·지우개로 쓰세요. 원본 문서는 수정되지 않아요.',
    wide: true,
  },
  {
    tone: 'blue',
    icon: 'play',
    title: '쓴 과정 그대로 재생',
    text: '획의 위치와 시간이 자동으로 기록돼요. 0.5x · 1x · 2x 배속과 3초 구간 이동을 지원해요.',
  },
  {
    tone: 'yellow',
    icon: 'sidebar',
    title: '페이지 미리보기',
    text: '왼쪽 사이드바에서 모든 쪽의 필기를 한눈에 보고 눌러서 바로 이동해요.',
  },
  {
    tone: 'green',
    icon: 'zoom-in',
    title: '확대 · 축소',
    text: '50%부터 300%까지. Ctrl+휠이나 버튼으로 배율을 바꿔 작은 글씨도 정확히 써요.',
  },
  {
    tone: 'purple',
    icon: 'rect',
    title: '도형 도구',
    text: '직선·사각형·원을 끌어서 그리면 그리는 과정도 함께 기록돼요.',
  },
  {
    tone: 'gray',
    icon: 'save',
    title: '내 기기에만 저장',
    text: '가입도 서버도 없어요. 문서와 필기는 이 브라우저에만 저장되고, 작업 중인 판은 자동으로 임시 저장돼요.',
    wide: true,
  },
];

const STEPS = [
  { n: '1', title: '문서 가져오기', text: '수업 자료를 올려요. 파일은 서버로 가지 않아요.' },
  { n: '2', title: '쓰기', text: '펜으로 풀이를 써요. 순서와 속도가 저절로 기록돼요.' },
  { n: '3', title: '다시 보기', text: '재생 버튼으로 쓴 과정을 그대로 다시 봐요.' },
];

const TOOLS = [
  '펜',
  '형광펜',
  '지우개',
  '직선 · 사각형 · 원',
  '이동(손) 도구',
  '실행 취소 · 다시 실행',
  '색상 · 굵기 조절',
  '확대 · 축소',
  '페이지 미리보기',
  '전체 화면',
  '단축키 (Ctrl+Z / Ctrl+휠)',
];

const COMING = ['텍스트 상자', '이미지 삽입', '올가미 선택', '판 파일 내보내기', '필기 입힌 PDF 저장'];

export default function Landing({ onStart, onLibrary }: Props) {
  function scrollTo(id: string) {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
  }

  return (
    <div className="landing nt">
      <section className="nt-hero">
        <p className="nt-pill">문서 판서 노트 · 베타</p>
        <h1>
          쓰는 과정까지
          <br />
          기록하는 노트.
        </h1>
        <p className="nt-lead">
          PDF 위에 쓰면 쓴 순서가 그대로 남아요. 수업 판서를 한 번만 쓰고, 몇 번이든 다시 보여 주세요.
        </p>
        <div className="nt-cta">
          <button className="nt-btn dark" onClick={onStart}>
            문서 열고 시작하기
          </button>
          <button className="nt-btn light" onClick={() => scrollTo('features')}>
            기능 살펴보기
          </button>
        </div>
        <p className="nt-note">가입 없이 바로 · 문서는 내 기기에만 저장돼요</p>

        <div className="nt-mock" role="img" aria-label="T.note 편집 화면 예시: 위쪽 도구 모음, 왼쪽 쪽 미리보기, 가운데 필기 중인 문서, 오른쪽 재생 패널">
          <div className="mock-bar">
            <span className="mock-dot" />
            <span className="mock-dot" />
            <span className="mock-dot" />
            <span className="mock-title">8주차 교안.pdf</span>
            <span className="mock-tools">
              <Icon name="hand" size={16} />
              <Icon name="pen" size={16} />
              <Icon name="highlighter" size={16} />
              <Icon name="eraser" size={16} />
              <Icon name="rect" size={16} />
            </span>
            <span className="mock-zoom">100%</span>
          </div>
          <div className="mock-body">
            <div className="mock-side">
              <div className="mock-thumb on" />
              <div className="mock-thumb" />
              <div className="mock-thumb" />
            </div>
            <div className="mock-page">
              <div className="mock-line w60" />
              <div className="mock-line w90" />
              <div className="mock-line w75" />
              <div className="mock-line w85" />
              <svg viewBox="0 0 420 150" aria-hidden="true">
                <path d="M20 40 C 80 10, 120 90, 190 50 S 300 20, 390 60" fill="none" stroke="#2563eb" strokeWidth="4" strokeLinecap="round" />
                <path d="M30 110 L 160 128 L 220 82" fill="none" stroke="#dc2626" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
                <rect x="250" y="90" width="120" height="44" rx="4" fill="none" stroke="#15803d" strokeWidth="4" />
              </svg>
            </div>
            <div className="mock-play">
              <strong>필기 과정</strong>
              <span className="mock-btn">▶ 재생</span>
              <div className="mock-speed">
                <span>0.5x</span>
                <span className="on">1x</span>
                <span>2x</span>
              </div>
              <div className="mock-bar-progress">
                <span />
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="nt-section" aria-labelledby="who">
        <h2 id="who">이런 분들을 위해 만들었어요</h2>
        <div className="nt-grid3">
          {AUDIENCES.map((item) => (
            <article className={`nt-card ${item.tone}`} key={item.title}>
              <h3>{item.title}</h3>
              <p>{item.text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="nt-section" id="features" aria-labelledby="features-title">
        <h2 id="features-title">필기에 필요한 것만, 한 화면에</h2>
        <p className="nt-sub">굿노트 같은 필기 앱의 편한 점에 ‘과정 재생’을 더했어요.</p>
        <div className="nt-bento">
          {BENTO.map((item) => (
            <article className={`nt-card ${item.tone}${item.wide ? ' wide' : ''}`} key={item.title}>
              <span className="nt-icon">
                <Icon name={item.icon} size={22} />
              </span>
              <h3>{item.title}</h3>
              <p>{item.text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="nt-section" id="how" aria-labelledby="how-title">
        <h2 id="how-title">세 단계면 충분해요</h2>
        <ol className="nt-steps">
          {STEPS.map((step) => (
            <li key={step.n}>
              <span className="nt-step-n">{step.n}</span>
              <h3>{step.title}</h3>
              <p>{step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="nt-section" aria-labelledby="tools-title">
        <h2 id="tools-title">지금 쓸 수 있는 도구</h2>
        <ul className="nt-chips">
          {TOOLS.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <p className="nt-sub">
          <strong>준비 중:</strong> {COMING.join(' · ')}
        </p>
      </section>

      <section className="nt-cta-band" aria-labelledby="cta-title">
        <h2 id="cta-title">지금 수업 자료 하나로 써 보세요</h2>
        <p>가입도 설치도 필요 없어요. 브라우저에서 바로 열려요.</p>
        <div className="nt-cta">
          <button className="nt-btn dark" onClick={onStart}>
            문서 열고 시작하기
          </button>
          <button className="nt-btn light" onClick={onLibrary}>
            내 보관함 열기
          </button>
        </div>
      </section>

      <section className="nt-section nt-small" aria-labelledby="env">
        <h2 id="env">이용 안내</h2>
        <ul className="plain">
          <li>PC와 태블릿의 최신 웹 브라우저에서 쓸 수 있어요. 마우스와 전용 펜으로 필기하고 손가락으로 화면을 옮겨요.</li>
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
