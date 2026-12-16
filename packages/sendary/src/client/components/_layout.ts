import React from 'react';

export const DefaultLayout = ({ children }: { children?: React.ReactNode }) => {
  return React.createElement(React.Fragment, null, children);
};
