import "@fontsource/gabarito/700.css";
import "@fontsource/gabarito/800.css";
import "@fontsource/onest/400.css";
import "@fontsource/onest/500.css";
import "@fontsource/onest/600.css";
import "./styles/tokens.css";
import "./styles/base.css";
import { createRoot } from "react-dom/client";
import { App } from "./App";

const theme = new URLSearchParams(location.search).get("theme") ?? localStorage.getItem("banki-theme");
if (theme === "dark") {
  document.documentElement.dataset.theme = "dark";
}

createRoot(document.getElementById("root")!).render(<App />);
