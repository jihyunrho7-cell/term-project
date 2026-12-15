import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import type { Board, DocumentFormat, Orientation, PaperKind } from '../types';
import type { PdfDocument } from '../utils/pdf';
import { defaultThumbAspect, Thumbnail } from './ThumbnailSidebar';

type Props = {
  pdf: PdfDocument | null;
  format: DocumentFormat;
  pageCount: number;
  board: Board;
  documentName: string;
  paper?: PaperKind;
  orientation?: Orientation;
  onClose: () => void;
};

/** 필기가 입혀진 모든 쪽을 한 화면에 모아 보여 주고, 브라우저의 인쇄 기능(PDF로 저장)으로 내보낸다. */
export default function PrintSheet({ pdf, format, pageCount, board, documentName, paper, orientation, onClose }: Props) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const aspect = defaultThumbAspect(format, orientation);
  const landscape = aspect < 1;
  const office = format !== 'pdf' && format !== 'note';

  return createPortal(
    <div className="print-host" role="dialog" aria-label="PDF로 내보내기">
      <style>{`@media print { @page { size: A4 ${landscape ? 'landscape' : 'portrait'}; margin: 0; } }`}</style>
      <div className="print-bar">
        <div>
          <strong>필기 입힌 PDF로 내보내기</strong>
          <span>
            {pageCount}쪽 · 인쇄 창에서 대상을 <b>PDF로 저장</b>으로 선택하세요.
            {office && ' (Word·PPT·한글 문서는 원본 화면 대신 필기만 흰 쪽에 담겨요.)'}
          </span>
        </div>
        <button className="print-go" onClick={() => window.print()}>
          인쇄 / PDF로 저장
        </button>
        <button className="print-close" onClick={onClose}>
          닫기
        </button>
      </div>
      <div className="print-pages" aria-label={`${documentName} 내보내기 미리보기`}>
        {Array.from({ length: pageCount }, (_, index) => {
          const pageNumber = index + 1;
          const strokes = board.pages.find((page) => page.pageNumber === pageNumber)?.strokes ?? [];
          return (
            <div className="print-page" key={pageNumber}>
              <Thumbnail
                pdf={pdf}
                aspect={aspect}
                pageNumber={pageNumber}
                strokes={strokes}
                paper={format === 'note' ? paper : undefined}
                usePaper={format === 'note'}
                width={800}
                eager
              />
            </div>
          );
        })}
      </div>
    </div>,
    document.body,
  );
}
