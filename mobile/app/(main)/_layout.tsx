import { Stack, usePathname, useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { AboutSheet } from "../../src/about-sheet";
import { BackupSheet } from "../../src/backup-sheet";
import { useBackupState } from "../../src/backup-state";
import { useEngine } from "../../src/engine-context";
import { TabBar, TopBar, type Tab } from "../../src/shell";
import { useTheme } from "../../src/theme";

/** The app frame: the top bar, the screen, and the bottom tabs. Review is outside it. */
export default function Frame() {
  const { c } = useTheme();
  const router = useRouter();
  const path = usePathname();
  const { decks } = useEngine();
  const { state } = useBackupState();
  const [sheet, setSheet] = useState<"backup" | "about" | null>(null);
  const here: Tab = path === "/import" || path === "/imported" ? "import" : "decks";

  const press = (tab: Tab) => {
    if (tab === "backup") return setSheet("backup");
    if (tab === "decks") return router.dismissTo("/");
    if (path === "/import") return;
    router.dismissTo("/");
    router.push("/import");
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <TopBar onAbout={() => setSheet("about")} />
      <View style={{ flex: 1 }}>
        <Stack screenOptions={{ headerShown: false, animation: "none", contentStyle: { backgroundColor: c.bg } }} />
      </View>
      <TabBar here={here} dot={decks.length > 0 && state !== "saved"} onPress={press} />
      <BackupSheet open={sheet === "backup"} onClose={() => setSheet(null)} />
      <AboutSheet open={sheet === "about"} onClose={() => setSheet(null)} />
    </View>
  );
}
