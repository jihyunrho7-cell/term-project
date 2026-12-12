import { useState } from 'react';
import Editor from './components/Editor';
import Library from './components/Library';
import type { Board } from './types';

type View = { name: 'library' } | { name: 'editor'; board: Board | null };

export default function App() {
  const [view, setView] = useState<View>({ name: 'library' });

  return (
    <main className="app">
      <header className="header">
        <h1>RePlay Note</h1>
        <p>쓴 과정 그대로 다시 보는 수업 판서 노트</p>
      </header>

      {view.name === 'library' ? (
        <Library
          onNew={() => setView({ name: 'editor', board: null })}
          onOpen={(board) => setView({ name: 'editor', board })}
        />
      ) : (
        <Editor
          key={view.board?.id ?? 'new'}
          board={view.board}
          onBack={() => setView({ name: 'library' })}
        />
      )}
    </main>
  );
}
