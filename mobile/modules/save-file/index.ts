import { requireNativeModule } from "expo";

/** Android only. Opens the system's save dialog for the file at the URI `from`. false when the user closed it. */
export const saveAsync = (from: string, name: string): Promise<boolean> =>
  requireNativeModule<{ saveAsync(from: string, name: string): Promise<boolean> }>("SaveFile").saveAsync(from, name);
