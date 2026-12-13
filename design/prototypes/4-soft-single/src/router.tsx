import { useEffect, useState } from "react";
import { Index } from "./Index";
import { GuestHome } from "./guest/Home";
import { Schedule } from "./guest/Schedule";
import { GirlPage } from "./guest/Girl";
import { Reserve } from "./guest/Reserve";
import { Complete } from "./guest/Complete";

/** Parsed hash route: `#/girl/mio?x=1` → path ["girl","mio"], q x=1 */
export interface Route { path: string[]; q: URLSearchParams }

function parse(): Route {
  const raw = window.location.hash.replace(/^#/, "") || "/";
  const [p, qs] = raw.split("?");
  return { path: p.split("/").filter(Boolean), q: new URLSearchParams(qs ?? "") };
}

/** Navigate inside the prototype. `to` is the part after `#`, e.g. "/schedule". */
export function go(to: string) { window.location.hash = to; }
/** Build an href for an <a>. */
export const href = (to: string) => `#${to}`;
/** Same path with one query key replaced. */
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
  const [a, b] = r.path;
  switch (a) {
    case "pages": return <Index />;
    case "schedule": return <Schedule r={r} />;
    case "girl": return <GirlPage r={r} id={b} />;
    case "reserve": return b === "complete" ? <Complete r={r} /> : <Reserve r={r} />;
    default: return <GuestHome r={r} />;
  }
}
