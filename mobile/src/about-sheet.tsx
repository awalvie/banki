import Constants from "expo-constants";
import { useRouter } from "expo-router";
import { Linking, Text, View } from "react-native";
import { Sheet, SheetText } from "./sheet";
import { font, useTheme } from "./theme";
import { Link, Pill } from "./ui";

const SOURCE = "https://github.com/awalvie/banki";

export function AboutSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { c, s } = useTheme();
  const router = useRouter();
  const row = { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: s.space4 } as const;
  const name = { fontFamily: font.ui, fontSize: s.textMd, color: c.textMuted } as const;
  return (
    <Sheet open={open} title="About banki" onClose={onClose}>
      <SheetText>Anki decks and progress, free and open source. No account: your data stays on your device.</SheetText>
      <View>
        <View style={row}>
          <Text style={name}>Version</Text>
          <Text style={{ fontFamily: font.ui, fontSize: s.textMd, color: c.text }}>{Constants.expoConfig?.version}</Text>
        </View>
        <View style={row}>
          <Text style={name}>Source</Text>
          <Link label="github.com/awalvie/banki" onPress={() => void Linking.openURL(SOURCE)} />
        </View>
        <View style={row}>
          <Text style={name}>Licences</Text>
          <Link
            label="Code and fonts"
            onPress={() => {
              onClose();
              router.push("/licences");
            }}
          />
        </View>
      </View>
      <Pill primary={false} label="Close" onPress={onClose} />
    </Sheet>
  );
}
