import type { Board, DocumentRecord, Folder } from '../types';
import { documentFormat } from './document';

const DATABASE_NAME = 't-note';
const DATABASE_VERSION = 2;
const DOCUMENTS_STORE = 'documents';
const BOARDS_STORE = 'boards';
const FOLDERS_STORE = 'folders';

let databasePromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (databasePromise) return databasePromise;
  if (!('indexedDB' in window)) {
    return Promise.reject(new Error('이 브라우저는 로컬 저장소를 지원하지 않습니다.'));
  }

  databasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(DOCUMENTS_STORE)) {
        database.createObjectStore(DOCUMENTS_STORE, { keyPath: 'id' });
      }
      if (!database.objectStoreNames.contains(BOARDS_STORE)) {
        const boards = database.createObjectStore(BOARDS_STORE, { keyPath: 'id' });
        boards.createIndex('documentId', 'documentId', { unique: false });
      }
      if (!database.objectStoreNames.contains(FOLDERS_STORE)) {
        database.createObjectStore(FOLDERS_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      databasePromise = null;
      reject(request.error ?? new Error('로컬 저장소를 열지 못했습니다.'));
    };
    request.onblocked = () => {
      databasePromise = null;
      reject(new Error('다른 탭에서 저장소를 사용 중입니다. 다른 탭을 닫고 다시 시도해 주세요.'));
    };
  });
  return databasePromise;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('저장소 요청에 실패했습니다.'));
  });
}

async function getAll<T>(storeName: string): Promise<T[]> {
  const database = await openDatabase();
  const transaction = database.transaction(storeName, 'readonly');
  return requestResult(transaction.objectStore(storeName).getAll());
}

async function put<T>(storeName: string, value: T): Promise<void> {
  const database = await openDatabase();
  const transaction = database.transaction(storeName, 'readwrite');
  transaction.objectStore(storeName).put(value);
  await new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('저장하지 못했습니다.'));
    transaction.onabort = () => reject(transaction.error ?? new Error('저장이 취소되었습니다.'));
  });
}

export async function loadDocuments(): Promise<DocumentRecord[]> {
  return (await getAll<DocumentRecord>(DOCUMENTS_STORE))
    .map((document) => ({
      ...document,
      format: document.format ?? documentFormat(document.name) ?? 'pdf',
    }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function loadBoards(documentId?: string): Promise<Board[]> {
  const boards = await getAll<Board>(BOARDS_STORE);
  return boards
    .filter((board) => documentId === undefined || board.documentId === documentId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function saveDocument(document: DocumentRecord): Promise<void> {
  await put(DOCUMENTS_STORE, document);
}

export async function saveBoard(board: Board): Promise<void> {
  await put(BOARDS_STORE, board);
}

export async function deleteBoard(id: string): Promise<void> {
  const database = await openDatabase();
  const transaction = database.transaction(BOARDS_STORE, 'readwrite');
  transaction.objectStore(BOARDS_STORE).delete(id);
  await new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('판을 삭제하지 못했습니다.'));
    transaction.onabort = () => reject(transaction.error ?? new Error('삭제가 취소되었습니다.'));
  });
}

export async function deleteDocument(id: string): Promise<void> {
  const database = await openDatabase();
  const transaction = database.transaction([DOCUMENTS_STORE, BOARDS_STORE], 'readwrite');
  transaction.objectStore(DOCUMENTS_STORE).delete(id);
  const boardStore = transaction.objectStore(BOARDS_STORE);
  const boardRequest = boardStore.index('documentId').openKeyCursor(IDBKeyRange.only(id));
  boardRequest.onsuccess = () => {
    const cursor = boardRequest.result;
    if (cursor) {
      boardStore.delete(cursor.primaryKey);
      cursor.continue();
    }
  };
  await new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('문서를 삭제하지 못했습니다.'));
    transaction.onabort = () => reject(transaction.error ?? new Error('삭제가 취소되었습니다.'));
  });
}

export async function loadFolders(): Promise<Folder[]> {
  return (await getAll<Folder>(FOLDERS_STORE)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function saveFolder(folder: Folder): Promise<void> {
  await put(FOLDERS_STORE, folder);
}

/** 폴더를 지운다. 안에 있던 노트는 삭제하지 않고 최상위(폴더 없음)로 옮긴다. */
export async function deleteFolder(id: string): Promise<void> {
  const database = await openDatabase();
  const transaction = database.transaction([FOLDERS_STORE, BOARDS_STORE], 'readwrite');
  transaction.objectStore(FOLDERS_STORE).delete(id);
  const boardStore = transaction.objectStore(BOARDS_STORE);
  const cursorRequest = boardStore.openCursor();
  cursorRequest.onsuccess = () => {
    const cursor = cursorRequest.result;
    if (!cursor) return;
    const board = cursor.value as Board;
    if (board.folderId === id) cursor.update({ ...board, folderId: null });
    cursor.continue();
  };
  await new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('폴더를 삭제하지 못했습니다.'));
    transaction.onabort = () => reject(transaction.error ?? new Error('삭제가 취소되었습니다.'));
  });
}