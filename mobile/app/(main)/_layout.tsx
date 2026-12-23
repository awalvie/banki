import { Stack, usePathname, useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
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
  const [sheet, setSheet] = useState<"backup" | null>(null);
  const here: Tab | null = path === "/import" || path === "/imported" ? "import" : path === "/progress" ? "progress" : path === "/settings" || path === "/licences" ? null : "decks";

  const press = (tab: Tab) => {
    if (tab === "backup") return setSheet("backup");
    if (tab === "decks") return router.dismissTo("/");
    if (path === `/${tab}`) return;
    router.dismissTo("/");
    router.push(`/${tab}`);
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <TopBar
        here={path === "/settings"}
        onSettings={() => {
          if (path === "/settings") return;
          router.dismissTo("/");
          router.push("/settings");
        }}
      />
      <View style={{ flex: 1 }}>
        <Stack screenOptions={{ headerShown: false, animation: "none", contentStyle: { backgroundColor: c.bg } }} />
      </View>
      <TabBar here={here} dot={decks.length > 0 && state !== "saved"} onPress={press} />
      <BackupSheet open={sheet === "backup"} onClose={() => setSheet(null)} />
    </View>
  );
}
