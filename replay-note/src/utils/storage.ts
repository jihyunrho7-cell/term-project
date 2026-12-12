import type { Board } from '../types';

const BOARDS_KEY = 'replaynote.boards';

export function loadBoards(): Board[] {
  try {
    const raw = localStorage.getItem(BOARDS_KEY);
    return raw ? (JSON.parse(raw) as Board[]) : [];
  } catch {
    // 손상된 데이터면 빈 목록으로 시작 (NFR-07)
    return [];
  }
}

/** 저장 성공 시 true, 용량 초과 등 실패 시 false */
export function saveBoards(boards: Board[]): boolean {
  try {
    localStorage.setItem(BOARDS_KEY, JSON.stringify(boards));
    return true;
  } catch {
    return false;
  }
}

export function upsertBoard(board: Board): boolean {
  const boards = loadBoards();
  const i = boards.findIndex((b) => b.id === board.id);
  if (i >= 0) boards[i] = board;
  else boards.push(board);
  return saveBoards(boards);
}

export function deleteBoard(id: string): boolean {
  return saveBoards(loadBoards().filter((b) => b.id !== id));
}
