/**
 * The browser may clear a site's data when space runs low. Ask it not to. Some browsers show a question,
 * so call it only from a user action: an import, a list, or the first deck you make.
 */
export const keepOnDevice = () => void navigator.storage?.persist?.().catch(() => undefined);
