import { useState } from 'react';
import type { Board } from '../types';
import { deleteBoard, loadBoards } from '../utils/storage';

type Props = {
  onOpen: (board: Board) => void;
  onNew: () => void;
};

function loadSorted(): Board[] {
  return loadBoards().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export default function Library({ onOpen, onNew }: Props) {
  const [boards, setBoards] = useState<Board[]>(loadSorted);
  const [error, setError] = useState('');

  function handleDelete(board: Board) {
    if (!window.confirm(`"${board.title}" 판서를 삭제할까요?`)) return;
    if (deleteBoard(board.id)) {
      setBoards(loadSorted());
      setError('');
    } else {
      setError('삭제에 실패했습니다. 다시 시도해 주세요.');
    }
  }

  return (
    <section>
      <div className="row between">
        <h2>보관함</h2>
        <button className="primary" onClick={onNew}>
          + 새 판서
        </button>
      </div>

      {error && <p className="msg error">{error}</p>}

      {boards.length === 0 ? (
        <p className="empty">아직 저장된 판서가 없습니다. "새 판서"로 시작해 보세요.</p>
      ) : (
        <ul className="board-list">
          {boards.map((b) => (
            <li key={b.id}>
              <button className="board-open" onClick={() => onOpen(b)}>
                <strong>{b.title}</strong>
                <span>
                  획 {b.strokes.length}개 · {new Date(b.updatedAt).toLocaleString('ko-KR')}
                </span>
              </button>
              <button className="danger" onClick={() => handleDelete(b)}>
                삭제
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
