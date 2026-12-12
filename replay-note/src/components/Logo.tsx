import { useId } from 'react';

/** T.note 로고: 파란 노트 위에 펜으로 그은 선과 재생 표시. */
export default function Logo({ size = 28 }: { size?: number }) {
  const id = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3b9cff" />
          <stop offset="1" stopColor="#0a5fcf" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="10" fill={`url(#${id})`} />
      <path d="M11 24c3-8 6 5 9-3s5-4 9-8" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M15 29.5 27 29.5" stroke="#ffffff99" strokeWidth="2.4" strokeLinecap="round" />
      <path d="m26 25 6 4-6 4z" fill="#fff" />
    </svg>
  );
}
