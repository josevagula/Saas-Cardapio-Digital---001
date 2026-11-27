import React from 'react';

// Logo do Zushy no site público (novo design). Usa o WebP otimizado de
// public/img em vez do PNG grande antigo.
export const publicImg = (file: string) => `${import.meta.env.BASE_URL}img/${file}`;

export default function ZushyLogo({ size = 34, className = '' }: { size?: number; className?: string }) {
  return (
    <img
      src={publicImg(size > 48 ? 'logo-192.webp' : 'logo-96.webp')}
      alt=""
      width={size}
      height={size}
      className={`block shrink-0 object-cover ${className}`}
      style={{ width: size, height: size }}
    />
  );
}
