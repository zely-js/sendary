// pages/users/[id].tsx
import { notFound, redirect } from "sendary";
import { jsxs } from "react/jsx-runtime";
async function getServerSideProps({
  params,
  query
}) {
  if (params.id === "missing") return notFound();
  if (params.id === "legacy") return redirect("/users/alice", 302);
  return {
    id: params.id,
    tab: query.get("tab") ?? "overview",
    renderedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
}
export {
  getServerSideProps
};
