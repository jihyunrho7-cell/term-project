import { useState } from 'react';
import Icon, { type IconName } from './Icon';

type TabKey = 'note' | 'doc' | 'pdf';

const TABS: {
  key: TabKey;
  label: string;
  icon: IconName;
  title: string;
  text: string;
  points: string[];
}[] = [
  {
    key: 'pdf',
    label: 'PDF 주석',
    icon: 'highlighter',
    title: 'PDF에 한 번 쓰고, 반마다 재생',
    text: '수업 교안 PDF에 형광펜을 긋고 손글씨로 설명을 적어요. 다른 반에서는 쓴 순서 그대로 재생만 하면 되고, 설명이 더 필요하면 그 위에 이어서 필기하면 돼요.',
    points: ['한 번 쓴 판서를 여러 반에서 그대로 재생', '반마다 필요한 설명만 추가로 필기', '펜·형광펜·지우개, 도형은 Shift로 정확하게'],
  },
  {
    key: 'note',
    label: '노트북',
    icon: 'notebook',
    title: '빈 노트북에 바로 쓰기',
    text: '표지와 종이를 고르고 새 노트북을 만들어요. 아이디어, 풀이, 강의 메모를 쓰는 대로 순서까지 기록돼요.',
    points: ['백지·점선·줄 노트·모눈·코넬·법률 노트', '세로·가로 방향, 쪽 추가', '폴더로 정리'],
  },
  {
    key: 'doc',
    label: '문서',
    icon: 'import',
    title: '수업 문서 위에 필기',
    text: 'Word, PowerPoint, 한글 문서를 불러와 그 위에 바로 쓰세요. 원본 문서는 그대로 두고 필기만 따로 저장돼요.',
    points: ['doc·docx·ppt·pptx·hwp·hwpx', '확대·축소와 쪽 미리보기', '필기 순서를 그대로 재생'],
  },
];

function Mock({ tab }: { tab: TabKey }) {
  return (
    <div className={`sc-window sc-${tab}`} aria-hidden="true">
      <div className="sc-bar">
        <span className="sc-dots">
          <i />
          <i />
          <i />
        </span>
        <b>
          {tab === 'note' && '수학 오답 노트'}
          {tab === 'doc' && '3단원 수업자료.pptx'}
          {tab === 'pdf' && '8주차 교안.pdf'}
        </b>
        <span className="sc-badge">{tab === 'note' ? '노트' : tab === 'doc' ? 'PPT' : 'PDF'}</span>
      </div>
      <div className="sc-body">
        <div className="sc-page">
          {tab === 'note' && (
            <>
              <svg viewBox="0 0 300 200">
                <path className="sc-ink blue" pathLength={1} d="M20 30 q10 -18 20 0 t20 0 t20 0 M95 30 h70" />
                <path className="sc-ink dark" pathLength={1} d="M20 70 h210 M20 95 h160 M20 120 h190" />
                <path className="sc-ink red" pathLength={1} d="M205 55 a28 18 0 1 1 -2 0 z" />
                <path className="sc-ink blue" pathLength={1} d="M30 160 l22 -26 l22 26 M104 160 h90" />
              </svg>
            </>
          )}
          {tab === 'doc' && (
            <>
              <span className="sc-h" />
              <span className="sc-line w90" />
              <span className="sc-line w75" />
              <span className="sc-line w85 mark" />
              <span className="sc-line w60" />
              <span className="sc-line w80" />
              <svg viewBox="0 0 300 200">
                <path className="sc-ink red" pathLength={1} d="M24 118 q40 10 120 0" />
                <path className="sc-ink blue" pathLength={1} d="M170 150 q14 -26 26 0 t26 0 M236 150 l18 -10" />
              </svg>
            </>
          )}
          {tab === 'pdf' && (
            <>
              <span className="sc-q">12. 이차방정식 x² − 5x + 6 = 0 의 해는?</span>
              <span className="sc-line w90" />
              <span className="sc-line w70" />
              <span className="sc-line w85" />
              <svg viewBox="0 0 300 200">
                <path className="sc-hl" pathLength={1} d="M14 33 L 232 33" />
                <path className="sc-ink red" pathLength={1} d="M150 40 a44 22 0 1 0 1 0" />
                <path className="sc-ink blue" pathLength={1} d="M30 150 h40 M30 168 q50 -18 100 0 M170 160 l16 16 l36 -34" />
              </svg>
            </>
          )}
        </div>
        <div className="sc-side">
          <b>필기 과정</b>
          <span className="sc-play">▶ 다시 보기</span>
          <span className="sc-prog">
            <i />
          </span>
        </div>
      </div>
    </div>
  );
}

export default function Showcase() {
  const [tab, setTab] = useState<TabKey>('pdf');
  const current = TABS.find((item) => item.key === tab) ?? TABS[0];

  return (
    <section className="lp-section lp-showcase" id="showcase" aria-labelledby="showcase-title">
      <p className="lp-kicker">사용해 보기</p>
      <h2 id="showcase-title">PDF 주석이 중심, 문서와 노트북도</h2>
      <p className="lp-sub">쓰고 싶은 곳을 골라 보세요. 어디에 써도 쓴 과정은 그대로 남아요.</p>
      <div className="sc-tabs" role="tablist" aria-label="사용 방식">
        {TABS.map((item) => (
          <button
            key={item.key}
            role="tab"
            aria-selected={tab === item.key}
            className={`sc-tab${tab === item.key ? ' on' : ''}`}
            onClick={() => setTab(item.key)}
          >
            <Icon name={item.icon} size={18} />
            {item.label}
          </button>
        ))}
      </div>
      <div className="sc-stage" role="tabpanel" key={tab}>
        <div className="sc-copy">
          <h3>{current.title}</h3>
          <p>{current.text}</p>
          <ul>
            {current.points.map((point) => (
              <li key={point}>
                <Icon name="check" size={16} />
                {point}
              </li>
            ))}
          </ul>
        </div>
        <Mock tab={tab} />
      </div>
    </section>
  );
}
