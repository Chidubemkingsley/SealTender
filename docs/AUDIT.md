# PQC design audit notes

This is **design and evidence notes**, not a third-party audit and not a QCAI report. It maps where
SealTender touches QoreChain's post-quantum precompiles and registry, what each call protects, and
which tests cover it. See `SUBMISSION.md` for the Encrypted Apps requirement mapping.

## `pqcVerify` — `0x0000000000000000000000000000000000000a01`

- **Where:** `contracts/src/SealedTender.sol` `submitQuote()`.
- **Message:** `abi.encode(address(this), block.chainid, id, commitment, msg.sender)` from
  `commitmentMessage()`. The bidder address is inside the signed bytes.
- **What it protects:** the quote commitment is authentic and bound to the submitting EVM address;
  a signature cannot be replayed from another wallet, another chain, or another request.
- **Failure:** reverts `invalid post-quantum signature`.
- **Tests:** Foundry `testSubmitRejectsBadSignature` (mocked `false`) and `testMessageBindsBidder`;
  live testnet `eth_call` returns `true` for a real `@qorechain/pqc` `mldsa.sign` and `false` for
  tampered bytes.
- **Limit:** the Foundry unit test mocks the precompile; the live testnet check is separate. The
  signature is verified at submit time and is **not stored on chain**; only the public key is stored
  (`getPqPublicKey`).

## `pqcKeyStatus` — `0x0000000000000000000000000000000000000a02`

- **Where:** read-only; not called by `SealedTender`. `app/scripts/verify-submission.mjs` reads it
  for the bidder, and `contracts/src/interfaces/IQorePQC.sol` documents the ABI.
- **Returns:** `(bool registered, uint8 algorithmId, bytes pubkey)`.
- **What it protects:** evidence that the bidder account has a registered ML-DSA-87 key
  (`algorithmId 1`, 2592-byte key on the current testnet). The KEM key registration is a
  hybrid-signed native transaction checked against that account key, so the encryption key is bound
  to the account identity.
- **Live check:** `0x5AeA7D7670071dF3b2a65B8B91B72BAe90dbBF37` → `registered=true`,
  `algorithmId=1`, 2592-byte public key.
- **Limit:** the app's quote-signing ML-DSA key is generated in the browser and is **separate** from
  the account's registered key. The quote signature is bound to the bidder address by the signed
  message; the KEM layer is account-bound. Stronger account-key binding via QoreX `signArbitrary`
  is a possible next step, not claimed.

## ML-KEM registry

- **Registration:** `app/scripts/register-kem.mjs` sends `MsgRegisterKEMKey`
  (`/qorechain.pqc.v1.MsgRegisterKEMKey`) with `algorithmId 2` (`mlkem1024`) and a 1568-byte public
  key. The transaction is hybrid-signed (secp256k1 + ML-DSA-87).
- **Use:** `app/src/lib/crypto.ts` `sealQuote()` calls `@qorechain/qoreseal` `sealToAddresses`,
  which resolves each `qor1…` recipient through the registry (`fetchKemKey`) and seals with
  ML-KEM-1024.
- **What it protects:** a quote can only be sealed to a key the chain says belongs to that
  recipient; an unregistered recipient makes sealing fail.
- **Evidence:** `qor1tt486ansquwl8v4xtw9erdet46gdh0ehgjaaqt` and
  `qor1vgw6ykve6pmryuvtypx6w6pwe2a7zn8whfww26` → REST `found:true`, `algorithm_id:2`,
  `mlkem1024`, 1568-byte key; tx hashes in `README.md`.
- **Limit:** `submitQuote` does not verify the envelope's recipient list on chain (the envelope is
  opaque). A supplier can submit an envelope sealed to the wrong key; it simply will not open, and
  the buyer sees that at open time. There is no KEM registry precompile to check this cheaply.

## Tests and checks

| Check | Covers |
|---|---|
| `contracts/test/SealedTender.t.sol` (9 tests) | create, submit, tampered envelope, bad signature, deadline, creator-only open, cheapest award, bidder-bound message |
| `app/scripts/verify-submission.mjs` (24 checks) | live request/quote state, 1850-byte envelope, `keccak256(envelope)==commitment`, 2592-byte ML-DSA key, bidder-bound `commitmentMessage`, bidder `pqcKeyStatus`, registered `mlkem1024` recipient key (1568 B), client-side seal/open code path |
| Live testnet round trip | real `createRequest` → `submitQuote` → `openQuote` → `awardLowest`; offline `openSealed` recovered the original; `pqcVerify` true/false |
| `forge test` | 9/9 pass; `pqcVerify` mocked in the unit test only |

## Not claimed

- No two-stage QCAI audit and no `docs/audit/` PDFs; this note is not a substitute.
- No automated QoreX-browser E2E harness; the QoreX flow is the manual browser check.
- No threshold ML-KEM; the buyer holds the keys and can decrypt early.
- No mainnet, no third-party security review, no model identity.
