import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter } from "react-router";
import App from "./App";
import { syncThemeColor } from "./lib/theme";
import "./styles.css";

const theme =
  new URLSearchParams(location.search).get("theme") ?? localStorage.getItem("theme");
if (theme === "light" || theme === "dark")
  document.documentElement.dataset.theme = theme;
syncThemeColor();

// MacroLoft β (staging, served on :8450 / :3010): say so everywhere, so it's
// never mistaken for the real diary — tab title, home-screen name, a badge.
if (["8450", "3010"].includes(location.port)) {
  document.title = "MacroLoft β";
  const meta = document.createElement("meta");
  meta.name = "apple-mobile-web-app-title";
  meta.content = "MacroLoft β";
  document.head.appendChild(meta);
  document.documentElement.dataset.stage = "beta";
}

const qc = new QueryClient({
  defaultOptions: { queries: { staleTime: 15_000, retry: 1 } },
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={qc}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </React.StrictMode>,
);
