# AI usage

Built with an AI assistant as primary implementer; the human directed scope and accepted or rejected
each step. This file is a disclosure/notes record, not code; it does not affect `forge test` /
`vite build`; **no secrets** (`.env`, `PRIVATE_KEY`, `mnemonics`, `MNEMONIC`, `sealtender-keys.json`
seed, wallet phrase, keys) are included.

## AI identity

- **No model or vendor named.** This file does not assert which AI model is used, and the
  underlying model used by the assistant **is not disclosed / cannot be verified from this repo**;
  no specific model or company is claimed. (An earlier version said **“Cody, on CodeWords.”** That
  was **stale/historical** and is **removed**; it was never evidence of current identity.)
- In the **current session** the assistant is an **AI agent running in OpenCode**; `OpenCode` is the
  agent harness, **not** a claim about the underlying model or its maker. **Model identity can't be
  shared.** The human supplies scope, secrets, testnet, and runs any manual wallet-bound steps.

## AI, with verification

Read QoreChain docs, npm packages and live testnet endpoints before proposing architecture (two
documented constraints shaped it: **native CosmWasm upload is governance-only on testnet**, and the
**ML-KEM registry is keyed by account address**); wrote contract, tests, app, scripts, docs; moved
the commitment check inside the contract so integrity does not depend on the client; documented its
own weak points rather than hiding them. Crypto/sandbox history from the original note is **not
independently re-verified here**, e.g. “ML-DSA-87 rejects tampered messages,” “envelope ~3.4 KB for
two recipients,” etc. (Our separate live test below used **one recipient, 1850-byte envelope**.)

## Made real on QoreChain testnet (not mocked) — this session

Contract `SealedTender` `0x37b194a29EFAA116B89B0c7795Fc6D04bdb5A2F6`, `qorechain-diana`/EVM **9800**,
RPC `https://evm-testnet.qore.host`, REST `https://api-testnet.qore.host`, `@qorechain/sdk@0.14.0`,
`@qorechain/qoreseal@0.1.0`, `@qorechain/pqc`. Verified on chain; **no QoreX used** in this test;
node `cast` + hybrid `MsgOpenEVMWindow`. No `.env`/secrets printed or committed.

- **Deployed contract.** `SealedTender` **deployed** (earlier “Not done by the AI: deploying the
  contract” is **stale**); `eth_getCode` non-empty; `requestCount()` (`0x5badbe4c`) `0` on fresh;
  `contracts/broadcast/Deploy.s.sol/9800/run-latest.json`; **`requestCount=2`**. Contract
  `@title SealTender`, contract name **`SealedTender`**. **AI-assisted deployment** + human-supplied
  `contracts/.env` `PRIVATE_KEY`/`mnemonics`; hybrid PQC `MsgOpenEVMWindow`; `forge --broadcast`.
- **Real ML-KEM-1024 registration** (earlier “not done registering the KEM key” **no longer true**).
  `msg.pqc.registerKemKey` `/qorechain.pqc.v1.MsgRegisterKEMKey`, `algorithmId 2`, `mlkem1024`,
  **1568-byte** key, hybrid PQC. **`qor1vgw6…`** shipped `app/scripts/register-kem.mjs`: `broadcast
  CBD74002…`, `fetchKemKey` **KEM key visible on chain**; **`qor1tt48…`** `EthNativeSigner` hybrid:
  `code 0`, `B44B6BAD…`, `fetchKemKey found`. `sealtender-keys.json` written **secret, not
  committed, removed**. 
- **Patched `app/scripts/register-kem.mjs`** for `@qorechain/sdk@0.14.0`: as shipped **`msg.pqc.
  registerKemKey` omitted `sender`** and called **`tx.send`, which doesn’t exist**; now
  `msg.pqc.registerKemKey({ sender, publicKey, algorithmId:2 })` + `tx.signAndBroadcast([encoded],
  "auto", memo)`. Verified runnable. (`@qorechain/qoreseal` `fetchKemKey` `globalThis.fetch` default
  `fetch failed` in Node; used `@qorechain/sdk fetchKemKey` + `@qorechain/qoreseal seal`.)
- **Full sealed-quote → open → award round trip** (real): `createRequest`→`requestCount=2` id `2`;
  `@qorechain/qoreseal` `seal` `mode mlkem` `purpose sealtender-quote-v1` to registered `qor1tt48`
  (**envelope 1850 B**); `commitment=keccak256(envelope)`; `mldsa.keygen`+`mldsa.sign`;
  `commitmentMessage`; `submitQuote`→`quoteCount=1`; **offline `openSealed`+`sealKeysFromSeed`
  recovered==original**, `keccak256(recovered)==plaintextHash`; `openQuote`→`opened=1`
  `price=18450000` `openedCount=1`; `awardLowest`→**`awarded=1` `winner=0`**. Verified `getRequest`/
  `getQuote`. 
- **Real `pqcVerify`, not mocked** `pqcVerify` `0x…0a01`: real `mldsa.sign` `eth_call`→`true`;
  tampered→`false`; `submitQuote` requires it. **Honest:** Foundry `SealedTender.t.sol` **still
  `vm.mockCall(pqcVerify,…,true)`** unit test; `pqPubKey`2592/`pqSig`4627 there. **Local `mldsa.
  verify` quick check returned `false`**; app uses `mldsa.sign` + chain `pqcVerify`, not local
  `mldsa.verify`.

## Category & submission work (this session)

- **Chose Encrypted Apps** after mapping the brief: the app is a **sealed-bid RFQ** (the brief's
  **sealed-bid auction** example) and meets **ML-KEM-1024**, **registered recipient keys**,
  **ML-DSA binding**, and **client-side seal/open**. The requirement-by-requirement mapping, why not
  the other categories, special-award eligibility and honest gaps are in **`SUBMISSION.md`**.
- **Added `app/scripts/verify-submission.mjs`** (read-only; no wallet, key or `.env`): **24/24
  checks pass** on the live chain — request/quote state, **1850-byte** envelope,
  `keccak256(envelope)==commitment`, **2592-byte** ML-DSA-87 key, bidder-bound `commitmentMessage`,
  bidder `pqcKeyStatus` (`algorithmId 1`, 2592 B), registered `mlkem1024` recipient key (1568 B), and
  the client-side seal/open code path. The quote signature is verified at submit time and is not
  stored on chain.
- **Added `docs/AUDIT.md`** mapping `pqcVerify` (`0x…0a01`), `pqcKeyStatus` (`0x…0a02`) and the
  ML-KEM registry to what each protects, which tests cover it, and the limits. It is design
  evidence, **not** a QCAI report.
- **Found and fixed an app ABI bug:** `getRequest` returns a Solidity struct as **one tuple**; the
  flat ABI misdecoded it (viem `IntegerOutOfRangeError`). `app/src/lib/chain.ts` now declares the
  tuple and `app/src/App.tsx` reads named fields. `getQuote` is a flat multi-output and stays flat.
- **Corrected `pqcKeyStatus`:** precompile **`0x…0a02`**, returns
  **`(registered, algorithmId, pubkey)`**; the earlier `(keyHash, …, possessionProven)` note was
  wrong. `IQorePQC.sol` now matches the live ABI.
- **Still not done:** no QoreX-browser E2E; Foundry still mocks `pqcVerify`; no demo recording.

## Human

Rejected public-sector framing for private-company RFQs; set the deadline; asked for a runnable
repository; **supplies testnet address + secrets in `contracts/.env`/`app/.env` (never printed/
committed)**; **runs wallet-bound steps** (QoreX approvals etc.); instructed **no `.env` commit**;
and this session asked **which bounty category fits** and to continue. Human accepts/rejects each
step.

## Not done by AI / not claimed

- **No browser / QoreX end-to-end**; no **QoreX connect + `eth_sendTransaction`** smoke test in
  app; QoreX used only per documentation; **no `MsgCrossVMCall` app path**. 
- **No `sealtender-keys.json` committed**; app holds no decryption key; supplier ML-DSA in
  `localStorage`; `seedHex` secret. 
- **No demo recording** (earlier “not done recording the demo” still true). 
- **No mainnet**, no anonymity/ZK/fiat/escrow, no co-creator/co-opener; **no model identity**; no
  secrets. 
- `npx tsc` pre-existing viem noise; `vite build` passes. `@qorechain/qoreseal` app `sealToAddresses`
  not browser-verified. `app/scripts/open-evm-window.mjs` target caveat. `tsc`/chunk warnings
  non-blocking. 
- Cannot see images. Can't guarantee every QoreX version.

## Secrets

`PRIVATE_KEY`, `mnemonics`, `MNEMONIC`, `sealtender-keys.json` `seedHex`, wallet recovery phrase,
`localStorage` app key — **never printed / committed**; `contracts/.env`, `app/.env*`, `.gitignore`;
`.env` not committed; no model/identity claims.
