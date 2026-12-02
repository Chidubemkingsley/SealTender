// Publishes the buyer's ML-KEM-1024 key so suppliers can seal quotes to them, and writes
// sealtender-keys.json - the only thing that can open those quotes.
// If the key is already registered it skips the broadcast and just writes the file.
//   cd app && MNEMONIC="twelve words" node scripts/register-kem.mjs
import fs from "node:fs";
import { deriveSealKeys } from "@qorechain/qoreseal";
import {
  createClient,
  deriveNativeAccount,
  derivePqcCanonical,
  directSignerFromPrivateKey,
  ensurePqcRegistered,
  fetchKemKey,
  msg,
} from "@qorechain/sdk";

const mnemonic = process.env.MNEMONIC;
if (!mnemonic) {
  console.error('Set MNEMONIC="twelve words"');
  process.exit(1);
}

const client = createClient();
const rest = client.network.endpoints.rest;
const account = await deriveNativeAccount(mnemonic);
const seal = deriveSealKeys({ mnemonic, index: 0 });
console.log(
  "account:",
  account.address,
  "| mlkem public key bytes:",
  seal.mlkemPublicKey.length,
);

// Check whether the key is already registered before attempting a broadcast.
const existing = await fetchKemKey({ rest, address: account.address });
if (existing.found) {
  console.log("KEM key already registered on chain — skipping broadcast.");
} else {
  const pqcKeypair = derivePqcCanonical(account.address, mnemonic);
  const signer = await directSignerFromPrivateKey(account.privateKey, "qor");
  const tx = await client.connectTx(signer, { pqcKeypair });
  await ensurePqcRegistered(tx, { pqcKeypair, rest });
  // @qorechain/sdk@0.14.0 requires `sender`; register the key for the signing account.
  const encoded = msg.pqc.registerKemKey({
    sender: account.address,
    publicKey: seal.mlkemPublicKey,
    algorithmId: 2,
  });
  // @qorechain/sdk@0.14.0 TxClient has no `send`; use `signAndBroadcast(messages, fee, memo)`.
  const res = await tx.signAndBroadcast(
    [encoded],
    "auto",
    "sealtender: register ML-KEM-1024 key",
  );
  console.log("broadcast:", res?.transactionHash ?? res);
  const check = await fetchKemKey({ rest, address: account.address });
  console.log(
    check.found
      ? "KEM key visible on chain"
      : "not visible yet - wait a block and re-check",
  );
}

fs.writeFileSync(
  "sealtender-keys.json",
  JSON.stringify(
    {
      address: account.address,
      index: 0,
      seedHex: Buffer.from(seal.seed).toString("hex"),
      mlkemPublicKeyHex: Buffer.from(seal.mlkemPublicKey).toString("hex"),
      registered: true,
    },
    null,
    2,
  ),
);
console.log("wrote sealtender-keys.json - keep it private");
