type Props = {
  onStart: () => void;
  onLibrary: () => void;
};

const PROBLEMS = [
  {
    title: '매번 다시 쓰는 판서',
    text: '같은 교재로 여러 반을 가르칠 때 이미 쓴 풀이를 다시 작성해야 해요.',
  },
  {
    title: '문서와 필기의 뒤섞임',
    text: '원본 PDF는 그대로 두고 그 위에 필기만 별도 판으로 관리하고 싶어요.',
  },
  {
    title: '풀이 과정이 남지 않음',
    text: '완성된 그림만 보는 대신, 어떤 순서로 썼는지 다시 재생하고 싶어요.',
  },
];

const STEPS = [
  { n: '1', title: '문서 열기', text: 'PDF·Word·PowerPoint·한글 문서를 가져와요.' },
  { n: '2', title: '판에 쓰기', text: '페이지 위에 쓰면 획과 순서가 자동으로 기록돼요.' },
  { n: '3', title: '재생하기', text: '페이지별로 필기 과정을 다시 재생해요.' },
];

const FEATURES = [
  { title: '문서 원본 보관', text: 'PDF·Word·PowerPoint·한글 문서 위에 필기하고 원본은 수정하지 않아요.' },
  { title: '연속 페이지 필기', text: '문서를 아래로 읽으며 페이지마다 펜·형광펜·지우개로 쓸 수 있어요.' },
  { title: '자동 기록과 재생', text: '획의 위치와 시간을 기록하고 3초 구간을 골라 0.5x · 1x · 2x로 재생해요.' },
  { title: '실행 취소 · 다시 실행', text: '현재 페이지에서 작업을 되돌리거나 다시 복구할 수 있어요.' },
  { title: '자동 임시 저장', text: '작업 중인 판을 이 기기에 임시 저장해 다시 열 수 있어요.' },
  { title: '내 자료는 내 기기에', text: '문서와 필기를 서버로 전송하지 않고 브라우저에 저장해요.' },
];

const COMING = ['다른 판 기록 가져오기', '단락 편집', '판 파일 내보내기', '필기 입힌 PDF'];

export default function Landing({ onStart, onLibrary }: Props) {
  function goFeatures() {
    document.getElementById('features')?.scrollIntoView({ behavior: 'smooth' });
  }

  return (
    <div className="landing">
      <section className="hero">
        <p className="hero-label">문서 판서 노트 · 웹앱 · 베타</p>
        <h2 className="hero-title">T.note</h2>
        <p className="hero-sub">문서 위에 쓰고, 쓴 과정을 다시 보는 노트</p>
        <p className="hero-desc">
          PDF·Word·PowerPoint·한글 문서 원본은 그대로 두고 필기만 별도의 판으로 관리하세요.
          획이 자동 기록되어 페이지마다 쓴 순서대로 다시 재생할 수 있어요.
        </p>
        <div className="row hero-cta">
          <button className="primary big" onClick={onStart}>
            문서 가져오기
          </button>
          <button className="big" onClick={goFeatures}>
            주요 기능
          </button>
          <button className="link" onClick={onLibrary}>
            내 보관함 열기
          </button>
        </div>
        <p className="muted small">베타 서비스입니다. 기능과 화면은 바뀔 수 있어요.</p>

        <svg className="hero-art" viewBox="0 0 640 260" role="img" aria-label="필기 화면과 재생 버튼 예시 그림">
          <rect x="1" y="1" width="638" height="258" rx="14" fill="#fff" stroke="#cbd5e1" />
          <path d="M60 70 C 140 30, 220 120, 300 80 S 440 40, 520 90" fill="none" stroke="#111827" strokeWidth="5" strokeLinecap="round" />
          <path d="M70 150 L 250 190 L 330 120" fill="none" stroke="#2563eb" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M380 170 C 430 130, 480 220, 560 160" fill="none" stroke="#dc2626" strokeWidth="5" strokeLinecap="round" />
          <circle cx="560" cy="160" r="6" fill="#dc2626" />
          <rect x="28" y="216" width="584" height="8" rx="4" fill="#e2e8f0" />
          <rect x="28" y="216" width="360" height="8" rx="4" fill="#2563eb" />
          <polygon points="590,40 590,72 616,56" fill="#2563eb" />
        </svg>
      </section>

      <section aria-labelledby="problems">
        <h3 id="problems">이런 불편, 있으셨죠?</h3>
        <div className="cards">
          {PROBLEMS.map((p) => (
            <article className="card" key={p.title}>
              <h4>{p.title}</h4>
              <p>{p.text}</p>
            </article>
          ))}
        </div>
      </section>

      <section aria-labelledby="how">
        <h3 id="how">이렇게 쓰세요</h3>
        <ol className="steps">
          {STEPS.map((s) => (
            <li key={s.n}>
              <span className="step-n">{s.n}</span>
              <div>
                <strong>{s.title}</strong>
                <p>{s.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section id="features" aria-labelledby="features-title">
        <h3 id="features-title">T.note로 할 수 있는 일</h3>
        <div className="cards">
          {FEATURES.map((f) => (
            <article className="card" key={f.title}>
              <h4>{f.title}</h4>
              <p>{f.text}</p>
            </article>
          ))}
        </div>
        <p className="coming">
          <strong>다음 단계:</strong> {COMING.join(' · ')}
        </p>
      </section>

      <section aria-labelledby="env">
        <h3 id="env">이용 환경</h3>
        <ul className="plain">
          <li>PC와 태블릿의 최신 웹 브라우저</li>
          <li>마우스와 전용 펜으로 필기하고, 손가락으로 화면을 이동할 수 있어요.</li>
          <li>문서와 필기는 현재 브라우저의 로컬 저장소에만 저장돼요.</li>
          <li>브라우저 데이터를 지우면 저장한 문서와 판도 함께 삭제될 수 있어요.</li>
        </ul>
      </section>

      <section aria-labelledby="contact">
        <h3 id="contact">문의 · 의견</h3>
        <p>
          사용해 보신 소감이나 불편한 점은 아래 저장소의 Issues에 남겨 주세요.
          <br />
          <a href="https://github.com/jihyunrho7-cell/term-project/issues" target="_blank" rel="noreferrer">
            github.com/jihyunrho7-cell/term-project/issues
          </a>
        </p>
      </section>
    </div>
  );
}
