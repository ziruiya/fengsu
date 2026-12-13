import { createRoot } from "react-dom/client";
import "@fontsource/noto-sans-jp/400.css";
import "@fontsource/noto-sans-jp/500.css";
import "@fontsource/noto-sans-jp/700.css";
import "@fontsource/zen-old-mincho/600.css";
import "@fontsource/zen-old-mincho/700.css";
import "./styles/base.css";
import "./styles/guest.css";
import "./styles/admin.css";
import { App } from "./router";

createRoot(document.getElementById("root")!).render(<App />);
