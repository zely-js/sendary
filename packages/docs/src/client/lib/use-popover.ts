import { useCallback, useState } from 'react';

export function usePopover() {
  const [open, setOpen] = useState(false);

  const show = useCallback(() => setOpen(true), []);
  const hide = useCallback(() => setOpen(false), []);

  return {
    open,
    show,
    hide,
    dataShow: open ? 'true' : undefined,
  };
}
