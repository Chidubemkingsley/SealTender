import { sealToAddresses } from "@qorechain/qoreseal/network";
import { open as openSealed, sealKeysFromSeed, type SealKeyPair } from "@qorechain/qoreseal";
import { mldsa } from "@qorechain/pqc";
import { keccak256, toHex } from "viem";
import { CHAIN_ID, REST } from "./chain";
export const PURPOSE = "sealtender-quote-v1";
export type QuotePayload = { request: number; supplier: string; price: string; currency: string; note: string; issuedAt: string };
export type KeysFile = { address: string; index: number; seedHex: string; mlkemPublicKeyHex?: string };
export function bytesToHex(bytes: Uint8Array): `0x${string}` {
  return ("0x" + Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("")) as `0x${string}`;
}
export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.startsWith("0x") ? hex.slice(2) : hex;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}
export function keccakOfText(text: string): `0x${string}` { return keccak256(toHex(new TextEncoder().encode(text))); }
export async function sealQuote(payload: QuotePayload, recipients: string[]) {
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const envelope = await sealToAddresses({ rest: REST, chainId: CHAIN_ID, purpose: PURPOSE, mode: "mlkem", recipients: recipients.map((address) => ({ address })), plaintext });
  return { envelope, commitment: keccak256(bytesToHex(envelope)), plaintext };
}
export function openQuote(envelope: Uint8Array, keys: SealKeyPair): string {
  return new TextDecoder().decode(openSealed({ chainId: CHAIN_ID, purpose: PURPOSE, envelope, keys }));
}
export function keysFromFile(file: KeysFile): SealKeyPair { return sealKeysFromSeed(hexToBytes(file.seedHex)); }
const SIGNING_KEY = "sealtender:signing-key:v1";
export function signingKey(): { publicKey: Uint8Array; secretKey: Uint8Array } {
  const stored = localStorage.getItem(SIGNING_KEY);
  if (stored) { const p = JSON.parse(stored); return { publicKey: hexToBytes(p.publicKey), secretKey: hexToBytes(p.secretKey) }; }
  const kp = mldsa.keygen();
  localStorage.setItem(SIGNING_KEY, JSON.stringify({ publicKey: bytesToHex(kp.publicKey), secretKey: bytesToHex(kp.secretKey) }));
  return kp;
}
export function signCommitment(message: `0x${string}`): Uint8Array { return mldsa.sign(signingKey().secretKey, hexToBytes(message)); }
export function signingKeyFingerprint(): string { return bytesToHex(signingKey().publicKey).slice(0, 18) + "..."; }
