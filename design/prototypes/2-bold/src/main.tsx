import { createRoot } from "react-dom/client";
import "@fontsource/zen-kaku-gothic-new/400.css";
import "@fontsource/zen-kaku-gothic-new/700.css";
import "@fontsource/barlow-condensed/600.css";
import "./styles/base.css";
import "./styles/guest.css";
import "./styles/admin.css";
import { App } from "./router";

createRoot(document.getElementById("root")!).render(<App />);
