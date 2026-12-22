import { useFonts } from "expo-font";
import { NavigationBar } from "expo-navigation-bar";
import { Stack, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { EngineProvider } from "../src/engine-context";
import { ImportProvider } from "../src/import-context";
import { fontFiles, useTheme } from "../src/theme";
import { ToastProvider } from "../src/toast";

export default function RootLayout() {
  const [loaded] = useFonts(fontFiles);
  const { c, isDark } = useTheme();
  // The top bar is dark in both themes. Review has no bar: its sky is under the status bar.
  const onSky = (useSegments() as string[])[0] === "review";
  if (!loaded) return null;
  return (
    <EngineProvider>
      <ToastProvider>
        <ImportProvider>
          <StatusBar style={onSky && !isDark ? "dark" : "light"} />
          {/* The system's buttons at the bottom: dark over the paper of Review, light over the dark tab bar. */}
          <NavigationBar style={onSky && !isDark ? "dark" : "light"} />
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }} />
        </ImportProvider>
      </ToastProvider>
    </EngineProvider>
  );
}
