// pages/_layout.tsx
import { jsx, jsxs } from "react/jsx-runtime";
function Layout({ children }) {
  return jsxs("div", { style: { fontFamily: "system-ui, sans-serif", maxWidth: 640, margin: "40px auto" }, children: [
    jsxs("nav", { style: { display: "flex", gap: 12, marginBottom: 24 }, children: [
      jsx("a", { href: "/", children: "Home (Static)" }),
      jsx("a", { href: "/users/alice?tab=posts", children: "Alice (SSR)" }),
      jsx("a", { href: "/users/legacy", children: "Redirect" }),
      jsx("a", { href: "/users/missing", children: "404" })
    ] }),
    children
  ] });
}

// .sendary/intermediate/client/_layout.tsx
var __sendary_page = true;
export {
  __sendary_page,
  Layout as _page
};
