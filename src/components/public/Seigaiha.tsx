import React, { useId } from 'react';

// Padrão seigaiha (ondas japonesas) usado como fundo discreto no site público.
// `fill` é a cor do fundo da seção; `stroke` e `opacity` definem as linhas.
export default function Seigaiha({
  fill,
  stroke = '#FFFFFF',
  opacity = 0.16,
  className = 'absolute inset-0 w-full h-full',
}: {
  fill: string;
  stroke?: string;
  opacity?: number;
  className?: string;
}) {
  const id = `seigaiha-${useId().replace(/:/g, '')}`;
  const centers: [number, number][] = [
    [0, 0], [30, 0], [60, 0],
    [15, 15], [45, 15],
    [0, 30], [30, 30], [60, 30],
  ];
  return (
    <svg className={`pointer-events-none ${className}`} aria-hidden="true">
      <defs>
        <pattern id={id} width="60" height="30" patternUnits="userSpaceOnUse">
          {centers.map(([cx, cy]) =>
            [15, 11.5, 8, 4.5].map((r) => (
              <circle
                key={`${cx}-${cy}-${r}`}
                cx={cx}
                cy={cy}
                r={r}
                fill={fill}
                stroke={stroke}
                strokeOpacity={opacity}
                strokeWidth={1.2}
              />
            ))
          )}
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  );
}
