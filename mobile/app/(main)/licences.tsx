import { FlatList, Text } from "react-native";
import { BandTitle } from "../../src/band-text";
import { licences } from "../../src/licences.generated";
import { Band } from "../../src/scene";
import { font, useTheme } from "../../src/theme";

/**
 * In parts, because Android cannot draw one very long text. The files break their lines at about 80 signs, which is
 * wider than a phone, so a long line goes on with the next one.
 */
const PARTS = (licences || "This build has no licence texts.").split(/\n{2,}/).map((part) => part.replace(/(.{50,})\n(?=\S)/g, "$1 "));

/** The licence texts of what the app ships, from About banki. */
export default function LicencesScreen() {
  const { c, s } = useTheme();
  return (
    <FlatList
      data={PARTS}
      keyExtractor={(_, i) => `${i}`}
      contentContainerStyle={{ paddingBottom: s.space8 }}
      ListHeaderComponent={
        <Band cover="mist">
          <BandTitle>Licences</BandTitle>
        </Band>
      }
      renderItem={({ item }) => (
        <Text selectable style={{ fontFamily: font.ui, fontSize: s.textSm, lineHeight: 21, color: c.text, paddingHorizontal: s.space4, paddingTop: s.space3 }}>
          {item}
        </Text>
      )}
    />
  );
}
