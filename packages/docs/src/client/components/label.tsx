'use client';

import type { ReactNode } from 'react';
import { usePopover } from '../lib/use-popover';

export function TextLabel({
  children,
  text,
  style,
}: {
  children: ReactNode;
  text: string;
  style?: 'text' | 'code';
}) {
  const { show, hide, dataShow } = usePopover();

  return (
    <div className="text-label-wrapper" onMouseEnter={show} onMouseLeave={hide}>
      <div className="popover text text-label">{children}</div>
      <div
        className={`text-label-menu ${style === 'code' ? 'text-code' : ''}`}
        data-show={dataShow}
      >
        {text}
      </div>
    </div>
  );
}
