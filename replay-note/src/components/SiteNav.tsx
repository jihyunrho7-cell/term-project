import { useEffect, useRef, useState } from 'react';
import type { User } from '../utils/auth';
import Icon, { type IconName } from './Icon';

type Item = { icon?: IconName; label: string; desc?: string; target: string };
type Group = { title: string; items: Item[] };
type Menu = { key: string; label: string; groups: Group[] };

/** target: '#id' 는 소개 화면 안의 위치로 이동, 'market' 은 보관함의 마켓으로 이동 */
const MENUS: Menu[] = [
  {
    key: 'product',
    label: '제품 소개',
    groups: [
      {
        title: '도구',
        items: [
          { icon: 'notebook', label: '노트북', desc: '빈 노트에 바로 쓰고 폴더로 정리해요', target: '#showcase' },
          { icon: 'import', label: '문서 필기', desc: 'Word·PPT·한글 문서 위에 쓰세요', target: '#showcase' },
          { icon: 'market', label: '마켓', desc: '템플릿을 올리고 사고팔아요 (출시 예정)', target: 'market' },
        ],
      },
      {
        title: '주요 기능',
        items: [
          { icon: 'highlighter', label: 'PDF 주석', desc: '형광펜과 손글씨로 주석을 달아요', target: '#showcase' },
          { icon: 'play', label: '과정 재생', desc: '쓴 순서와 속도 그대로 다시 봐요', target: '#features' },
          { icon: 'sidebar', label: '쪽 미리보기·확대', desc: '모든 쪽을 한눈에, 50~300% 배율', target: '#features' },
          { icon: 'rect', label: '도형·Shift 보정', desc: '정사각형, 정원, 45° 직선', target: '#features' },
          { icon: 'eraser', label: '지우개·선택', desc: '픽셀/대상 지우개, 이동·크기 조절', target: '#features' },
          { icon: 'save', label: '자동 저장', desc: '5분마다 내 기기에 저장돼요', target: '#features' },
        ],
      },
    ],
  },
  {
    key: 'audience',
    label: '대상별',
    groups: [
      {
        title: '교육',
        items: [
          { label: '교사·강사', target: '#who' },
          { label: '학생·수험생', target: '#who' },
        ],
      },
      {
        title: '사용 사례',
        items: [
          { label: '수업 판서 반복 활용', target: '#showcase' },
          { label: '풀이 과정 복습', target: '#showcase' },
          { label: '오답 노트 정리', target: '#showcase' },
        ],
      },
    ],
  },
  { key: 'pricing', label: '요금제', groups: [] },
  {
    key: 'resources',
    label: '자료',
    groups: [
      {
        title: '안내',
        items: [
          { label: '사용 방법', target: '#how-title' },
          { label: '이용 안내', target: '#env' },
          { label: '마켓 (출시 예정)', target: 'market' },
        ],
      },
    ],
  },
];

type Props = {
  user: User | null;
  onLogin: () => void;
  onLogout: () => void;
  onStart: () => void;
  onMarket: () => void;
};

export default function SiteNav({ user, onLogin, onLogout, onStart, onMarket }: Props) {
  const [open, setOpen] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const close = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(null);
    };
    const esc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(null);
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', esc);
    };
  }, [open]);

  function go(target: string) {
    setOpen(null);
    if (target === 'market') {
      onMarket();
      return;
    }
    document.querySelector(target)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  const current = MENUS.find((menu) => menu.key === open);

  return (
    <div className="snav" ref={ref} onMouseLeave={() => setOpen(null)}>
      <nav className="snav-row" aria-label="주 메뉴">
        {MENUS.map((menu) =>
          menu.groups.length === 0 ? (
            <button key={menu.key} className="snav-link" onClick={() => go('#pricing')} onMouseEnter={() => setOpen(null)}>
              {menu.label}
            </button>
          ) : (
            <button
              key={menu.key}
              className={`snav-link${open === menu.key ? ' on' : ''}`}
              aria-expanded={open === menu.key}
              aria-haspopup="true"
              onClick={() => setOpen(open === menu.key ? null : menu.key)}
              onMouseEnter={() => setOpen(menu.key)}
            >
              {menu.label}
              <span className="snav-caret" aria-hidden="true" />
            </button>
          ),
        )}
        {user ? (
          <button className="snav-link" onClick={onLogout} title="로그아웃" onMouseEnter={() => setOpen(null)}>
            {user.name} · 로그아웃
          </button>
        ) : (
          <button className="snav-link" onClick={onLogin} onMouseEnter={() => setOpen(null)}>
            로그인
          </button>
        )}
        <button className="hdr-cta" onClick={onStart}>
          무료로 시작하기
        </button>
      </nav>
      {current && (
        <div className={`snav-panel cols-${current.groups.length}`} role="menu">
          {current.groups.map((group) => (
            <div key={group.title} className="snav-group">
              <p className="snav-title">{group.title}</p>
              <ul className={group.items.length > 4 ? 'two' : ''}>
                {group.items.map((item) => (
                  <li key={item.label}>
                    <button role="menuitem" onClick={() => go(item.target)}>
                      {item.icon && <Icon name={item.icon} size={20} />}
                      <span>
                        <b>{item.label}</b>
                        {item.desc && <small>{item.desc}</small>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
