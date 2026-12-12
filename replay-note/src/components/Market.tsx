import { useState } from 'react';
import Icon from './Icon';

type Category = 'work' | 'study' | 'life';
type Layout = 'planner' | 'habit' | 'weeks' | 'tracker' | 'study';

type Sample = {
  id: string;
  title: string;
  seller: string;
  price: number;
  likes: number;
  category: Category;
  layout: Layout;
  tag: string;
  from: string;
  to: string;
  accent: string;
  isNew?: boolean;
};

// 화면 구성을 보여 주기 위한 예시 상품입니다. 실제 판매 상품이 아니에요.
// 백지·줄 노트·모눈·코넬 같은 기본 종이는 앱에서 무료로 제공하므로 마켓에 올리지 않아요.
const SAMPLES: Sample[] = [
  { id: 'p1', title: '2027 디지털 라이프 플래너', seller: '예시 디자이너 A', price: 14000, likes: 31, category: 'life', layout: 'planner', tag: '다이어리', from: '#dbe8f7', to: '#b9d0ee', accent: '#2f5d9a', isNew: true },
  { id: 'p2', title: '시험 D-day 학습 플래너', seller: '예시 디자이너 B', price: 9000, likes: 18, category: 'study', layout: 'study', tag: '학습', from: '#e6f3e2', to: '#c7e3be', accent: '#3f7d3a', isNew: true },
  { id: 'p3', title: '오답 정리 노트 번들', seller: '예시 디자이너 C', price: 6000, likes: 24, category: 'study', layout: 'tracker', tag: '오답노트', from: '#fbe9e3', to: '#f6cfc2', accent: '#c4553a', isNew: true },
  { id: 'p4', title: '습관 트래커 노트', seller: '예시 디자이너 D', price: 5000, likes: 11, category: 'life', layout: 'habit', tag: '습관', from: '#efe6f8', to: '#d9c6ee', accent: '#7d49b8', isNew: true },
  { id: 'p5', title: '12주 목표 챌린지', seller: '예시 디자이너 E', price: 4000, likes: 9, category: 'work', layout: 'weeks', tag: '목표', from: '#fff1d6', to: '#fbdc9b', accent: '#b9770e', isNew: true },
  { id: 'p6', title: '100일 프로젝트 트래커', seller: '예시 디자이너 F', price: 7000, likes: 14, category: 'work', layout: 'tracker', tag: '프로젝트', from: '#dff3f4', to: '#b6e0e3', accent: '#1f7f86' },
  { id: 'p7', title: '주간 수업 계획표 (교사용)', seller: '예시 디자이너 G', price: 8000, likes: 22, category: 'work', layout: 'planner', tag: '교사용', from: '#e4e8fb', to: '#c5cdf5', accent: '#3a49b8' },
  { id: 'p8', title: '독서 기록 노트', seller: '예시 디자이너 H', price: 3000, likes: 7, category: 'life', layout: 'habit', tag: '독서', from: '#f9e6ee', to: '#f1c3d6', accent: '#b83a6a' },
  { id: 'p9', title: '과목별 공부 시간표', seller: '예시 디자이너 I', price: 5000, likes: 16, category: 'study', layout: 'planner', tag: '시간표', from: '#e8f1e0', to: '#cfe3bc', accent: '#55822f' },
];

type TabKey = 'home' | Category | 'fav';

const LIKES_KEY = 't-note-market-likes';

function loadLikes(): Set<string> {
  try {
    const raw = localStorage.getItem(LIKES_KEY);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

function HeartIcon() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
      <path d="M12 21s-7.5-4.6-9.6-9.2C1 8.6 2.8 5 6.2 5c2 0 3.5 1.1 4.3 2.6h3C14.3 6.1 15.8 5 17.8 5c3.4 0 5.2 3.6 3.8 6.8C19.5 16.4 12 21 12 21z" />
    </svg>
  );
}

const TABS: { key: 'home' | Category; label: string }[] = [
  { key: 'home', label: '홈' },
  { key: 'work', label: '업무' },
  { key: 'study', label: '학습' },
  { key: 'life', label: '생활' },
];

function won(value: number) {
  return `₩${value.toLocaleString('ko-KR')}`;
}

function Thumb({ item }: { item: Sample }) {
  return (
    <span className="mk-thumb" style={{ background: `linear-gradient(135deg, ${item.from}, ${item.to})` }}>
      {item.isNew && <span className="mk-new">신규</span>}
      <span className="mk-example">예시</span>
      <span className="mk-title" style={{ color: item.accent }}>
        {item.title}
      </span>
      <span className={`mk-device ${item.layout}`} style={{ ['--accent' as string]: item.accent }}>
        {Array.from({ length: 12 }, (_, index) => (
          <i key={index} />
        ))}
      </span>
    </span>
  );
}

export default function Market() {
  const [mode, setMode] = useState<'browse' | 'sell'>('browse');
  const [tab, setTab] = useState<TabKey>('home');
  const [query, setQuery] = useState('');
  const [liked, setLiked] = useState<Set<string>>(loadLikes);

  const keyword = query.trim().toLowerCase();
  const filtered = SAMPLES.filter(
    (item) =>
      (tab === 'home' || (tab === 'fav' ? liked.has(item.id) : item.category === tab)) &&
      (!keyword || `${item.title} ${item.tag} ${item.seller}`.toLowerCase().includes(keyword)),
  );
  const flat = tab !== 'home' || keyword !== '';

  function toggleLike(id: string) {
    setLiked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      localStorage.setItem(LIKES_KEY, JSON.stringify([...next]));
      return next;
    });
  }

  const card = (item: Sample) => (
    <li key={item.id} className="mk-card">
      <div className="mk-thumb-wrap">
        <Thumb item={item} />
        <button
          className={`mk-heart${liked.has(item.id) ? ' on' : ''}`}
          onClick={() => toggleLike(item.id)}
          aria-label={`${item.title} 즐겨찾기`}
          aria-pressed={liked.has(item.id)}
        >
          <HeartIcon />
        </button>
      </div>
      <p className="mk-seller">{item.seller}</p>
      <strong className="mk-name" title={item.title}>
        {item.title}
      </strong>
      <p className="mk-meta">
        #{item.tag} <span>♥ {item.likes + (liked.has(item.id) ? 1 : 0)}</span>
      </p>
      <span className="mk-price">{item.price === 0 ? '무료' : won(item.price)}</span>
    </li>
  );

  return (
    <section className="lib-main market">
      <div className="mk-head">
        <h2>
          마켓 <span className="market-soon">출시 예정</span>
        </h2>
        <label className="mk-search">
          <Icon name="market" size={18} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="플래너, 트래커, 템플릿 검색"
            aria-label="마켓 검색"
          />
        </label>
        <div className="market-tabs" role="tablist" aria-label="마켓 메뉴">
          <button role="tab" aria-selected={mode === 'browse'} className={mode === 'browse' ? 'on' : ''} onClick={() => setMode('browse')}>
            둘러보기
          </button>
          <button role="tab" aria-selected={mode === 'sell'} className={mode === 'sell' ? 'on' : ''} onClick={() => setMode('sell')}>
            판매하기
          </button>
        </div>
      </div>

      <p className="market-note" role="status">
        <Icon name="market" size={18} />
        <span>
          백지·줄 노트·모눈·코넬 같은 <b>기본 종이는 앱에서 무료로 제공</b>돼요. 마켓에는 플래너·트래커처럼 사람들이 직접 만든 템플릿이 올라와요.
          이용자가 충분히 모인 뒤에 열 계획이라, 아래는 어떤 모습일지 보여 주는 <b>예시 화면</b>이에요(실제 판매 상품이 아니에요).
        </span>
      </p>

      {mode === 'browse' ? (
        <>
          <div className="mk-tabs" role="tablist" aria-label="분류">
            {TABS.map((item) => (
              <button
                key={item.key}
                role="tab"
                aria-selected={tab === item.key}
                className={tab === item.key ? 'on' : ''}
                onClick={() => setTab(item.key)}
              >
                {item.label}
              </button>
            ))}
            <button
              role="tab"
              aria-selected={tab === 'fav'}
              className={`mk-fav${tab === 'fav' ? ' on' : ''}`}
              onClick={() => setTab(tab === 'fav' ? 'home' : 'fav')}
            >
              <HeartIcon /> 즐겨찾기 {liked.size > 0 && <b>{liked.size}</b>}
            </button>
          </div>

          {filtered.length === 0 ? (
            <p className="empty">{tab === 'fav' && !keyword ? '하트를 누른 템플릿이 여기에 모여요.' : '조건에 맞는 템플릿이 없어요.'}</p>
          ) : flat ? (
            <ul className="mk-row wrap">{filtered.map(card)}</ul>
          ) : (
            <>
              <h3 className="mk-section">새로 들어왔어요!</h3>
              <ul className="mk-row">{filtered.filter((item) => item.isNew).map(card)}</ul>
              <h3 className="mk-section">생산적 필수요소</h3>
              <ul className="mk-row">{filtered.filter((item) => !item.isNew).map(card)}</ul>
            </>
          )}
        </>
      ) : (
        <div className="market-sell">
          <h3>내 템플릿 올리기</h3>
          <ol>
            <li>내가 만든 플래너·노트 양식·수업 자료를 템플릿으로 올려요.</li>
            <li>제목, 설명, 가격(무료도 가능)을 정해요.</li>
            <li>다른 사람이 구매하면 판매 금액이 정산돼요. (수수료는 정식 오픈 때 안내)</li>
          </ol>
          <button className="lib-new-btn" disabled>
            템플릿 올리기 (준비 중)
          </button>
        </div>
      )}
    </section>
  );
}
