'use client';

import { useEffect, useRef } from 'react';
import { router } from '$sendary-router';

export function TopProgressBar() {
  const barRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | null>(null);
  const hideTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const start = () => {
      if (!barRef.current) return;

      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }

      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }

      barRef.current.style.opacity = '1';
      barRef.current.style.transform = 'scaleX(0.1)';

      let progress = 0.1;
      timerRef.current = window.setInterval(() => {
        progress = Math.min(progress + Math.random() * 0.15, 0.9);
        if (barRef.current) {
          barRef.current.style.transform = `scaleX(${progress})`;
        }
      }, 200);
    };

    const end = () => {
      if (!barRef.current) return;

      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }

      barRef.current.style.transform = 'scaleX(1)';

      hideTimerRef.current = window.setTimeout(() => {
        hideTimerRef.current = null;
        if (!barRef.current) return;
        barRef.current.style.opacity = '0';
        barRef.current.style.transform = 'scaleX(0)';
      }, 300);
    };

    router.hook.addEventListener('load:start', start);
    router.hook.addEventListener('load:end', end);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      router.hook.removeEventListener('load:start', start);
      router.hook.removeEventListener('load:end', end);
    };
  }, []);

  return <div ref={barRef} className="top-progress-bar" aria-hidden="true" />;
}
