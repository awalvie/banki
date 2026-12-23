import Svg, { Circle, Path, Rect } from "react-native-svg";

// The icons of app/src/shell/icons.tsx that the phone uses.
type Props = { color: string; size?: number };
const stroke = (color: string) => ({ stroke: color, strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", fill: "none" }) as const;

const Icon = ({ size = 22, children }: { size?: number; children: React.ReactNode }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24">{children}</Svg>
);

export const IconDecks = ({ color }: Props) => <Icon><Rect x="4" y="7" width="16" height="12" rx="3" {...stroke(color)} /><Path d="M7 4h10" {...stroke(color)} /></Icon>;
export const IconImport = ({ color }: Props) => <Icon><Path d="M12 4v10M8 10l4 4 4-4M5 19h14" {...stroke(color)} /></Icon>;
export const IconBackup = ({ color }: Props) => <Icon><Path d="M7 18a4 4 0 0 1-.5-7.97A5.5 5.5 0 0 1 17 8.5a4.75 4.75 0 0 1 0 9.5z" {...stroke(color)} /></Icon>;
export const IconInfo = ({ color }: Props) => <Icon><Circle cx="12" cy="12" r="9" {...stroke(color)} /><Path d="M12 11v5M12 8h.01" {...stroke(color)} /></Icon>;
export const IconPlay = ({ color }: Props) => <Icon><Path d="M8 5.5v13l11-6.5z" {...stroke(color)} fill={color} /></Icon>;
export const IconChevron = ({ color }: Props) => <Icon><Path d="M9 6l6 6-6 6" {...stroke(color)} /></Icon>;
export const IconBack = ({ color }: Props) => <Icon size={18}><Path d="M15 6l-6 6 6 6" {...stroke(color)} strokeWidth={2.4} /></Icon>;
export const IconDots = ({ color }: Props) => <Icon><Circle cx="5" cy="12" r="1.6" fill={color} /><Circle cx="12" cy="12" r="1.6" fill={color} /><Circle cx="19" cy="12" r="1.6" fill={color} /></Icon>;
export const IconSearch = ({ color }: Props) => <Icon size={18}><Circle cx="11" cy="11" r="6.5" {...stroke(color)} /><Path d="M16 16l4.5 4.5" {...stroke(color)} /></Icon>;
export const IconClose = ({ color, size = 18 }: Props) => <Icon size={size}><Path d="M5 5l14 14M19 5L5 19" {...stroke(color)} strokeWidth={2.4} /></Icon>;
export const IconPlus = ({ color }: Props) => <Icon size={18}><Path d="M12 5v14M5 12h14" {...stroke(color)} strokeWidth={2.4} /></Icon>;
export const IconPicture = ({ color }: Props) => <Icon><Rect x="3" y="5" width="18" height="14" rx="3" {...stroke(color)} /><Circle cx="9" cy="10" r="1.6" {...stroke(color)} /><Path d="M5 17l5-4.5 3.5 3 3-2.5L19 16" {...stroke(color)} /></Icon>;
export const IconCamera = ({ color }: Props) => <Icon><Path d="M4 8h3l2-2.5h6L17 8h3v11H4z" {...stroke(color)} /><Circle cx="12" cy="13" r="3.2" {...stroke(color)} /></Icon>;
export const IconCheck = ({ color }: Props) => <Icon size={14}><Path d="M5 12.5l4.5 4.5L19 7.5" {...stroke(color)} strokeWidth={3.4} /></Icon>;
export const IconProgress = ({ color }: Props) => <Icon><Path d="M5 20v-7M12 20V5M19 20v-11" {...stroke(color)} /></Icon>;
export const IconSettings = ({ color }: Props) => <Icon><Path d="M4 8h9M19 8h1M4 16h1M11 16h9" {...stroke(color)} /><Circle cx="16" cy="8" r="3" {...stroke(color)} /><Circle cx="8" cy="16" r="3" {...stroke(color)} /></Icon>;
export const IconStar = ({ color, fill = "none", size = 18 }: Props & { fill?: string }) => <Icon size={size}><Path d="M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.8L12 16.9l-5.25 2.7 1-5.8L3.5 9.7l5.9-.9z" {...stroke(color)} fill={fill} /></Icon>;
