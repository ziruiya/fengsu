import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/zen-old-mincho/400.css";
import "@fontsource/shippori-mincho/700.css";
import "./styles.css";
import { Home } from "./pages/Home";
import { ShopPage } from "./pages/Shop";
import { GirlPage } from "./pages/Girl";
import { Reserve } from "./pages/Reserve";
import { AdminHome, Ledger, CastPricing, Shifts, Customers, Dispatch } from "./pages/Admin";
import type { ShopId } from "./data";

export interface Route {
  path: string[];
  q: URLSearchParams;
}

function parse(): Route {
  const raw = location.hash.replace(/^#/, "") || "/";
  const [p, qs] = raw.split("?");
  return { path: p.split("/").filter(Boolean), q: new URLSearchParams(qs ?? "") };
}

function App() {
  const [r, setR] = useState(parse);
  const lastRoute = useRef(location.hash || "#/");
  useEffect(() => {
    const on = () => {
      const h = location.hash;
      if (h && !h.startsWith("#/")) {
        // 页内锚点：不切换页面，只滚动
        document.getElementById(h.slice(1))?.scrollIntoView({ behavior: "smooth", block: "start" });
        history.replaceState(null, "", lastRoute.current);
        return;
      }
      lastRoute.current = h || "#/";
      setR(parse());
      window.scrollTo(0, 0);
    };
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  const [a, b] = r.path;
  const k = lastRoute.current;
  if (a === "shop") return <ShopPage key={k} id={(b as ShopId) ?? "komaki"} q={r.q} />;
  if (a === "girl") return <GirlPage key={k} id={b ?? "kotone"} q={r.q} />;
  if (a === "reserve") return <Reserve key={k} q={r.q} />;
  if (a === "admin") {
    if (b === "ledger") return <Ledger key={k} q={r.q} />;
    if (b === "cast") return <CastPricing key={k} q={r.q} />;
    if (b === "shifts") return <Shifts key={k} q={r.q} />;
    if (b === "customers") return <Customers key={k} q={r.q} />;
    if (b === "dispatch") return <Dispatch key={k} q={r.q} />;
    return <AdminHome key={k} q={r.q} />;
  }
  return <Home key={k} q={r.q} />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
