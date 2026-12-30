import { useEffect } from 'react';
import { useLocation } from '$sendary-router';

export function ScrollTop() {
  const location = useLocation();

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.location.hash) return;
    window.scrollTo({ top: 0, behavior: 'instant' });
    const content = document.querySelector<HTMLElement>('.content');
    if (content) content.scrollTo({ top: 0, behavior: 'instant' });
  }, [location]);

  return null;
}

export default ScrollTop;
