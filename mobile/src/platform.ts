import { CryptoDigestAlgorithm, digest, getRandomValues, randomUUID } from "expo-crypto";

/**
 * A phone has no `crypto` global. The engine calls the browser's one (see app/src/engine/crypto.ts), so this gives it
 * the three calls it makes, from expo-crypto. SHA-1 is then native code, not the engine's slower fallback.
 */
export function installCrypto() {
  const subtle = { digest: (_: "SHA-1", bytes: Uint8Array<ArrayBuffer>) => digest(CryptoDigestAlgorithm.SHA1, bytes) };
  Object.defineProperty(globalThis, "crypto", { value: { randomUUID, getRandomValues, subtle }, configurable: true });
}
