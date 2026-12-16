// pages/index.tsx
import { jsx, jsxs } from "react/jsx-runtime";
function HomePage({ props }) {
  return jsxs("main", { children: [
    jsx("h1", { children: "Sendary Hybrid SSG + SSR" }),
    jsxs("p", { children: [
      "This home page was statically generated at: ",
      props.builtAt
    ] }),
    jsx("p", { children: "Try visiting a dynamic SSR route like /users/alice?tab=posts." })
  ] });
}

// .sendary/intermediate/client/index.tsx
var __sendary_page = true;
export {
  __sendary_page,
  HomePage as _page
};
