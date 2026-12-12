import { useState } from 'react';
import type { PaperKind } from '../types';
import { paperStyle } from '../utils/paper';
import Icon from './Icon';

type Sample = { title: string; seller: string; price: string; paper: PaperKind; tag: string };

// 화면 구성을 보여 주기 위한 예시입니다. 실제 판매 상품이 아닙니다.
const SAMPLES: Sample[] = [
  { title: '수학 오답 정리 노트', seller: '예시 판매자 A', price: '1,500원', paper: 'grid', tag: '수학' },
  { title: '코넬식 강의 필기 양식', seller: '예시 판매자 B', price: '무료', paper: 'cornell', tag: '필기법' },
  { title: '영어 단어장 줄노트', seller: '예시 판매자 C', price: '1,000원', paper: 'lined-narrow', tag: '영어' },
  { title: '주간 수업 계획표', seller: '예시 판매자 D', price: '2,000원', paper: 'dotted', tag: '교사용' },
  { title: '과학 실험 기록지', seller: '예시 판매자 E', price: '1,500원', paper: 'legal', tag: '과학' },
  { title: '풀이 과정 연습 모눈지', seller: '예시 판매자 F', price: '무료', paper: 'grid', tag: '수험생' },
];

export default function Market() {
  const [mode, setMode] = useState<'browse' | 'sell'>('browse');

  return (
    <section className="lib-main market">
      <div className="lib-head">
        <h2>
          마켓 <span className="market-soon">출시 예정</span>
        </h2>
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
        노트 양식과 수업 자료 템플릿을 사람들이 올리고 사고파는 공간이에요. 이용자가 충분히 모인 뒤에 열 계획이라, 지금은 어떤 모습일지 보여 주는
        예시 화면입니다. 아래 상품은 실제 판매 상품이 아니에요.
      </p>

      {mode === 'browse' ? (
        <ul className="lib-grid market-grid">
          {SAMPLES.map((item) => (
            <li key={item.title} className="lib-item">
              <span className="market-thumb" style={{ ...paperStyle(item.paper, 150) }}>
                <span className="market-tag">{item.tag}</span>
                <span className="market-example">예시</span>
              </span>
              <div className="lib-meta">
                <div>
                  <strong title={item.title}>{item.title}</strong>
                  <span>{item.seller}</span>
                </div>
                <span className="market-price">{item.price}</span>
              </div>
              <button className="lib-ghost market-buy" disabled>
                준비 중
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="market-sell">
          <h3>내 템플릿 올리기</h3>
          <ol>
            <li>내가 만든 노트 양식이나 수업 자료를 템플릿으로 올려요.</li>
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
