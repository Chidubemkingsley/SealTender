# Submission — QoreChain Build Before Q-Day

## Category: Encrypted Apps

SealTender is a **sealed-bid request for quotation**. A buyer publishes a request with a deadline
and a list of `qor1…` recipients. Suppliers seal their quote **in the browser** with **ML-KEM-1024**
to those recipients' **registered** QoreChain keys, sign the commitment with **ML-DSA-87**, and
submit the ciphertext. Only the buyer can open it after the deadline. This is the brief's
**sealed-bid auction** example, with procurement language.

**Why this category:** all four Encrypted Apps checks are implemented and were exercised on
`qorechain-diana` (EVM **9800**), not mocked. The contract is deployed at
`0x37b194a29EFAA116B89B0c7795Fc6D04bdb5A2F6`.

## Requirement checklist

| Requirement | How SealTender meets it | Evidence |
|---|---|---|
| **ML-KEM-1024 encryption** | `app/src/lib/crypto.ts` `sealQuote()` calls `@qorechain/qoreseal` `sealToAddresses({ mode: "mlkem", purpose: "sealtender-quote-v1", recipients })`. The envelope is opaque `bytes` stored on chain; the app has no decryption key. | `getEnvelope(2,0)` is **1850 bytes**; `keccak256(envelope) == commitment`; `getQuote(2,0)` records `envelopeLength=1850`. `@qorechain/qoreseal@0.1.0`, `@qorechain/pqc@0.2.3`. |
| **Registered recipient keys** | `app/scripts/register-kem.mjs` registers a recipient's ML-KEM key with `MsgRegisterKEMKey` (`algorithmId 2`, `mlkem1024`, 1568-byte key). `sealToAddresses` resolves each `qor1…` recipient through the on-chain registry (`fetchKemKey`). The request stores the recipient list on chain. | Real registrations: `qor1tt48…` tx `B44B6BAD…D3E97`, `qor1vgw6…` tx `CBD74002…6B199`. REST `GET /qorechain/pqc/v1/kem/<qor1>` returns `found:true`, `algorithm_id:2`, `mlkem1024`. `getRequest(2).recipients` is on chain. |
| **ML-DSA key binding** | (1) **Encryption layer:** the KEM key is registered by a **hybrid-signed** native transaction — secp256k1 plus ML-DSA-87, checked against the account's registered ML-DSA-87 key — so the KEM key is bound to the account identity, not an arbitrary key. (2) **Quote layer:** each quote commitment is signed with ML-DSA-87 over `abi.encode(address(this), block.chainid, id, commitment, msg.sender)` and verified on chain by `pqcVerify` (`0x…0a01`); the signed bytes include the bidder address, so a signature cannot be replayed from another wallet. | `SealedTender.sol` `commitmentMessage()` + `submitQuote()`; live `pqcVerify` returns `true` for a real `mldsa.sign` and `false` for tampered bytes. `pqcKeyStatus` (`0x…0a02`) for `0x5AeA…BF37` returns `registered=true`, `algorithmId=1`, **2592-byte** ML-DSA-87 public key. |
| **Client-side encryption and decryption** | Sealing and opening happen in the browser: `sealQuote()` and `openQuote()` in `app/src/lib/crypto.ts`; `openQuote()` uses `sealKeysFromSeed` and the local `sealtender-keys.json` seed. There is no backend and no server-side key. The app never sends the seed or the plaintext to a server. | `app/src/App.tsx` supplier seal / buyer open screens; live round trip: offline `openSealed` recovered **exactly** the original plaintext and `keccak256(recovered) == plaintextHash`; `openQuote` recorded `price=18450000`, `openedCount=1`; `awardLowest` recorded `awarded=1`, `winner=0`. |

## On-chain evidence

Chain `qorechain-diana`, EVM **9800**, RPC `https://evm-testnet.qore.host`, REST
`https://api-testnet.qore.host`:

- `SealedTender` `0x37b194a29EFAA116B89B0c7795Fc6D04bdb5A2F6`; `requestCount()` = **2**.
- Request **2**: `quoteCount=1`, `openedCount=1`, `awarded=1`, `winner=0`.
- Quote **0**: `bidder=0x5AeA…BF37`, `commitment=0x…`, `envelopeLength=1850`, `price=18450000`,
  `plaintextHash=0x…`, `opened=true`.
- KEM registry: `qor1tt486ansquwl8v4xtw9erdet46gdh0ehgjaaqt` and
  `qor1vgw6ykve6pmryuvtypx6w6pwe2a7zn8whfww26` → `found:true`, `algorithm_id:2`, `mlkem1024`.
- `pqcVerify` `0x…0a01`: real signature → `true`; tampered message → `false`.
- `pqcKeyStatus` `0x…0a02`: `0x5AeA…BF37` → `registered=true`, `algorithmId=1`, 2592-byte key.

Rerun the read-only checks (no wallet, no `.env`, no key):

```sh
cd app && node scripts/verify-submission.mjs
```

Manual equivalent:

```sh
C=0x37b194a29EFAA116B89B0c7795Fc6D04bdb5A2F6
RPC=https://evm-testnet.qore.host
REST=https://api-testnet.qore.host

cast call $C "requestCount()(uint256)" --rpc-url $RPC                 # 2
cast call $C "getRequest(uint256)" 2 --rpc-url $RPC
cast call $C "getQuote(uint256,uint32)" 2 0 --rpc-url $RPC
cast call $C "getEnvelope(uint256,uint32)" 2 0 --rpc-url $RPC
cast call $C "getPqPublicKey(uint256,uint32)" 2 0 --rpc-url $RPC
cast call 0x0000000000000000000000000000000000000a02 \
  "pqcKeyStatus(address)(bool,uint8,bytes)" 0x5AeA7D7670071dF3b2a65B8B91B72BAe90dbBF37 --rpc-url $RPC
curl -s "$REST/qorechain/pqc/v1/kem/qor1tt486ansquwl8v4xtw9erdet46gdh0ehgjaaqt"
```

## Why not the other categories

| Category | Fit | Reason |
|---|---|---|
| **Encrypted Apps** | **Chosen** | Sealed-bid auction example; ML-KEM-1024, registered recipients, ML-DSA binding, client-side seal/open all present. |
| Quantum Pass | No | Requires `create-qorechain-dapp`; this repo was not scaffolded with it. QoreX connect is implemented but not browser-E2E verified here. |
| Post-Quantum dApp | Close, not chosen | Scoped EVM window, `pqcVerify`, and Foundry tests are present, but the required **two-stage QCAI audit** (`docs/audit/` PDFs + `docs/AUDIT.md` mapping Stage 1 findings) is not done. A project picks one category; Encrypted Apps is the exact fit. |
| Post-Quantum AI Agents | No | No autonomous agent, spending limits or smart-account rules. |
| Cross-VM | No | No EVM→Native call; the app uses the EVM lane and a native EVM window. |
| Protocol Builders | No | No rollup/sidechain, settlement batches, watchtower or ML-KEM data protection for a chain. |

## Special awards

- **Best AI-Native Build** — eligible; tick the AI-native option on the project form.
  `AI_USAGE.md` documents the workflow, the generated work, the human contribution and the honest
  gaps. It does **not** claim a model identity.
- **Top-Quality Awards** — eligible if the project passes the quality threshold and wins no other
  prize.
- **People's Choice** — eligible; voting is on mainnet QoreX, 6–15 December, 3 votes per wallet,
  at most 1 per project; team members cannot vote for their own project.
- **Regional Awards** — pick the country on the project form.
- **Q-Day Survivor** — not eligible now: registration closed 17 November and the drill ran
  18 November.
- **Quantum Campus** — only if every team member is a verified student.

## Honest gaps

- **No QoreX browser end-to-end test** in this environment: QoreX connect and
  `eth_sendTransaction` are implemented but were not exercised in a browser. The live round trip
  used raw `cast` plus a hybrid `MsgOpenEVMWindow`, not QoreX.
- The app's `sealToAddresses` path is not browser-verified; the Node path with
  `@qorechain/sdk` `fetchKemKey` + `@qorechain/qoreseal` `seal` was the proven combination.
- The Foundry unit test still mocks `pqcVerify`; the live testnet check is real. The unit test
  covers the contract's own logic, not the precompile.
- The quote's ML-DSA signing key is generated in the browser and is **separate** from the QoreX
  account's registered ML-DSA-87 key. The KEM layer is account-bound; the quote signature is bound
  to the bidder EVM address by the signed message. Stronger account-key binding via QoreX
  `signArbitrary` is a possible next step, not claimed.
- No threshold ML-KEM: the buyer holds the keys and can decrypt early. This is separation of duties
  plus a public record, not cryptographic prevention of peeking.
- No mainnet, no demo recording, no ZK/anonymity/fiat/escrow. `npx tsc` has pre-existing viem noise;
  `vite build` passes.
- No `.env`, `PRIVATE_KEY`, `MNEMONIC`, `sealtender-keys.json` seed, wallet phrase or key is
  committed.

## Files

- Contract: `contracts/src/SealedTender.sol`, `contracts/src/interfaces/IQorePQC.sol`,
  `contracts/test/SealedTender.t.sol`.
- App: `app/src/App.tsx`, `app/src/lib/crypto.ts`, `app/src/lib/wallet.ts`, `app/src/lib/chain.ts`.
- Scripts: `app/scripts/register-kem.mjs`, `app/scripts/open-evm-window.mjs`,
  `app/scripts/verify-submission.mjs`.
- Docs: `README.md`, `THREAT-MODEL.md`, `docs/AUDIT.md`, `AI_USAGE.md`, this file.
