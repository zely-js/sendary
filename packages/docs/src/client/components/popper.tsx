'use client';

import type { ReactNode } from 'react';
import { usePopover } from '../lib/use-popover';

export function Popover({ children, text }: { children: ReactNode; text: string }) {
  const { show, hide, dataShow } = usePopover();

  return (
    <div className="popper-container" onMouseEnter={show} onMouseLeave={hide}>
      <button type="button" className="popover btn text">
        {text} <i className="ri-arrow-down-s-line"></i>
      </button>
      <div className="popover-menu" data-show={dataShow}>
        {children}
      </div>
    </div>
  );
}
