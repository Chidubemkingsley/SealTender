// Opens a fresh EVM authorisation window on the native (post-quantum) lane.
// Required because plain ECDSA EVM txs (like the forge deploy) are only
// admitted inside one, and the old window is exhausted.
//   cd app && MNEMONIC="twelve words" node scripts/open-evm-window.mjs
import {
  createClient,
  deriveNativeAccount,
  derivePqcCanonical,
  directSignerFromPrivateKey,
  ensurePqcRegistered,
  openEvmWindowMsg,
  fetchEvmWindow,
} from "@qorechain/sdk";

const mnemonic = process.env.MNEMONIC;
if (!mnemonic) {
  console.error('Set MNEMONIC="twelve words"');
  process.exit(1);
}

const client = createClient();
const rest = client.network.endpoints.rest;
const account = await deriveNativeAccount(mnemonic);
console.log(
  "account:",
  account.address,
  "(",
  account.evmAddress ?? "evm address n/a",
  ")",
);

const pqcKeypair = derivePqcCanonical(account.address, mnemonic);
const signer = await directSignerFromPrivateKey(account.privateKey, "qor");
const tx = await client.connectTx(signer, { pqcKeypair });
await ensurePqcRegistered(tx, { pqcKeypair, rest });

// 17280 blocks (~5h on testnet), 100 txs, 2 QOR total spend cap.
const encoded = openEvmWindowMsg({
  sender: account.address,
  blocks: 17280,
  maxTxs: 100,
  maxValue: "2000000",
});
// @qorechain/sdk@0.14.0 TxClient has no `send`; use `signAndBroadcast(messages, fee, memo)`.
const res = await tx.signAndBroadcast(
  [encoded],
  "auto",
  "sealtender: open EVM window for deploy",
);
console.log("broadcast:", res?.transactionHash ?? res);

for (let i = 0; i < 10; i++) {
  await new Promise((r) => setTimeout(r, 2000));
  const w = await fetchEvmWindow({ rest, address: account.address });
  if (w.found) {
    console.log("window live:", JSON.stringify(w).slice(0, 400));
    process.exit(0);
  }
}
console.log("window not visible yet - check explorer in a minute");
