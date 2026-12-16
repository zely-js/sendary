export default {  "/index.tsx": () => import("./client/index.js"),

  "/users/[id].tsx": () => import("./client/users/[id].js"),

  "[layout]": () => import("./client/_layout.js"),
}