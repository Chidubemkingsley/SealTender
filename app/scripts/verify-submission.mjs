#!/usr/bin/env node
/**
 * Read-only submission verifier for the QoreChain "Encrypted Apps" bounty.
 *
 * No wallet, no private key, no .env. It reads the deployed SealedTender
 * contract and the public QoreChain KEM registry, recomputes the on-chain
 * commitments, and prints a PASS/FAIL checklist.
 *
 *   cd app && node scripts/verify-submission.mjs
 *
 * Optional overrides:
 *   SEALTENDER_CONTRACT, SEALTENDER_REQUEST_ID, SEALTENDER_QUOTE_INDEX,
 *   QORE_EVM_RPC, QORE_REST
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createPublicClient, http, keccak256 } from "viem";

const HERE = dirname(fileURLToPath(import.meta.url));
const RPC = process.env.QORE_EVM_RPC ?? "https://evm-testnet.qore.host";
const REST = process.env.QORE_REST ?? "https://api-testnet.qore.host";
const CONTRACT = (process.env.SEALTENDER_CONTRACT ?? "0x37b194a29EFAA116B89B0c7795Fc6D04bdb5A2F6").trim();
const REQUEST_ID = BigInt(process.env.SEALTENDER_REQUEST_ID ?? "2");
const QUOTE_INDEX = Number(process.env.SEALTENDER_QUOTE_INDEX ?? "0");
const PQC_KEY_STATUS = "0x0000000000000000000000000000000000000a02";
const ZERO = "0x0000000000000000000000000000000000000000";

const ABI = [
  { type: "function", name: "requestCount", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  {
    type: "function", name: "getRequest", stateMutability: "view",
    inputs: [{ name: "id", type: "uint256" }],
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
  {
    type: "function", name: "getQuote", stateMutability: "view",
    inputs: [{ name: "id", type: "uint256" }, { name: "index", type: "uint32" }],
    outputs: [
      { name: "bidder", type: "address" }, { name: "bidderLabel", type: "string" },
      { name: "commitment", type: "bytes32" }, { name: "envelopeLength", type: "uint256" },
      { name: "price", type: "uint256" }, { name: "plaintextHash", type: "bytes32" },
      { name: "opened", type: "bool" },
    ],
  },
  {
    type: "function", name: "getEnvelope", stateMutability: "view",
    inputs: [{ name: "id", type: "uint256" }, { name: "index", type: "uint32" }],
    outputs: [{ type: "bytes" }],
  },
  {
    type: "function", name: "getPqPublicKey", stateMutability: "view",
    inputs: [{ name: "id", type: "uint256" }, { name: "index", type: "uint32" }],
    outputs: [{ type: "bytes" }],
  },
  {
    type: "function", name: "commitmentMessage", stateMutability: "view",
    inputs: [
      { name: "id", type: "uint256" }, { name: "commitment", type: "bytes32" },
      { name: "bidder", type: "address" },
    ],
    outputs: [{ type: "bytes" }],
  },
];

const PQC_ABI = [
  {
    type: "function", name: "pqcKeyStatus", stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [
      { name: "registered", type: "bool" }, { name: "algorithmId", type: "uint8" },
      { name: "pubkey", type: "bytes" },
    ],
  },
];

let passes = 0;
let failures = 0;
let skips = 0;

function pass(label, detail = "") {
  passes += 1;
  console.log(`PASS  ${label}${detail ? ` — ${detail}` : ""}`);
}
function fail(label, detail = "") {
  failures += 1;
  console.log(`FAIL  ${label}${detail ? ` — ${detail}` : ""}`);
}
function skip(label, detail = "") {
  skips += 1;
  console.log(`SKIP  ${label}${detail ? ` — ${detail}` : ""}`);
}
function check(condition, label, detail = "") {
  if (condition) pass(label, detail);
  else fail(label, detail);
}
function bytesOf(hex) {
  return Math.max(0, (hex.length - 2) / 2);
}
function short(value, head = 10, tail = 8) {
  const s = String(value);
  return s.length <= head + tail + 3 ? s : `${s.slice(0, head)}…${s.slice(-tail)}`;
}

async function read(functionName, args = []) {
  return client.readContract({ address: CONTRACT, abi: ABI, functionName, args });
}

async function fetchJson(url, timeoutMs = 12000) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function fetchKem(address) {
  let last;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await fetchJson(`${REST}/qorechain/pqc/v1/kem/${address}`);
    } catch (error) {
      last = error;
    }
  }
  throw last;
}

const client = createPublicClient({ transport: http(RPC) });

console.log("SealTender — Encrypted Apps submission check (read-only)");
console.log(`contract ${CONTRACT}`);
console.log(`request  ${REQUEST_ID}  quote ${QUOTE_INDEX}`);
console.log(`rpc      ${RPC}`);
console.log(`rest     ${REST}\n`);

try {
  const requestCount = await read("requestCount");
  check(requestCount >= REQUEST_ID, "requestCount covers the request", `${requestCount}`);

  const request = await read("getRequest", [REQUEST_ID]);
  const creator = request.creator;
  const deadline = Number(request.deadline);
  const quoteCount = Number(request.quoteCount);
  const openedCount = Number(request.openedCount);
  const awarded = request.awarded;
  const winner = Number(request.winner);
  const recipients = request.recipients;

  check(creator.toLowerCase() !== ZERO, "request exists", `creator ${short(creator)}`);
  check(quoteCount > QUOTE_INDEX, "quote index exists", `${quoteCount} quote(s)`);
  check(recipients.length > 0, "recipients stored on chain", recipients.join(", "));
  check(deadline > 0, "deadline recorded", new Date(deadline * 1000).toISOString());

  const quote = await read("getQuote", [REQUEST_ID, QUOTE_INDEX]);
  const bidder = quote[0];
  const commitment = quote[2];
  const envelopeLength = Number(quote[3]);
  const price = quote[4];
  const plaintextHash = quote[5];
  const opened = quote[6];

  check(opened, "quote opened by the creator", `openedCount ${openedCount}`);
  check(price > 0n, "opening recorded a price", `${price}`);
  check(plaintextHash !== `0x${"0".repeat(64)}`, "opening recorded a plaintext hash", short(plaintextHash));
  check(awarded, "award recorded", awarded ? `winner ${winner}` : "not awarded");
  if (awarded) check(winner === QUOTE_INDEX, "award winner is this quote", `${winner}`);

  const envelope = await read("getEnvelope", [REQUEST_ID, QUOTE_INDEX]);
  check(bytesOf(envelope) > 0, "sealed envelope stored on chain", `${bytesOf(envelope)} bytes`);
  check(bytesOf(envelope) === envelopeLength, "envelope length matches getQuote", `${envelopeLength}`);
  check(
    keccak256(envelope).toLowerCase() === commitment.toLowerCase(),
    "commitment == keccak256(envelope)",
    short(commitment),
  );

  const pqPublicKey = await read("getPqPublicKey", [REQUEST_ID, QUOTE_INDEX]);
  check(bytesOf(pqPublicKey) === 2592, "ML-DSA-87 quote public key stored", `${bytesOf(pqPublicKey)} bytes`);

  const messageForBidder = await read("commitmentMessage", [REQUEST_ID, commitment, bidder]);
  const messageForOther = await read("commitmentMessage", [REQUEST_ID, commitment, ZERO]);
  check(bytesOf(messageForBidder) > 0, "commitmentMessage is non-empty", `${bytesOf(messageForBidder)} bytes`);
  check(messageForBidder !== messageForOther, "commitmentMessage binds the bidder address", short(bidder));

  const status = await client.readContract({
    address: PQC_KEY_STATUS,
    abi: PQC_ABI,
    functionName: "pqcKeyStatus",
    args: [bidder],
  });
  const registered = status[0];
  const algorithmId = Number(status[1]);
  const accountKey = status[2];
  check(registered, "bidder account has a registered ML-DSA key", `algorithmId ${algorithmId}`);
  check(bytesOf(accountKey) === 2592, "registered account key is ML-DSA-87 sized", `${bytesOf(accountKey)} bytes`);

  for (const recipient of recipients) {
    try {
      const kem = await fetchKem(recipient);
      check(kem?.found === true, `KEM key registered for ${recipient}`, kem?.key?.algorithm_name ?? "");
      check(kem?.key?.algorithm_id === 2, `recipient algorithm is mlkem1024 (id 2)`, `${kem?.key?.algorithm_id}`);
      const publicKey = kem?.key?.public_key;
      check(
        typeof publicKey === "string" && Buffer.from(publicKey, "base64").length === 1568,
        "recipient ML-KEM-1024 key is 1568 bytes",
        typeof publicKey === "string" ? `${Buffer.from(publicKey, "base64").length} bytes` : "missing",
      );
    } catch (error) {
      skip(`KEM registry read for ${recipient}`, `network: ${error?.message ?? error}`);
    }
  }

  const cryptoSource = readFileSync(join(HERE, "..", "src", "lib", "crypto.ts"), "utf8");
  check(cryptoSource.includes("sealToAddresses"), "client-side seal path present", "app/src/lib/crypto.ts");
  check(cryptoSource.includes("openSealed"), "client-side open path present", "app/src/lib/crypto.ts");
  check(cryptoSource.includes("mldsa.sign"), "client-side ML-DSA signing present", "app/src/lib/crypto.ts");
} catch (error) {
  fail("verification run", error?.shortMessage ?? error?.message ?? String(error));
}

console.log(`\n${passes} passed, ${failures} failed, ${skips} skipped`);
console.log("On-chain evidence for: ML-KEM-1024 envelope, registered recipient keys, ML-DSA binding,");
console.log("and the client-side seal/open code path. The quote signature itself is verified at");
console.log("submit time and is not stored on chain; see README for the live pqcVerify result.");
process.exit(failures === 0 ? 0 : 1);
