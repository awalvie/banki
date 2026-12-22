import "@fontsource/gabarito/700.css";
import "@fontsource/gabarito/800.css";
import "@fontsource/onest/400.css";
import "@fontsource/onest/500.css";
import "@fontsource/onest/600.css";
import "./styles/tokens.css";
import "./styles/base.css";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { startPwa } from "./shell/pwa";
import { applyTheme, readThemePref } from "./shell/theme";
// After App, so it comes after the screens' own styles.
import "./styles/large-text.css";

applyTheme(readThemePref());
startPwa();

createRoot(document.getElementById("root")!).render(<App />);
