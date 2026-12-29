import type { ReactNode } from "react";

const Icon = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);

export const IconDecks = () => <Icon><rect x="4" y="7" width="16" height="12" rx="3" /><path d="M7 4h10" /></Icon>;
export const IconImport = () => <Icon><path d="M12 4v10M8 10l4 4 4-4M5 19h14" /></Icon>;
export const IconProgress = () => <Icon><path d="M5 20v-7M12 20V5M19 20v-11" /></Icon>;
export const IconBackup = () => <Icon><path d="M7 18a4 4 0 0 1-.5-7.97A5.5 5.5 0 0 1 17 8.5a4.75 4.75 0 0 1 0 9.5z" /></Icon>;
export const IconUser = () => <Icon><circle cx="12" cy="8" r="4" /><path d="M5 20a7 7 0 0 1 14 0" /></Icon>;
export const IconEye = () => <Icon><path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z" /><circle cx="12" cy="12" r="2.5" /></Icon>;
export const IconEyeOff = () => <Icon><path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z" /><path d="M4 4l16 16" /></Icon>;
export const IconInfo = () => <Icon><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></Icon>;
export const IconSettings = () => <Icon><path d="M4 8h9M19 8h1M4 16h1M11 16h9" /><circle cx="16" cy="8" r="3" /><circle cx="8" cy="16" r="3" /></Icon>;
export const IconSearch = () => <Icon><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></Icon>;
export const IconKeys = () => <Icon><rect x="3" y="6" width="18" height="12" rx="3" /><path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10" /></Icon>;
export const IconStar = ({ filled }: { filled?: boolean }) => (
  <Icon><path d="M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.8L12 16.9l-5.25 2.7 1-5.8L3.5 9.7l5.9-.9z" fill={filled ? "var(--progress)" : "none"} /></Icon>
);
export const IconPlay = () => <Icon><path d="M8 5.5v13l11-6.5z" fill="currentColor" /></Icon>;
export const IconPause = () => <Icon><path d="M9 6v12M15 6v12" strokeWidth="3" /></Icon>;
export const IconPencil = () => <Icon><path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19z" /><path d="M14.5 6.5l3 3" /></Icon>;
export const IconChevron = () => <Icon><path d="M9 6l6 6-6 6" /></Icon>;
export const IconDots = () => <Icon><circle cx="5" cy="12" r="1.2" /><circle cx="12" cy="12" r="1.2" /><circle cx="19" cy="12" r="1.2" /></Icon>;
export const IconUndo = () => <Icon><path d="M9 14L4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" /></Icon>;
export const IconClose = () => (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
);
export const IconHistory = () => <Icon><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></Icon>;
export const IconRestart = () => <Icon><path d="M5 12a7 7 0 1 0 2.2-5.1L5 9" /><path d="M5 4.5V9h4.5" /></Icon>;
export const IconTrash = () => <Icon><path d="M5 7h14M10 4h4M7 7l.8 11.2a2 2 0 0 0 2 1.8h4.4a2 2 0 0 0 2-1.8L17 7M10.5 11v5M13.5 11v5" /></Icon>;
export const IconExport = () => <Icon><path d="M12 14V4M8 8l4-4 4 4M5 19h14" /></Icon>;
export const IconMove = () => <Icon><path d="M4 12h12M11 7l5 5-5 5M20 5v14" /></Icon>;
export const IconTheme = () => <Icon><circle cx="12" cy="12" r="8.5" /><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" /></Icon>;
export const IconPhone = () => <Icon><rect x="7" y="3" width="10" height="18" rx="3" /><path d="M11.5 17.5h1" /></Icon>;
export const IconKey = () => <Icon><circle cx="8" cy="15" r="4" /><path d="M11 12l8-8M16 7l3 3" /></Icon>;
export const IconSignOut = () => <Icon><path d="M10 4H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3M15 8l4 4-4 4M19 12h-9" /></Icon>;
export const IconCheck = () => <Icon><path d="M5 12.5l4.5 4.5L19 7.5" /></Icon>;
export const IconPicture = () => <Icon><rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="9" cy="9.5" r="1.5" /><path d="M20 16l-5-5-9 9" /></Icon>;
export const IconSound = () => <Icon><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" /><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" /></Icon>;
export const IconSpeak = () => <Icon><path d="M4 5h16v11h-9l-5 4v-4H4z" /><path d="M9 9v3M12 8v5M15 9v3" /></Icon>;
/** The small signs, beside text. */
const Small = ({ children, size = 16, box = 16 }: { children: ReactNode; size?: number; box?: number }) => (
  <svg viewBox={`0 0 ${box} ${box}`} width={size} height={size} aria-hidden="true">{children}</svg>
);
const line = { stroke: "currentColor", strokeWidth: 2.2, strokeLinecap: "round", strokeLinejoin: "round", fill: "none" } as const;
export const IconBack = () => <Small><path d="M10 3L5 8l5 5" {...line} /></Small>;
export const IconCaret = () => <Small><path d="M4 6l4 4 4-4" {...line} /></Small>;
export const IconSearchSmall = () => <Small size={18} box={20}><circle cx="9" cy="9" r="5.5" stroke="currentColor" strokeWidth="2" fill="none" /><path d="M13.5 13.5L17 17" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></Small>;
export const IconNote = () => <Small size={18} box={20}><circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="2" fill="none" /><path d="M10 9v5M10 6.2v.1" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></Small>;
export const IconPlus = () => <Small size={18} box={24}><path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" fill="none" /></Small>;
