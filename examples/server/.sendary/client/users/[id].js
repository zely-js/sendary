// pages/users/[id].tsx
import { jsxs } from "react/jsx-runtime";
function UserPage({
  props
}) {
  return jsxs("main", { children: [
    jsxs("h1", { children: [
      "User: ",
      props.id
    ] }),
    jsxs("p", { children: [
      "Active tab: ",
      props.tab
    ] }),
    jsxs("p", { children: [
      "Rendered on demand at: ",
      props.renderedAt
    ] })
  ] });
}

// .sendary/intermediate/client/users/[id].tsx
var __sendary_page = true;
export {
  __sendary_page,
  UserPage as _page
};
