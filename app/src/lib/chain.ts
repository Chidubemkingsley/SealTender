import { createPublicClient, getAddress, http, isAddress } from "viem";
const env = (import.meta as any).env ?? {};
export const EVM_RPC: string = env.VITE_EVM_RPC ?? "https://evm-testnet.qore.host";
export const REST: string = env.VITE_REST ?? "https://api-testnet.qore.host";
export const CHAIN_ID = "qorechain-diana";
export const CHAIN_HEX = "0x2648";
const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

// Fail fast with a clear message instead of silently calling a non-existent
// contract at the zero address (which surfaces as viem's opaque
// "returned no data (\"0x\")" error).
function readContractAddress(): `0x${string}` {
  const raw = String(env.VITE_CONTRACT_ADDRESS ?? "").trim();
  if (!raw) {
    throw new Error(
      "VITE_CONTRACT_ADDRESS is not set. Copy app/.env.example to app/.env and set VITE_CONTRACT_ADDRESS to your deployed SealedTender address (see README \"Build\")."
    );
  }
  if (!isAddress(raw)) {
    throw new Error(`VITE_CONTRACT_ADDRESS is not a valid EVM address: ${raw}`);
  }
  if (raw.toLowerCase() === ZERO_ADDRESS) {
    throw new Error(
      "VITE_CONTRACT_ADDRESS is the zero address, which is not a contract. Deploy SealedTender (forge script script/Deploy.s.sol:Deploy --rpc-url https://evm-testnet.qore.host --broadcast --private-key $PRIVATE_KEY) and set VITE_CONTRACT_ADDRESS to the printed address."
    );
  }
  return getAddress(raw);
}

export const CONTRACT = readContractAddress();
export const qorChain = { id: 9800, name: "QoreChain Testnet", nativeCurrency: { name: "QOR", symbol: "QOR", decimals: 18 }, rpcUrls: { default: { http: [EVM_RPC] } } } as const;
export const publicClient = createPublicClient({ chain: qorChain, transport: http(EVM_RPC) });
export const ABI = [
  { type: "function", name: "requestCount", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "createRequest", stateMutability: "nonpayable", inputs: [{ name: "title", type: "string" }, { name: "specHash", type: "bytes32" }, { name: "deadline", type: "uint64" }, { name: "recipients", type: "string[]" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "commitmentMessage", stateMutability: "view", inputs: [{ name: "id", type: "uint256" }, { name: "commitment", type: "bytes32" }, { name: "bidder", type: "address" }], outputs: [{ type: "bytes" }] },
  { type: "function", name: "submitQuote", stateMutability: "nonpayable", inputs: [{ name: "id", type: "uint256" }, { name: "q", type: "tuple", components: [{ name: "envelope", type: "bytes" }, { name: "commitment", type: "bytes32" }, { name: "bidderLabel", type: "string" }, { name: "pqPublicKey", type: "bytes" }, { name: "pqSignature", type: "bytes" }] }], outputs: [{ type: "uint32" }] },
  { type: "function", name: "openQuote", stateMutability: "nonpayable", inputs: [{ name: "id", type: "uint256" }, { name: "index", type: "uint32" }, { name: "price", type: "uint256" }, { name: "plaintextHash", type: "bytes32" }], outputs: [] },
  { type: "function", name: "awardLowest", stateMutability: "nonpayable", inputs: [{ name: "id", type: "uint256" }, { name: "index", type: "uint32" }], outputs: [] },
  {
    type: "function", name: "getRequest", stateMutability: "view",
    inputs: [{ name: "id", type: "uint256" }],
    // Solidity returns a struct as one tuple, not as a flat list of outputs.
    outputs: [{
      name: "request", type: "tuple",
      components: [
        { name: "creator", type: "address" }, { name: "title", type: "string" },
        { name: "specHash", type: "bytes32" }, { name: "deadline", type: "uint64" },
        { name: "quoteCount", type: "uint32" }, { name: "openedCount", type: "uint32" },
        { name: "awarded", type: "bool" }, { name: "winner", type: "uint32" },
        { name: "recipients", type: "string[]" },
      ],
    }],
  },
  { type: "function", name: "getQuote", stateMutability: "view", inputs: [{ name: "id", type: "uint256" }, { name: "index", type: "uint32" }], outputs: [{ name: "bidder", type: "address" }, { name: "bidderLabel", type: "string" }, { name: "commitment", type: "bytes32" }, { name: "envelopeLength", type: "uint256" }, { name: "price", type: "uint256" }, { name: "plaintextHash", type: "bytes32" }, { name: "opened", type: "bool" }] },
  { type: "function", name: "getEnvelope", stateMutability: "view", inputs: [{ name: "id", type: "uint256" }, { name: "index", type: "uint32" }], outputs: [{ type: "bytes" }] },
  { type: "function", name: "getPqPublicKey", stateMutability: "view", inputs: [{ name: "id", type: "uint256" }, { name: "index", type: "uint32" }], outputs: [{ type: "bytes" }] },
] as const;
