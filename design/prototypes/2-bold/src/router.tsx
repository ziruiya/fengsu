import { useEffect, useState } from "react";
import { GuestHome } from "./guest/Home";
import { ShopPage } from "./guest/Shop";
import { GirlPage } from "./guest/Girl";
import { Reserve } from "./guest/Reserve";
import { AdminHome } from "./admin/Home";
import { Ledger } from "./admin/Ledger";
import { CastPricing } from "./admin/CastPricing";
import { Shifts } from "./admin/Shifts";
import { Customers } from "./admin/Customers";
import { Dispatch } from "./admin/Dispatch";
import { CallDesk } from "./admin/CallDesk";
import { Index } from "./Index";

export interface Route { path: string[]; q: URLSearchParams }

function parse(): Route {
  const raw = window.location.hash.replace(/^#/, "") || "/";
  const [p, qs] = raw.split("?");
  return { path: p.split("/").filter(Boolean), q: new URLSearchParams(qs ?? "") };
}

export function go(to: string) { window.location.hash = to; }

export function App() {
  const [r, setR] = useState(parse);
  useEffect(() => {
    const on = () => { setR(parse()); window.scrollTo(0, 0); };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  const [a, b] = r.path;
  if (!a) return <Index />;
  if (a === "g") {
    if (b === "shop") return <ShopPage id={r.path[2]} q={r.q} />;
    if (b === "girl") return <GirlPage id={r.path[2]} />;
    if (b === "reserve") return <Reserve q={r.q} />;
    return <GuestHome q={r.q} />;
  }
  if (a === "admin") {
    if (b === "ledger") return <Ledger q={r.q} />;
    if (b === "cast") return <CastPricing id={r.path[2] ?? "aoi"} q={r.q} />;
    if (b === "shifts") return <Shifts />;
    if (b === "customers") return <Customers q={r.q} />;
    if (b === "dispatch") return <Dispatch q={r.q} />;
    if (b === "call") return <CallDesk q={r.q} />;
    return <AdminHome />;
  }
  return <Index />;
}
