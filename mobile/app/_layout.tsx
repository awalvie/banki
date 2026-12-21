import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { EngineProvider } from "../src/engine-context";
import { fontFiles, useTheme } from "../src/theme";

export default function RootLayout() {
  const [loaded] = useFonts(fontFiles);
  const { c, isDark } = useTheme();
  if (!loaded) return null;
  return (
    <EngineProvider>
      <StatusBar style={isDark ? "light" : "dark"} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }} />
    </EngineProvider>
  );
}
