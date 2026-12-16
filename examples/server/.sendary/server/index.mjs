// pages/index.tsx
import { jsx, jsxs } from "react/jsx-runtime";
function getStaticProps() {
  return {
    builtAt: (/* @__PURE__ */ new Date()).toISOString()
  };
}
export {
  getStaticProps
};
