import { CONTRACT, CHAIN_HEX, CHAIN_ID } from "./chain";

// QoreChain-native QoreX wallet (the only wallet this app supports).
//
// QoreX is discovered via EIP-6963 (rdns "network.qore.qorex") and returns an
// EIP-1193 provider (its EVM lane, `window.qorex.evm`). QoreX does NOT inject
// window.ethereum and is NOT a Rabby / MetaMask-style wallet, so we never fall
// back to `window.ethereum`. We pick QoreX specifically.
//
// QoreX speaks standard EVM on QoreChain's EVM lane (chain 9800 testnet,
// 9801 mainnet): it answers `eth_requestAccounts`, `eth_accounts`, `eth_chainId`,
// `wallet_switchEthereumChain`, `personal_sign`, `eth_signTypedData_v4` and
// `eth_sendTransaction`, decoding every call and opening the required
// per-transaction EVM authorization window itself. Its native hybrid
// (secp256k1 + ML-DSA-87) `window.qorex.native.signAndBroadcast` lane is
// separate; this app uses the EVM lane.
const QOREX_RDNS = "network.qore.qorex";
const QOREX_EVM = "window.qorex.evm";
const QOREX_TESTNET_HEX = CHAIN_HEX.toLowerCase(); // 0x2648 = 9800
const QOREX_MAINNET_HEX = "0x2649"; // 9801

export type Wallet = {
  address: `0x${string}`;
  provider: any;
  kind: "qorex";
  rdns?: string;
};

type Announced = { info: { uuid: string; name: string; icon: string; rdns: string }; provider: any };

// ---------- provider discovery ----------

function asProvider(p: any): any | undefined {
  if (!p) return undefined;
  if (typeof p.request === "function") return p; // EIP-1193
  if (p.evm && typeof p.evm.request === "function") return p.evm; // window.qorex
  if (p.provider && typeof p.provider.request === "function") return p.provider;
  return undefined;
}

function qorexInjected(): any | undefined {
  if (typeof window === "undefined") return undefined;
  const w = window as any;
  // QoreX exposes `window.qorex` = { native, evm, svm }; `window.qorex.evm` is
  // its EIP-1193 EVM provider. It never aliases `window.ethereum`.
  return w.qorex ?? w.QoreX ?? undefined;
}

function injectedEvm(): any | undefined {
  const injected = qorexInjected();
  return asProvider(injected?.evm) ?? asProvider(injected);
}

// EIP-6963: ask every wallet to announce, pick QoreX by rdns (name as backup).
function discoverQoreX(timeoutMs = 500): Promise<Announced | undefined> {
  return new Promise((resolve) => {
    if (typeof window === "undefined") return resolve(undefined);
    let found: Announced | undefined;
    const onAnnounce = (e: any) => {
      const d = e?.detail as Announced | undefined;
      if (!d?.provider) return;
      if (d.info?.rdns === QOREX_RDNS || /qorex/i.test(d.info?.name ?? "")) found = d;
    };
    window.addEventListener("eip6963:announceProvider", onAnnounce as EventListener);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    setTimeout(() => {
      window.removeEventListener("eip6963:announceProvider", onAnnounce as EventListener);
      resolve(found);
    }, timeoutMs);
  });
}

export async function detectProvider(): Promise<any> {
  const announced = await discoverQoreX();
  const provider = asProvider(announced?.provider) ?? injectedEvm();
  if (!provider) throw new Error(NO_QOREX_MSG);
  return provider;
}

const NO_QOREX_MSG =
  "QoreX wallet not found. Install QoreX (Chrome/Firefox/Safari) — it is QoreChain's own wallet, not Rabby or MetaMask. " +
  "This app only connects to QoreX; nothing else is read.";

// ---------- chain ----------

async function currentChainHex(provider: any): Promise<string> {
  try {
    const id = await provider.request({ method: "eth_chainId" });
    return String(id ?? "").toLowerCase();
  } catch {
    return "";
  }
}

// QoreX will not let a site switch networks; the user does it in the wallet.
async function ensureTestnet(provider: any): Promise<void> {
  const chainHex = await currentChainHex(provider);
  if (chainHex === QOREX_TESTNET_HEX) return;

  if (chainHex === QOREX_MAINNET_HEX) {
    throw new Error(
      "QoreX is on QoreChain mainnet, but this app uses testnet. In QoreX turn on Developer mode " +
        "(tap the version number at the bottom of the popup seven times) and choose “Switch to testnet (diana)”, then reconnect."
    );
  }

  // Best effort: switch if QoreX permits; otherwise ask the user.
  try {
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: CHAIN_HEX }] });
  } catch { /* fall through */ }

  const after = await currentChainHex(provider);
  if (after !== QOREX_TESTNET_HEX) {
    throw new Error(
      `Wrong network. Switch QoreX to QoreChain Testnet (${CHAIN_ID}, chain ${parseInt(CHAIN_HEX, 16)}). ` +
        "QoreX cannot be switched by this page; choose “Switch to testnet (diana)” in QoreX."
    );
  }
}

// ---------- accounts ----------

const COIN60_MSG =
  "QoreX sends on QoreChain's EVM lane only from an Ethereum-style (coin 60) account. " +
  "In QoreX open Your accounts → “Add an Ethereum account (coin 60)”, switch to it, and reconnect.";

function friendly(err: any, fallback: string): Error {
  const code = typeof err?.code === "number" ? err.code : undefined;
  const msg = String(err?.message ?? err?.shortMessage ?? err ?? "");
  const lower = msg.toLowerCase();
  if (code === 4001 || lower.includes("rejected") || lower.includes("denied")) return new Error(`${fallback} Request rejected in QoreX.`);
  if (lower.includes("coin 118") || lower.includes("coin-118") || lower.includes("coin type 118")) return new Error(`${fallback} ${COIN60_MSG}`);
  if (code === 4100 || lower.includes("not authorized") || lower.includes("not authorised")) return new Error(`${fallback} ${msg || "Not authorised in QoreX."} ${COIN60_MSG}`);
  if (code === 4200 || lower.includes("not supported") || lower.includes("not yet supported")) return new Error(`${fallback} QoreX does not support this request.`);
  if (code === 4902) return new Error(`${fallback} QoreChain Testnet is not available in QoreX. Switch to testnet (diana).`);
  if (lower.includes("locked")) return new Error(`${fallback} Unlock QoreX and try again.`);
  if (msg) return new Error(`${fallback} ${msg}`);
  return new Error(fallback);
}

async function requestAccounts(provider: any): Promise<string[]> {
  let accounts: string[] = [];
  try {
    accounts = await provider.request({ method: "eth_requestAccounts" });
  } catch (e: any) {
    throw friendly(e, "Could not connect QoreX.");
  }
  if (!accounts?.length) {
    try { accounts = await provider.request({ method: "eth_accounts" }); } catch { /* ignore */ }
  }
  if (!accounts?.length) throw new Error("No account returned. Unlock QoreX, add an Ethereum-style (coin 60) account, and approve this site.");
  return accounts;
}

// ---------- connect ----------

export async function connect(): Promise<Wallet> {
  const announced = await discoverQoreX();
  const provider = asProvider(announced?.provider) ?? injectedEvm();
  if (!provider) throw new Error(NO_QOREX_MSG);

  await ensureTestnet(provider); // verify network before asking to connect
  const accounts = await requestAccounts(provider);
  // Re-check after approval (user may switch account/network in the wallet).
  await ensureTestnet(provider);

  return {
    address: accounts[0] as `0x${string}`,
    provider,
    kind: "qorex",
    rdns: announced?.info?.rdns ?? QOREX_RDNS,
  };
}

// ---------- sending ----------

// Standard QoreX EVM send. QoreX decodes the call, simulates it, adds nothing
// for us, opens the per-transaction EVM authorization window itself, applies
// its hybrid ML-DSA-87 layer, broadcasts, and returns the transaction hash.
export async function sendTx(wallet: Wallet, data: `0x${string}`): Promise<`0x${string}`> {
  if (!wallet?.provider?.request) throw new Error("No QoreX provider on this wallet.");
  // Confirm still on testnet before sending.
  const chainHex = await currentChainHex(wallet.provider);
  if (chainHex && chainHex !== QOREX_TESTNET_HEX) {
    throw new Error(`Wrong network. Switch QoreX to QoreChain Testnet (chain ${parseInt(CHAIN_HEX, 16)}).`);
  }
  try {
    const hash = await wallet.provider.request({
      method: "eth_sendTransaction",
      params: [{ from: wallet.address, to: CONTRACT, value: "0x0", data }],
    });
    return String(hash) as `0x${string}`;
  } catch (e: any) {
    throw friendly(e, "Transaction was not sent.");
  }
}

// ---------- events ----------

export type WalletEvents = {
  onAccounts?: (accounts: string[]) => void; // empty = disconnected
  onChainChanged?: (chainHex: string) => void;
};

// Returns an unsubscribe function.
export function watchWallet(wallet: Wallet, events: WalletEvents): () => void {
  const p = wallet.provider;
  if (!p?.on) return () => {};
  const onAccounts = (accounts: string[]) => events.onAccounts?.(Array.isArray(accounts) ? accounts : []);
  const onChain = (chainHex: string) => events.onChainChanged?.(String(chainHex ?? "").toLowerCase());
  const onKeystore = async () => {
    try {
      const accounts: string[] = await p.request({ method: "eth_accounts" });
      events.onAccounts?.(Array.isArray(accounts) ? accounts : []);
    } catch { /* ignore */ }
  };
  p.on("accountsChanged", onAccounts);
  p.on("chainChanged", onChain);
  p.on("qorex_keystorechange", onKeystore);
  return () => {
    const off = p.removeListener ?? p.off;
    off?.call(p, "accountsChanged", onAccounts);
    off?.call(p, "chainChanged", onChain);
    off?.call(p, "qorex_keystorechange", onKeystore);
  };
}

export { CHAIN_HEX, QOREX_TESTNET_HEX, COIN60_MSG, QOREX_EVM };
