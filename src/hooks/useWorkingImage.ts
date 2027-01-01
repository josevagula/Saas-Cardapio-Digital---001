import { useState } from 'react';

// `show` is false when there is no image or when this very URL failed to load,
// so the caller draws its own fallback instead of the browser's broken icon. A
// new URL is tried again on its own.
export function useWorkingImage(url: string | undefined) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const src = (url || '').trim();
  return { show: src !== '' && failedUrl !== src, src, onError: () => setFailedUrl(src) };
}
