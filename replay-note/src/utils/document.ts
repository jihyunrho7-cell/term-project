import type { DocumentFormat } from '../types';

const FORMATS: DocumentFormat[] = ['pdf', 'doc', 'docx', 'ppt', 'pptx', 'hwp', 'hwpx'];

export function documentFormat(name: string): DocumentFormat | null {
  const extension = name.split('.').pop()?.toLowerCase();
  return FORMATS.find((format) => format === extension) ?? null;
}

export function documentFormatLabel(format: DocumentFormat): string {
  return format === 'note' ? '노트' : format.toUpperCase();
}

export function documentPageSelector(format: DocumentFormat): string {
  switch (format) {
    case 'doc':
      return '.msdoc-page';
    case 'docx':
      return '.docx-page-frame > .docx';
    case 'ppt':
      return '.tnote-ppt-pages > div';
    case 'pptx':
      return '.flyfish-pptx-slide-slot > .slide';
    case 'hwp':
    case 'hwpx':
      return '.hangul-page';
    case 'pdf':
    case 'note':
      return '';
  }
}
