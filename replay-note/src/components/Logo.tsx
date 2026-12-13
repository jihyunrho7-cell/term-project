import { useId } from 'react';

/** T.note 로고: 파란 노트 위에 펜으로 그은 선과 재생 표시. */
export default function Logo({ size = 28 }: { size?: number }) {
  const id = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffd54a" />
          <stop offset="1" stopColor="#f0a500" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="10" fill={`url(#${id})`} />
      <path d="M11 24c3-8 6 5 9-3s5-4 9-8" fill="none" stroke="#3b2a00" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M15 29.5 27 29.5" stroke="#3b2a0099" strokeWidth="2.4" strokeLinecap="round" />
      <path d="m26 25 6 4-6 4z" fill="#3b2a00" />
    </svg>
  );
}
