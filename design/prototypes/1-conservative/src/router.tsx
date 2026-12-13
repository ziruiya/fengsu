import { useEffect, useState } from "react";
import { Index } from "./Index";
import { GuestHome } from "./guest/Home";
import { ShopPage } from "./guest/Shop";
import { Schedule } from "./guest/Schedule";
import { GirlPage } from "./guest/Girl";
import { Reserve } from "./guest/Reserve";
import { Complete } from "./guest/Complete";
import { AdminHome } from "./admin/Home";
import { Ledger } from "./admin/Ledger";
import { BookingDetail } from "./admin/Booking";
import { CastEdit } from "./admin/Cast";
import { Shifts } from "./admin/Shifts";
import { Customers } from "./admin/Customers";
import { Dispatch } from "./admin/Dispatch";

/** Parsed hash route: `#/shop/komaki?state=full` → path ["shop","komaki"], q state=full */
export interface Route { path: string[]; q: URLSearchParams }

function parse(): Route {
  const raw = window.location.hash.replace(/^#/, "") || "/";
  const [p, qs] = raw.split("?");
  return { path: p.split("/").filter(Boolean), q: new URLSearchParams(qs ?? "") };
}

/** Navigate inside the prototype. `to` is the part after `#`, e.g. "/shop/komaki". */
export function go(to: string) { window.location.hash = to; }
/** Build an href for an <a>. */
export const href = (to: string) => `#${to}`;
/** Same path with one query key replaced (used by the role toggle and tabs). */
export function withQuery(r: Route, key: string, value: string | null) {
  const q = new URLSearchParams(r.q);
  if (value === null) q.delete(key); else q.set(key, value);
  const s = q.toString();
  return `#/${r.path.join("/")}${s ? `?${s}` : ""}`;
}

export function App() {
  const [r, setR] = useState(parse);
  useEffect(() => {
    const on = () => { setR(parse()); window.scrollTo(0, 0); };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  const [a, b, c] = r.path;
  switch (a) {
    case undefined: return <GuestHome r={r} />;
    case "pages": return <Index />;
    case "shop": return c === "schedule" ? <Schedule r={r} id={b} /> : <ShopPage r={r} id={b} />;
    case "girl": return <GirlPage r={r} id={b} />;
    case "reserve": return b === "complete" ? <Complete r={r} /> : <Reserve r={r} />;
    case "admin":
      switch (b) {
        case "ledger": return <Ledger r={r} />;
        case "booking": return <BookingDetail r={r} no={Number(c)} />;
        case "casts": return <CastEdit r={r} id={c ?? "aoi"} />;
        case "shifts": return <Shifts r={r} />;
        case "customers": return <Customers r={r} />;
        case "dispatch": return <Dispatch r={r} />;
        default: return <AdminHome r={r} />;
      }
    default: return <GuestHome r={r} />;
  }
}
