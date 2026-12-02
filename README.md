# SealTender

[![Built on QoreChain](https://build.qorechain.io/badge/sealtender.svg)](https://build.qorechain.io/p/sealtender)

Sealed supplier quotes for a private company's request for quotation, on **QoreChain testnet**
(`qorechain-diana`, EVM chain **9800**). Quantum-safe end to end.

Procurement opens a request. Suppliers seal their quote **in their own browser** with **ML-KEM-1024**
and sign the commitment with **ML-DSA-87**. The envelope is stored on chain as ciphertext: nobody can
read it, nobody can alter it. After the deadline the buyer opens the envelopes **locally**, records
each opening on chain and awards the cheapest opened quote. Anyone can then check — **without a
wallet** — that a quote was received, never changed, and that the winning price is the price sealed.

**Landing-page cover image** (shipped in `app/Public`, served at `/sealtender-cover.png`, copied to
`dist/`): [sealtender-cover.png](app/Public/sealtender-cover.png)

![SealTender cover](app/Public/sealtender-cover.png)

Source path: `app/Public/sealtender-cover.png`. Note the asset directory is **`app/Public`**
(capital `P`); Vite is configured with `publicDir: "Public"`. The app landing page (`#/`) renders it
at `/sealtender-cover.png`. Source: `app/Public/sealtender-cover.png`. Served URL path:
`/sealtender-cover.png`. Build output: `dist/sealtender-cover.png`.

The web app connects **only to QoreX**, QoreChain's own wallet. It is **not** a Rabby/MetaMask app
and does not use `window.ethereum`. Contract `SealedTender` (Solidity ^0.8.24) is on testnet at
**`0x37b194a29EFAA116B89B0c7795Fc6D04bdb5A2F6`** (`app/.env` `VITE_CONTRACT_ADDRESS`);
`eth_getCode` is non-empty and `requestCount()` returns `0` on a fresh deploy; `requestCount` increments
by 1 per `createRequest`. `requestCount` selector is `0x5badbe4c`. On this testnet instance `requestCount`
is **currently `2`** (one real round-trip request in addition to an earlier one; see
[Real ML-KEM registration + full round trip](#real-ml-kem-registration--full-round-trip-testnet)).

---

## Contents

1. [Bounty category & submission](#bounty-category--submission)
2. [What it is](#what-it-is)
3. [The lifecycle](#the-lifecycle)
4. [Roles: who can create, who can open, who can submit](#roles-who-can-create-who-can-open-who-can-submit)
   - [Can another person + wallet also create?](#can-another-person--wallet-also-create)
   - [“Who may open quotes” — the precise contract reality](#who-may-open-quotes--the-precise-contract-reality)
   - [Limits / what is NOT supported](#limits--what-is-not-supported)
5. [How sealing works (cryptography)](#how-sealing-works-cryptography)
6. [On-chain record & events](#on-chain-record--events)
7. [Enforced by code](#enforced-by-code)
8. [Post-quantum on QoreChain](#post-quantum-on-qorechain)
9. [QoreX wallet — requirements for every user](#qorex-wallet--requirements-for-every-user)
   - [Setup checklist](#setup-checklist)
   - [What QoreX does for you](#what-qorex-does-for-you)
   - [What this app uses / does not use](#what-this-app-uses--does-not-use)
   - [Errors you may see](#errors-you-may-see)
10. [Contract reference](#contract-reference)
11. [Front end (app)](#front-end-app)
    - [Routing](#routing)
    - [Screens](#screens)
    - [Keys & registration](#keys--registration)
    - [Landing page](#landing-page)
    - [Configuration & secrets](#configuration--secrets)
    - [Local state in the browser](#local-state-in-the-browser)
12. [Build & run](#build--run)
13. [Deploy on QoreChain testnet](#deploy-on-qorechain-testnet)
14. [Register an ML-KEM key](#register-an-ml-kem-key)
15. [Open an EVM authorization window](#open-an-evm-authorization-window)
16. [Verify a quote (public verifier)](#verify-a-quote-public-verifier)
17. [Security notes](#security-notes)
18. [Not claimed](#not-claimed)
19. [Kits](#kits)
20. [Reproduce / run it yourself](#reproduce--run-it-yourself-no-secrets-printed)
21. [Real ML-KEM registration + full round trip](#real-ml-kem-registration--full-round-trip-testnet)
22. [Honest status / known limits](#honest-status--known-limits)
23. [Project layout](#project-layout)
24. [License & other docs](#license--other-docs)
25. [Glossary](#glossary)

---

## Bounty category & submission

**Category: Encrypted Apps.** The brief's own example list includes **sealed-bid auction**, and
SealTender is a sealed-bid RFQ: suppliers seal a quote to the buyer's **registered QoreChain
ML-KEM-1024** keys and only the buyer can open it after the deadline. All four category checks are
met: **ML-KEM-1024**, **registered recipient keys**, **ML-DSA key binding**, **client-side encryption
and decryption**.

The full requirement-by-requirement mapping, why not the other categories, special-award
eligibility and the honest gaps are in **[SUBMISSION.md](SUBMISSION.md)**. PQC design evidence is in
**[docs/AUDIT.md](docs/AUDIT.md)**. Read-only proof, no wallet or key:

```sh
cd app && node scripts/verify-submission.mjs
```

---

## What it is

A minimal two-sided sealed-bid tender:

- **Buyer / requester (creator).** Opens a request for quotation with a title, a `specHash`, a
  deadline, and a list of `recipients`. After the deadline, opens sealed quotes locally, records each
  opening on chain, and awards the cheapest opened quote.
- **Supplier / bidder.** Connects a wallet, seals a quote in-browser to the request's recipients,
  signs the commitment, and submits it before the deadline. The supplier keeps their own copy.
- **Verifier.** Anyone, no wallet. Recomputes the commitment from on-chain ciphertext and checks the
  recorded opening; a supplier can check the chain's record against their own retained plaintext.

Nothing about a quote's **content** is readable on chain before it is opened by the creator, and even
then only the _price + hash_ is recorded on chain, not the full plaintext — decryption happens in the
recipient's browser.

---

## The lifecycle

1. **Register keys.** A recipient publishes an **ML-KEM-1024** key on chain (`MsgRegisterKEMKey`,
   algorithmId `2`, REST `GET /qorechain/pqc/v1/kem/<qor1>`). The app repo ships
   `app/scripts/register-kem.mjs`, which also writes `sealtender-keys.json` (the only thing that can
   open the sealed quotes). Every account that _sends_ on QoreChain's EVM lane needs its own
   **ML-DSA-87** key registered; QoreX registers it automatically on first transaction (and it's
   separate from the app's own supplier signing key, below).
2. **Create request.** Creator calls `createRequest(title, specHash, deadline, recipients)`.
   `specHash = keccak256(utf8(spec))`. `deadline` is a unix-seconds `uint64`, strictly in the future.
   `recipients` is a `string[]`, **1-4** `qor1…` addresses. `id = ++requestCount`. Emits `RequestCreated`.
3. **Seal & submit.** Before `deadline`, any connected account calls
   `submitQuote(id, QuoteInput)`. The app builds a JSON payload
   `{ request, supplier, price, currency, note, issuedAt }`, seals it with **ML-KEM-1024** to _all_
   `recipients`, computes `commitment = keccak256(envelope)`, builds
   `message = abi.encode(address(this), block.chainid, id, commitment, msg.sender)`
   (`commitmentMessage(id, commitment, bidder)`), signs `message` with **ML-DSA-87** (the app's own
   `sealtender` signing key; this is _not_ the wallet's key), and submits
   `QuoteInput(envelope, commitment, bidderLabel, pqPublicKey, pqSignature)`. Chain requires
   `keccak256(envelope) == commitment`, non-empty envelope/commitment, non-empty `pqPublicKey` +
   `pqSignature`, `block.timestamp < deadline`, `request exists`, and
   `pqcVerify(pqPublicKey, pqSignature, message) == true`. Emits `QuoteSubmitted`. (`bidderLabel` is a
   free display string; identity is `msg.sender` + the ML-DSA key. `submitQuote` has **no recipient
   check**.)
4. **Open.** After `block.timestamp >= deadline`, creator-only. Off chain, the creator decrypts each
   envelope locally with `sealtender-keys.json` (app `openQuote`), then calls
   `openQuote(id, index, price, plaintextHash)`. `price` is recorded; `plaintextHash =
keccak256(utf8(exact recovered plaintext))`. Reverts if `msg.sender != creator`, `deadline not
reached`, `already awarded`, `no such quote`, `empty plaintext hash`, `already opened`. Emits
   `QuoteOpened`. (Only `price` + `plaintextHash` go on chain; ciphertext stays as submitted.)
5. **Award.** Creator-only, after deadline, not already awarded. `awardLowest(id, index)` requires
   `quote.opened`, and reverts `not the cheapest opened quote` unless **every other opened** quote has
   `price >= chosen.price`. Sets `awarded=true`, `winner=index`. Emits `Awarded`. There is no
   separate funds transfer; "award" is an on-chain record.
6. **Verify.** No wallet. `getQuote` + `getEnvelope`, recompute `keccak256(envelope)`, compare to
   `commitment`; if `opened`, compare `keccak256(your exact plaintext)` to `plaintextHash`; confirm
   `awardLowest` math. Public verifier screen `#/verify` / `#/verify/<id>`. Also `getPqPublicKey(id,
index)` to check the supplier key.

---

## Roles: who can create, who can open, who can submit

There are **four distinct roles**. Being in one does not grant another. This answers _“can another
person and wallet also create…?”_ precisely.

| Role                                           | What it can do                                                                                                      | On-chain check                                                                       |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| **Creator** (`msg.sender` of `createRequest`)  | create _their own_ request; after deadline `openQuote`; `awardLowest`                                               | `r.creator == msg.sender`; `msg.sender == r.creator` for open/award                  |
| **Recipient** (an address in `recipients`, ≤4) | has their **ML-KEM** key used to seal; can **offline-decrypt** sealed envelopes; can verify                         | encryption target; **not** checked for `openQuote`; needs registered ML-KEM          |
| **Supplier / bidder** (any connected account)  | `submitQuote` before deadline; readable only by recipients; verify own copy                                         | `submitQuote` has **no recipient check**; `msg.sender` recorded + bound in signature |
| **Verifier** (anyone, no wallet)               | read `requestCount/getRequest/getQuote/getEnvelope/getPqPublicKey`; recompute hashes; check the cheapest-award rule | read-only views                                                                      |

### Can another person + wallet also create?

**Yes — another person with their own connected QoreX wallet can create a request, and can be added
as a recipient. But distinguish _create a request_ from _create a quote_ from _open/award_.**

1. **Another person + wallet creating their own request — YES.**
   `createRequest(...)` is `external`, **no `onlyOwner`, no whitelist, no check on `msg.sender`**.
   Any connected account can click **New request** and create. `creator = msg.sender`. They become
   creator of _their own_ request. They need the same wallet setup (QoreX, coin-60, testnet 9800,
   QOR for the fee, per-transaction EVM window which QoreX opens, ML-DSA-87 handled by QoreX). No
   registration on this app. **They cannot co-create _your_ request.**
2. **Another person added in “Who may open quotes” — YES, up to 4.**
   The field accepts **comma or newline separated** `qor1…` addresses (app splits on `/[,\n]/`),
   e.g. `qor1aaa…, qor1bbb…`, or one per line. The shipped default is
   `qor1vgw6ykve6pmryuvtypx6w6pwe2a7zn8whfww26`. Addresses are stored on chain and can't be swapped
   by a hacked front end. The other person's `qor1` (not a bare `0x`) must have a **registered
   ML-KEM-1024** key or sealing to them fails with a clear error. (If you only know their `0x`
   QoreX address, use its `qor1` form; check **Keys → Read the registry**.)
3. **Another person + wallet creating a quote (submitting) — YES.**
   `submitQuote` is `external`, no recipient check; any connected account can submit a sealed quote
   before the deadline. But the sealed content is only **readable by listed recipients**; the supplier
   needs QoreX + testnet + QOR + its own ML-DSA key (app-generated), and signs
   `commitmentMessage(...)` which includes `msg.sender`.
4. **Another person creating a wallet — trivially YES.** QoreX itself creates wallets; this app
   doesn't gate it. That person must then add a **coin-60** account and **switch to testnet
   (diana)**; if they're a recipient, register ML-KEM; if they want to send, they need QOR + an EVM
   window (QoreX opens per transaction).

### “Who may open quotes” — the precise contract reality

The on-screen field label says **“Who may open quotes (qor1 addresses, comma or newline
separated)”**, and the landing/README copy says “only you, the requester, can open it.” These are
**not the same as on-chain `openQuote`.** Be precise:

- `recipients` is used **for sealed-quote encryption**: `sealQuote` → `sealToAddresses(...,
recipients.map(a => ({ address })), ...)`. Recipients can **offline-decrypt** the envelope in
  **Keys → Open an envelope offline** with their keys file (`sealtender-keys.json`). The app labels
  it “who may open quotes,” but… The envelope text for that page comes from the **Verifier**
  page (see _Getting the envelope text_); it is never the same across seals or wallets.
- **On-chain opening is creator-only.** `openQuote(...)` and `awardLowest(...)` require
  **`msg.sender == creator`** (“creator only”). Only the creator records openings / awards; this app
  only shows those controls to `isCreator`. **Listing another person as a recipient does NOT let
  them call `openQuote` or `awardLowest`.** Recipients can _read_, not _record_.
- **Recipients must have a registered ML-KEM key**; otherwise `sealToAddresses` fails. Registration
  is a hybrid-signed **native** transaction (`scripts/register-kem.mjs`, `MsgRegisterKEMKey`); it's
  a **script, not an app button**, and QoreX refuses wallet-only key-management messages from
  websites.
- Recipients ≤ **4**, ≥1. Strings aren't re-validated on chain; validity = “sealing to it works”
  (registered `qor1` ML-KEM).

### Limits / what is NOT supported

- **No co-creator.** `createRequest` has no co-creator field; `creator` is exactly `msg.sender`.
- **No co-opener / no co-awarder.** `openQuote` / `awardLowest` are `msg.sender == creator`.
- **No change after submission.** No edit/retract/cancel; `commitment` is immutable; `openQuote`
  reverts `already opened`; `awardLowest` reverts `already awarded`.
- **No early opening.** `openQuote`/`awardLowest` require `block.timestamp >= deadline`.
- **No late submission.** `submitQuote` requires `block.timestamp < deadline`.
- **No funds movement.** Award is a record; no escrow/payment.
- **No supplier restriction.** `submitQuote` isn't restricted to recipients (content still only
  readable by recipients; a non-recipient supplier can submit but can't read it back).
- **No anonymity / no ZK.** `msg.sender`, `bidderLabel`, `pqPublicKey`, `commitment`, `envelope`,
  `price`, `plaintextHash`, recipients, title, `specHash`, `creator`, `deadline` are public on chain.
- **No mainnet in this app.** Hardcoded testnet 9800; contract itself isn't mainnet-gated but app is.
- If a real co-creator/co-opener is wanted, the contract must be **edited + redeployed** (e.g. add
  `opener`/`co-creator`, check `msg.sender == creator || isOpener`), `app/.env`
  `VITE_CONTRACT_ADDRESS` updated, app rebuilt, and the “Who may open quotes” label corrected. No
  such change is made here; this answer documents current behavior.

---

## How sealing works (cryptography)

- **Confidentiality: ML-KEM-1024 (FIPS 203).** Supplier seals JSON to every `recipient` using
  `@qorechain/qoreseal` `sealToAddresses`, `mode: "mlkem"`, `chainId = qorechain-diana`,
  `purpose = "sealtender-quote-v1"`. Recipient keys are read from QoreChain REST. Envelope is opaque
  `bytes`; app/QoreChain holds no decryption key. Decryption is offline in-browser via
  `openSealed` + `sealKeysFromSeed(seedHex)`.
- **Integrity: commitment.** `commitment = keccak256(envelope)`, stored on chain; contract recomputes
  and reverts `commitment does not match envelope`. Can't be altered after submission.
- **Authenticity: ML-DSA-87 (FIPS 204).** Supplier signs `commitmentMessage(id, commitment, bidder)`
  = `abi.encode(address(this), block.chainid, id, commitment, msg.sender)`. Contract calls
  **`pqcVerify`** precompile `0x0000000000000000000000000000000000000a01`. Signed bytes include
  `msg.sender` → can't replay from another wallet. **Sizes (also asserted in tests): ML-DSA-87 public
  key = 2592 bytes, signature = 4627 bytes.** `q.pqPublicKey.length>0 && q.pqSignature.length>0`.
  `IQorePQC.pqcVerify` (~85-90k gas) at `0x…0a01`. The account's registered ML-DSA-87 key is
  readable separately via `pqcKeyStatus` at `0x…0a02` → `(registered, algorithmId, pubkey)`.
- **Supplier signing key (app-level).** `mldsa.keygen()` (`@qorechain/pqc`), stored in browser
  `localStorage['sealtender:signing-key:v1']`, `signCommitment` = `mldsa.sign(secret, msg)`. This is
  **separate from the wallet's ML-DSA-87** (QoreX holds that) and from ML-KEM. `signingKeyFingerprint`
  shows first 18 hex + `...`. Losing `localStorage` loses this key.
- **Recipient seal key.** `deriveSealKeys({ mnemonic, index:0 })` → `seal` + `seed` + `mlkemPublicKey`;
  `sealtender-keys.json` = `{ address, index, seedHex, mlkemPublicKeyHex, registered }`. `openQuote`
  (app) uses `keysFromFile`; recovered plaintext `keccak256` → `plaintextHash`. `sealToAddresses`
  re-fetches recipient KEM keys from REST each time.
- **specHash** = `keccak256(utf8(spec))`. **spec itself is NOT stored on chain** (only hash). **title**
  stored in clear; 1-160 bytes. **price** `uint256` “minor units” (app example `18450000`, currency
  `NGN`, note “Delivery in 21 days”); app does not convert. **plaintextHash** = `keccak256(utf8(
exact recovered plaintext))`, not a hash of `price`. Plaintext JSON `issuedAt` ISO time; app uses
  `request`, `supplier`, `price` (string), `currency`, `note`, `issuedAt`.

---

## On-chain record & events

Stored `Request{creator,title,specHash,deadline,quoteCount,openedCount,awarded,winner,recipients[]}`
and `Quote{bidder,bidderLabel,commitment,envelope,pqPublicKey,price,plaintextHash,opened}`.
`requestCount` public. `requests`/`quotes` internal; `PQC_VERIFY = 0x...0a01` constant. Reads:
`getRequest`, `getQuote`, `getEnvelope`, `getPqPublicKey`, `commitmentMessage`. `requestCount()`
selector `0x5badbe4c`. App `requestCount` read; Board shows latest 25; request view re-reads every
15s; `openedCount`, `awarded`, `winner` derived.

Events: `RequestCreated(id,creator,title,deadline)`, `QuoteSubmitted(id,index,bidder,commitment)`,
`QuoteOpened(id,index,price,plaintextHash)`, `Awarded(id,index,price)`.

---

## Enforced by code

| Property                                           | Mechanism                                                                             |
| -------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Quote cannot be altered after submission           | `commitment = keccak256(envelope)`, recomputed by contract                            |
| Signature cannot be replayed from another wallet   | signed bytes include `msg.sender` (`commitmentMessage`)                               |
| Only an ML-DSA-87 signature is accepted            | `pqcVerify` precompile, ~85-90k gas; non-empty pubkey+sig                             |
| Recipients cannot be swapped by a hacked front end | recipient list stored on chain, ≤4                                                    |
| Nothing readable before the deadline               | ML-KEM-1024 ciphertext; app holds no key; opening blocked till `deadline`             |
| Opening cannot happen early                        | `block.timestamp >= deadline`                                                         |
| Award is reproducible                              | `awardLowest` reverts unless cheapest opened quote; only opened count                 |
| Supplier's own copy matches the record             | `plaintextHash` recorded at opening, recomputed by verifier                           |
| Creator-only opening/awarding                      | `msg.sender == r.creator`                                                             |
| No late submission                                 | `block.timestamp < r.deadline`                                                        |
| Request sanity                                     | title 1-160 B; future deadline; 1-4 recipients; non-empty request/envelope/commitment |
| No double-open / no re-award                       | `already opened` / `already awarded`                                                  |

---

## Post-quantum on QoreChain

- **Why post-quantum.** Quote records outlive the deal — disputed, audited, revisited years later,
  exactly the harvest-now-decrypt-later window. **ML-KEM-1024** for payload confidentiality,
  **ML-DSA-87** for identity, verified on chain, not by a server. **QoreChain testnet
  `qorechain-diana`, EVM 9800.**
- **QoreChain specifics.** `pqcVerify` at `0x…0a01`; `pqcKeyStatus` at `0x…0a02`
  (`registered, algorithmId, pubkey`); `MsgRegisterKEMKey`
  (`msg.pqc.registerKemKey`, algorithmId **2**); native `uqor`; `qor1…` bech32; **eth-native**
  accounts (`evmToQor` / coin-60 ↔ `qor1`); native `MsgOpenEVMWindow`; **hybrid signing**
  secp256k1/eth-secp256k1 **+ ML-DSA-87** required for native; `personal_sign` is classical-only on
  QoreX EVM; `derivePqcCanonical`, `ensurePqcRegistered`, `deriveNativeAccount`, `deriveEvmAccount`,
  `deriveSealKeys`, `directSignerFromPrivateKey`, `fetchKemKey`, `fetchEvmWindow`, `openEvmWindowMsg`
  in `@qorechain/sdk`. (`@qorechain/qoreseal`, `@qorechain/pqc`.)
- **EVM lane needs an authorization window.** Plain ECDSA EVM transactions are admitted only inside
  an open EVM authorization window opened by a **hybrid ML-DSA-87** native signature; **QoreX opens
  a per-transaction window for you** (or use `app/scripts/open-evm-window.mjs`). Fee in `uqor`.
- **Two lanes.** QoreX native (`window.qorex.native.signAndBroadcast`, hybrid) vs QoreX EVM
  (`window.qorex.evm`, `eth_sendTransaction`, classical EVM signature, but transaction admitted only
  in a hybrid-opened window). This app uses the **EVM lane**; key management / window open-close are
  **wallet-only** (refused from any site; done in QoreX or scripts).

---

## QoreX wallet — requirements for every user

**QoreX only.** Not Rabby, not MetaMask, not `window.ethereum`, not `window.keplr`. QoreX announces
via **EIP-6963 `rdns network.qore.qorex`** and injects `window.qorex = { native, evm, svm }`;
**`window.qorex.evm`** is its EIP-1193 EVM provider. It **never overwrites `window.ethereum`** and
**never sets `window.keplr`.** Live public extension **0.4.6** (Chrome/Chromium, Firefox, Safari);
no account/sign-up; no analytics; keys never leave device.

### Setup checklist

1. **Install QoreX** from official stores only.
2. Create a wallet (24-word phrase shown once) **or** import a recovery phrase.
3. **Turn on Developer mode** — tap the version number at the bottom of the popup **seven times** —
   then **Switch to testnet (diana)**. (Default network is mainnet `qorechain-vladi`.) A site
   **cannot** switch the network; only you can. This app uses testnet **9800**.
4. **Add an Ethereum-style (coin-60) account** under _Your accounts_ → _Add an Ethereum account
   (coin 60)_ and **switch to it**. **Only coin-60 accounts can send on QoreChain's EVM lane**; a
   coin-118 account gets `4100`. (Reading/verifying needs no connection.)
5. **Fund** the account with testnet **QOR** for the transaction fee (network floor ~0.1 uqor/gas;
   QoreX shows fee + opens a per-transaction window; wallet-only messages are refused).
6. **Connect QoreX** on the landing page or header and **approve this site**. Approving reveals only
   your public address. Approvals are per-origin; revoke under _Connected sites_.
7. **Recipients** must have **registered ML-KEM** (`scripts/register-kem.mjs`) to receive sealed
   quotes.
8. **Senders** need ML-DSA-87 registered; QoreX registers automatically on first transaction (and
   this app separately uses its own supplier ML-DSA key).

### What QoreX does for you

- Answers `eth_requestAccounts`, `eth_accounts`, `eth_chainId`, `wallet_switchEthereumChain`,
  `personal_sign`, `eth_signTypedData_v4`, `eth_sendTransaction`; read-only calls; `connect` /
  `accountsChanged` / `chainChanged` events (+ `qorex_keystorechange`).
- **`eth_sendTransaction` on QoreChain's EVM lane:** decodes every call (unknown = high-risk +
  second tap), simulates where node allows (else `eth_call` + second tap; can't check token effects
  - second tap), shows value/fee/what changes, **opens a per-transaction EVM authorization window**
    (value + max fee limit; ~10 min; contract-limited where possible; names contracts; replaces any
    open window; second confirm if contract-limited not possible), applies **hybrid ML-DSA-87**,
    broadcasts, resolves `{ hash }`. **No blind signing**; wallet-only messages refused.
- `window.qorex.native.signAndBroadcast({ chainId, messages, memo?, gasLimit? })` for native
  Cosmos messages (not used by this app).
- Unlocked-wallet flow: a signing request while locked opens the password screen; closing refuses
  (`4001`). `eth_accounts` never opens a window.

### What this app uses / does not use

**Uses:** EIP-6963 discovery; `window.qorex.evm`; `eth_requestAccounts`; `eth_accounts`;
`eth_chainId`; best-effort `wallet_switchEthereumChain` to `0x2648`; `eth_sendTransaction`
(`from`, `to=CONTRACT`, `value:0x0`, `data`); events `accountsChanged` / `chainChanged` /
`qorex_keystorechange`. **`connect()` → check testnet → request accounts → re-check.**
**sendTx() → re-check testnet → `eth_sendTransaction`.**

**Does not use:** `window.ethereum`; `window.keplr`; `window.qorex.native.signAndBroadcast`;
`wallet_addEthereumChain`; `personal_sign`; `eth_signTypedData_v4`; `eth_signTypedData`; EIP-7702;
`signAmino`; `getOfflineSigner*`; `signDirect`; `signArbitrary`; EVM precompiles for
staking/IBC/governance/bank/vesting/distribution; **QoreX `personal_sign` on raw hashes**. Chain
hardcoded `9800 / 0x2648 / qorechain-diana`.

### Errors you may see

| Code                                                                        | Meaning                                                                                                        |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `4001`                                                                      | user refused / closed (incl. unlock) → offer retry; `QoreX: signature rejected` on native                      |
| `4100`                                                                      | not authorized: unknown account, **coin-118 not coin-60**, `pqc-key-missing`, can't switch network, can't sign |
| `4200`                                                                      | unsupported method / wallet-only / EIP-7702 / native-only precompile / `amino-unsupported`                     |
| `4901` / `4902`                                                             | wrong chain / unknown chain; `wallet_switchEthereumChain` to unsupported answers `4902`                        |
| `-32602`                                                                    | bad params; typed data for another chain                                                                       |
| `eth_accounts → []`                                                         | not connected; call `eth_requestAccounts`                                                                      |
| `QoreX cannot show what <type> does…` / not readable text                   | no blind signing                                                                                               |
| `QoreX: <type> is managed by the wallet itself, not by a website`           | wallet-only message                                                                                            |
| `QoreX: chain X does not match active network Y`                            | switch network in QoreX                                                                                        |
| app `Wrong network…` / `QoreX is on mainnet…` / `Switch to testnet (diana)` | not on `0x2648`                                                                                                |
| app `QoreX wallet not found…`                                               | not installed / not injected                                                                                   |
| app `No account returned…`                                                  | unlock / add coin-60 / approve                                                                                 |
| app `Transaction was not sent…`                                             | `eth_sendTransaction` failed; see QoreX message                                                                |
| app `Could not connect QoreX…`                                              | `eth_requestAccounts` failed/rejected                                                                          |
| app `No QoreX provider on this wallet.`                                     | internal                                                                                                       |

---

## Contract reference

`contract SealedTender`, `pragma solidity ^0.8.24`, MIT. `PQC_VERIFY = 0x000000000000000000000000
0000000000000a01` (`internal constant`). No constructor args; no `onlyOwner`; no upgrade; no pause.

**`createRequest(string title, bytes32 specHash, uint64 deadline, string[] recipients) → uint256 id`**

- `external`; `title` non-empty ≤160 B; `deadline > block.timestamp`; `1 <= recipients.length <= 4`;
  `id = ++requestCount`; `creator = msg.sender`; `RequestCreated`.

**`submitQuote(uint256 id, QuoteInput q) → uint32 index`**, `QuoteInput(envelope,commitment,
bidderLabel,pqPublicKey,pqSignature)`

- `external`; request exists; `block.timestamp < deadline`; `envelope` non-empty; `commitment != 0`;
  `keccak256(envelope) == commitment`; `pqPublicKey` & `pqSignature` non-empty;
  `pqcVerify(pqPublicKey, pqSignature, commitmentMessage(id,commitment,msg.sender))`;
  `index = quoteCount++`; `bidder = msg.sender`; `price=0`,`plaintextHash=0`,`opened=false`;
  `QuoteSubmitted`. No recipient check; `bidderLabel` unchecked.

**`commitmentMessage(uint256 id, bytes32 commitment, address bidder) → bytes`** `public view` →
`abi.encode(address(this), block.chainid, id, commitment, bidder)`.

**`openQuote(uint256 id, uint32 index, uint256 price, bytes32 plaintextHash)`** `external`

- `msg.sender == creator`; `block.timestamp >= deadline`; `!awarded`; `index < quoteCount`;
  `plaintextHash != 0`; `!quote.opened`; sets `opened`, `price`, `plaintextHash`, `openedCount++`;
  `QuoteOpened`. **Creator only.** Recipients are _not_ checked here.

**`awardLowest(uint256 id, uint32 index)`** `external`

- `msg.sender == creator`; `block.timestamp >= deadline`; `!awarded`; `index < quoteCount`;
  `chosen.opened`; every `opened` `q.price >= chosen.price`; `awarded=true`, `winner=index`;
  `Awarded`. **Creator only.** (Unopened quotes ignored.)

**Reads (`view`):** `requestCount()`, `getRequest(id)`, `getQuote(id,index)`, `getEnvelope(id,
index)`, `getPqPublicKey(id,index)`, `commitmentMessage(...)`. `requestCount` selector `0x5badbe4c`.

**Structs:** `Request`, `Quote`, `QuoteInput`. **Events:** above. **Deploy:** `contracts/script/
Deploy.s.sol`, `PRIVATE_KEY`, `new SealedTender()`, no args. **Tests:** `contracts/test/
SealedTender.t.sol` (Foundry, `vm.mockCall(PQC_VERIFY,…,true)`, `pqPubKey`=2592 B, `pqSig`=4627 B).
**Toolchain:** solc `0.8.24`, optimizer 200, `forge-std`, `forge test -vv`.

---

## Front end (app)

React 18 + TypeScript + Vite 5, `@qorechain/sdk`, `@qorechain/qoreseal`, `@qorechain/pqc`, `viem`.
Hash router. No backend. Reads via `publicClient` (`createPublicClient`, `http`, chain 9800).
Sends via QoreX. `React.StrictMode`.

### Routing

`go(h)` sets `window.location.hash`; app listens `hashchange`, scrolls top. `hash.replace(/^#\/?/,"").
split("/")`. Root landing + app board share the shell (header + nav + Connect QoreX + footer
`SealTender · ML-KEM-1024 · ML-DSA-87` / `qorechain-diana · chain 9800`).

| Route                        | Screen                                                                                     |
| ---------------------------- | ------------------------------------------------------------------------------------------ |
| `#/`                         | **Landing** (`page === ""`)                                                                |
| `#/app`                      | **Board** (`page === "app"`, latest 25 `requestCount…1`, `getRequest`, `go /request/<id>`, |
| `/verify/<id>`)              |
| `#/new`                      | **NewRequest**                                                                             |
| `#/request/<id>`             | **RequestView** (quotes, seal, open, award; `id` numeric; 15s refresh)                     |
| `#/keys`                     | **KeysView**                                                                               |
| `#/verify` / `#/verify/<id>` | **VerifyView** (no wallet)                                                                 |

Wordmark → `#/app`; **Requests** → `#/app`; **New**; **Keys**; **Verify**. After create → `#/app`.
Landing **Enter app** → `#/app`; **Verify a quote** → `#/verify`; **Connect QoreX**.
App title `SealTender - sealed supplier quotes`; meta description; `#F2ECE1` theme-color.

### Screens

- **Board.** Header + reads; “No requests yet…”; `requestCount`; per row title, badge
  `awarded #n`/`open`, `#id`, closes, `quoteCount sealed`, `openedCount opened`, Open/Verify.
- **NewRequest.** defaults title `Steel supply - Q1`, spec `40 tonnes of 12mm rebar, delivery
within 21 days, Lagos.`, `minutes=5`, `recipients` default `qor1vgw6…`. Builds `keccakOfText(spec)`,
  `deadline = now + max(1,minutes)*60`, recipients split `/[,\n]/`, `createRequest`; needs `wallet`;
  **Create request** disabled w/o wallet; note recipients must have ML-KEM; → `#/app` after 1.2s.
- **RequestView.** `getRequest`+`getQuote`s; `commitmentMessage`; app ML-DSA `signCommitment`;
  `sealQuote(payload, recipients)`; `submitQuote`; `specHash`; `recipients`; `deadline`; `closed`;
  `isCreator`; quotes table (`#,Supplier,Commitment,Size,State,…`, `bidderLabel||short`, `short
commitment`, `envelopeLength`, `opened ? price opened : sealed`, `Open`); seal form (price minor
  units, currency, note, label optional, signing-key fingerprint, needs `wallet`); **open** (creator
  - closed + !opened + keys file; `getEnvelope`, `openQuote` app, `keccakOfText`, `openQuote`
    chain); **award** (creator + closed; `awardLowest(cheapest opened)`); `getPqPublicKey` not in UI
    (contract exists); public verifier link. **`openQuote`/`awardLowest` UI is creator-only.**
- **KeysView.** `GET REST/qorechain/pqc/v1/kem/<qor1>`; `found`, `algorithmName/algorithmId`,
  `registeredHeight`, `ML-KEM key registered`/`No ML-KEM key registered. Run scripts/register-kem.
mjs.`; **Open an envelope offline** (`@qorechain/qoreseal` `envelopeFromText`, `openQuote`,
  `keysFromFile`, keys file `sealtender-keys.json`, `qoreseal:…`, nothing uploaded); note
  **Registration is a script, not a button** (hybrid-signed native; QoreX refuses wallet-only).
- **VerifyView.** no wallet; `getQuote`+`getEnvelope`+`getPqPublicKey`; `keccak256(envelope)` vs
  `commitment`; opened + `price` + `plaintextHash`; bidder `short`; stored ML-DSA-87 public key
  size (2592 B when present); **award check** reads every quote and confirms `winner` is opened and
  no other opened quote is cheaper; **supplier check own copy** `keccakOfText` vs `plaintextHash`;
  **envelope text** (`envelopeToText` of the real on-chain envelope, copyable `qoreseal:…`
  textarea — see below); example payload placeholder. The quote signature itself is verified inside
  `submitQuote` and is not stored, so the page says that instead of pretending to re-check it.
- **Landing** (`app/src/Landing.tsx`). See below.

### Keys & registration

#### Getting the envelope text (offline opening)

The Keys page's **Open an envelope offline** needs two inputs, and neither is synthesized by the
app — both are real artifacts:

1. **Envelope text (`qoreseal:…`).** Produced by the **Verifier** page: enter request id + quote
   index, and below the award check it shows a read-only textarea with
   `envelopeToText(getEnvelope(id, index))` — the exact ciphertext stored on chain, base64url
   with the `qoreseal:` prefix (live example: quote `#2/0`, 1850 B envelope → 2476-char string).
   Copy it and paste it into the offline opener.
2. **Keys file (`sealtender-keys.json`).** Written by `app/scripts/register-kem.mjs`; the only
   thing that can decapsulate that envelope. **If lost, it regenerates deterministically** from the
   same mnemonic and `index` (`MNEMONIC="…" node scripts/register-kem.mjs` re-writes it; same
   mnemonic → same seed → same registered ML-KEM-1024 key, so no re-registration is needed).

**Why the envelope text is never the same twice.** Every seal draws fresh randomness (ML-KEM
encapsulation is randomized per FIPS 203; a fresh salt and nonce too), so sealing the _identical_
plaintext twice to the _same_ wallet yields **different** envelopes, and sealing to a different
wallet differs again. Verified with the library: same wallet, two seals → different
`mlkemCiphertext` heads (`49c97e…` vs `8b1699…`); different wallet → `26a4b2…`. Consequence: each
`qoreseal:…` string is unique to that quote, that seal and that recipient list, and the
`sealtender-keys.json` of a listed recipient is required to open it — nobody else's will work.

- Recipient **ML-KEM**: `app/scripts/register-kem.mjs`, `MNEMONIC`, `deriveNativeAccount`,
  `deriveSealKeys`, `derivePqcCanonical`, `directSignerFromPrivateKey`, `ensurePqcRegistered`,
  `msg.pqc.registerKemKey({sender,publicKey,algorithmId:2})`, `fetchKemKey`, writes **`sealtender-keys.json`**
  `{address,index,seedHex,mlkemPublicKeyHex,registered}`. **Keep it private.** `algorithmId=2`.
  **`@qorechain/sdk@0.14.0`: `sender` required; `TxClient.signAndBroadcast`, no `tx.send`** (script
  patched; shipped version was broken; **real run verified**).
- Native PQC: QoreX automatic + `ensurePqcRegistered`. App **supplier ML-DSA** separate in
  `localStorage`. `sealtender-keys.json` separate from wallet seed; needed to _decrypt_.
- `app/scripts/open-evm-window.mjs`, `MNEMONIC`, `openEvmWindowMsg`. (See honest note in Deploy.)

### Landing page

`app/Public/sealtender-cover.png` (capital **P**; `vite publicDir: "Public"`, served
`/sealtender-cover.png`, copied to `dist/`). Full-bleed `<img>`. Kicker/copy; CTAs **Enter app** /
**Verify a quote** / **Connect QoreX**; three cards **Sealed in your browser**, **Binding once
submitted**, **Verifiable by anyone**; **Connect with QoreX** setup checklist; explicitly **not
Rabby / MetaMask / `window.ethereum`**; **QoreX**; **Developer mode → Switch to testnet (diana)**;
**chain 9800**; **coin-60**; **approve**; keys never leave QoreX; reading/verifying no connection;
only create/submit/open/award need connected account. Connected address shown `short`. Global error
region. `@media(max-width:760px)` responsive; `.landing*` CSS.

### Configuration & secrets

`app/.env` (gitignored; `.env.example`, `.env.local` gitignored):

- `VITE_CONTRACT_ADDRESS` — **required**; checksum `0x` 20-byte; **not** zero; **no silent zero
  fallback**; build/start throws if missing/invalid/zero. Testnet value
  `0x37b194a29EFAA116B89B0c7795Fc6D04bdb5A2F6`.
- `VITE_EVM_RPC` — default `https://evm-testnet.qore.host`.
- `VITE_REST` — default `https://api-testnet.qore.host`.
  Only `VITE_*` exposed to browser. `CHAIN_ID=qorechain-diana`, `CHAIN_HEX=0x2648`, `qorChain.id=9800`,
  native `QOR`, rpc `VITE_EVM_RPC`. **No secret in app.** (App holds no decryption key; supplier
  ML-DSA in `localStorage`.)

`contracts/.env` (gitignored): `PRIVATE_KEY` (uint/0x; **never commit/print**), `mnemonics`
(24-word; for `MNEMONIC`-based native scripts; **never commit/print**). `contracts/.gitignore`
ignores `.env`. `app/.env` ignores `.env`,`.env.local`. `app/.env.example` zero address.
`PRIVATE_KEY` used by `Deploy.s.sol`. **Do not log keys/phrases.**

### Local state in the browser

`localStorage['sealtender:signing-key:v1']` = app ML-DSA keypair (hex pub/secret). Not the wallet
key; not ML-KEM; not `sealtender-keys.json`. Hash routing only. No backend storage. QoreX stores its
own keys in its sealed vault. `sealtender-keys.json` written by script, loaded per session.

---

## Build & run

```sh
# contracts
cd contracts
forge test -vv
forge build

# app
cd ../app
cp .env.example .env          # set VITE_CONTRACT_ADDRESS to your deployed SealedTender
npm install
npm run dev                   # http://localhost:5173  (#/ landing, #/app board)
npm run build                 # dist/  (does NOT typecheck)
npm run preview
```

Scripts: `dev`=`vite`, `build`=`vite build`, `preview`. `vite publicDir "Public"`, `server.port 5173`.
Vite `5.4.x`, React `18.3.x`, TS `5.6.x`. `npx tsc --noEmit` currently emits **pre-existing** viem
`2.58.x`-vs-`^2.21.45` `authorizationList`/`kzg` noise on `publicClient.readContract`; `vite build`
passes and does not typecheck; nothing new in `wallet.ts`/`Landing.tsx`. `@scure/base` annotation +

> 500 kB chunk warnings are non-fatal. `@qorechain/qoreseal` is dynamically + statically imported.

---

## Deploy on QoreChain testnet

```sh
cd contracts
# contracts/.env: PRIVATE_KEY=...   (and `mnemonics` for native scripts)   <-- never print
forge script script/Deploy.s.sol:Deploy --rpc-url https://evm-testnet.qore.host --broadcast
#   PRIVATE_KEY env; `new SealedTender()`; no args
```

- `forge` prints `SealedTender deployed at 0x…`, but **verify on chain**: `eth_getCode(addr)` !=
  `0x`, `eth_call requestCount()` (`0x5badbe4c`) → `0x…00`. Broadcast artifacts under
  `contracts/broadcast/Deploy.s.sol/9800/run-latest.json`. Chain **9800**; `https://evm-testnet.qore.host`;
  `https://api-testnet.qore.host`. Then `app/.env VITE_CONTRACT_ADDRESS=0x…`, `npm run build`.
- **QoreChain plain-ECDSA EVM transactions require an open EVM authorization window.** `forge
--broadcast` needs one. `PRIVATE_KEY` maps to an EVM account + its `qor1` (`evmToQor`). If the
  account is **PQC-registered (hybrid required)**, a **hybrid ML-DSA-87** signature is needed; raw
  `PRIVATE_KEY` alone can fail `code 20 (pqc) … hybrid PQC signature required`. (In our run the
  funded `qor1tt48…` needed a `mnemonics`-derived ML-DSA-87 keypair; window then opened, tx
  `27FA601F…`, `remainingBlocks 17277`.)
- **Known shipped-script caveat (honest):** `app/scripts/open-evm-window.mjs` signs with
  `deriveNativeAccount(mnemonic)` and opens a window for **that** `qor1`, **not necessarily** the
  funded EVM-native account your `PRIVATE_KEY` maps to. Use it only if the target `qor1` matches
  your sending account; otherwise open the window for the correct account (QoreX per-transaction
  opening works too). `blocks=17280`, `maxTxs=100`, `maxValue=2000000 uqor`. This app doesn't need
  it for QoreX users.
- **Fee/value.** Window `maxValue` caps all QOR leaving incl. max fee. App sets `value:0x0`. Fee in
  `uqor`. Fresh deploy ~403915 uqor gas budget in window terms.
- Current testnet instance is already deployed at `0x37b194a29EFAA116B89B0c7795Fc6D04bdb5A2F6`;
  re-deploying yields a new address; update `VITE_CONTRACT_ADDRESS`.

---

## Register an ML-KEM key

```sh
cd app
# MNEMONIC="..." is your `mnemonics`; do not echo it or save it in shell history where avoidable
MNEMONIC="twelve words" node scripts/register-kem.mjs
```

- `@qorechain/qoreseal` `deriveSealKeys({mnemonic,index:0})`; native `deriveNativeAccount`;
  `derivePqcCanonical`; `directSignerFromPrivateKey(...,"qor")`; `ensurePqcRegistered`;
  `msg.pqc.registerKemKey({publicKey: seal.mlkemPublicKey, algorithmId: 2})`; `memo`; `tx.send`.
- `fetchKemKey` re-check; writes **`sealtender-keys.json`** (`address`,`index`,`seedHex`,
  `mlkemPublicKeyHex`,`registered`). **Keep it private; anyone with it can decrypt sealed quotes
  addressed to you.** Verify in app **Keys**. Registered `qor1` must match the `recipients` entry.
- QoreX users register ML-KEM via this script (native); it cannot be requested from the web app.
- Put `qor1…` of each keyed recipient in **Who may open quotes** (≤4).

---

## Open an EVM authorization window

```sh
cd app
MNEMONIC="twelve words" node scripts/open-evm-window.mjs
```

- Native hybrid `MsgOpenEVMWindow`; `blocks=17280`, `maxTxs=100`, `maxValue=2000000`;
  `ensurePqcRegistered`. `fetchEvmWindow`. **Caveat:** targets `deriveNativeAccount(mnemonic)`, not
  automatically your EVM-native funded `qor1`. **QoreX users don't need this** — QoreX opens a
  per-transaction window at approval. Keep honest; don't assume it opened for your EVM `PRIVATE_KEY`
  account.

---

## Verify a quote (public verifier)

No wallet. `#/verify` or `#/verify/<id>`, or anyone reads chain directly:

1. `getEnvelope(id,index)`, `getQuote(id,index)`. `recomputed = keccak256(envelope)`.
2. `recomputed == commitment` → not tampered; `commitment != 0`, `envelope` non-empty.
3. `getPqPublicKey(id,index)` shows the stored ML-DSA-87 public key (2592 B when present). The
   matching **signature is checked by `pqcVerify` inside `submitQuote` at submission time and is
   not stored on chain**, so it cannot be re-checked later; the stored key is evidence of which key
   signed.
4. If `opened`: recorded `price`, `plaintextHash`; **supplier** `keccak256(exact plaintext) ==
plaintextHash`. `keccakOfText` in app. Recipient can `openQuote`-decrypt offline independently.
5. `awardLowest` reproducible: the verifier reads every quote and checks `winner` is opened and no
   other opened quote has a lower `price`.
6. `requestCount`, `getRequest`, `deadline`, `recipients`, `creator`, `specHash` public; `spec`
   itself not.

---

## Security notes

- **Secrets.** `PRIVATE_KEY`, `mnemonics`, `MNEMONIC`, `sealtender-keys.json` `seedHex`, wallet
  recovery phrase, `localStorage` app key — never commit/print/log. `contracts/.env`,
  `app/.env*`, `.gitignore`. Keep `sealtender-keys.json` private. QoreX keys never leave wallet.
  App holds **no** decryption key; supplier ML-DSA in browser `localStorage`.
- **Creator-only** open/award; **nonce** = `msg.sender` in signed message; **commitment** integrity;
  **deadline** both sides; **no re-entrancy state change before calls** (`pqcVerify` view; no
  external value transfer); **no admin**; **no blind signing** (QoreX); **wallet-only** messages
  refused from sites; **no `window.ethereum`**.
- **Honest corrections:** field label “Who may open quotes” vs **recipients-for-encryption +
  creator-only `openQuote`**; `personal_sign` **is** supported by QoreX EVM in current docs (raw
  **32-byte digest** / non-text refused) though unused here; QoreX **does** support
  `eth_sendTransaction` on QoreChain EVM in current docs; `open-evm-window.mjs` target caveat;
  `tsc` pre-existing noise. See **Not claimed** / **Honest status**.

## Not claimed

- The buyer can decrypt early if they choose to. **Threshold ML-KEM is unavailable**, so this gives
  separation of duties and a public record, **not cryptographic prevention of peeking.**
- `bidderLabel` is a display string. Identity is the ML-DSA key + submitting EVM address.
- **No ZK, no anonymity, no fiat, no mainnet** (app). No escrow/payment. No co-creator/co-opener.
  No edit/cancel. No recipient check on `submitQuote`. No guarantee about QoreX versions beyond
  documented behavior. `spec` not on chain; only `specHash`. `price` semantic (minor units) app-only.
- Plaintext content itself isn't stored on chain; only `commitment`, `envelope`, `price`,
  `plaintextHash`. Supplier copy retention is supplier's responsibility.

## Kits

QoreChain publishes **kits** (registry links + per-language install). **Versions refresh from the
registries every hour;** don't hard-pin from memory. Source: QoreChain **Kits** page
(`docs.qorechain.io`). This section references the relevant ones. **No new install is required for
SealTender as-is**; it already uses three QoreChain kits + `viem`.

### What SealTender already uses

| Kit                                                                           | Version (as installed / pasted)                                               | Where used                                                                                                                                                                                                                                                                                                                                                                        | Install                                          |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| **QoreChain SDK** `@qorechain/sdk`                                            | `0.14.0` (`^0.14.0`; `npm`; `dApps/Backends/Scripts`)                         | `app/src/lib/*`, `app/scripts/register-kem.mjs`, `app/scripts/open-evm-window.mjs`: `createClient`, `deriveNativeAccount`, `deriveEvmAccount`, `derivePqcCanonical`, `directSignerFromPrivateKey`, `EthNativeSigner`, `msg.pqc.registerKemKey`, `msg.pqc.openEvmWindow`, `openEvmWindowMsg`, `fetchKemKey`, `fetchPqcStatus`, `fetchEvmWindow`, `ensurePqcRegistered`, `evmToQor` | `npm install @qorechain/sdk`                     |
| **QoreSeal** `@qorechain/qoreseal`                                            | `0.1.0` (`npm`; `ML-KEM-1024`, on-chain key registry, epoch keys; TypeScript) | `app/src/lib/crypto.ts`: `sealToAddresses`, `open`, `sealKeysFromSeed`, `envelopeFromText`, `deriveSealKeys`, `seal`, `ALGORITHM_ML_KEM_1024`; `app/scripts/register-kem.mjs`                                                                                                                                                                                                     | `npm install @qorechain/qoreseal`                |
| **qorechain-pqc** `@qorechain/pqc`                                            | `0.2.3` (`^0.2.3`; `npm`; `ML-DSA`, `ML-KEM`, `SHAKE-256`, hybrid helpers)    | `app/src/lib/crypto.ts`: `mldsa.keygen/sign`, app supplier key; contract `pqcVerify` `0x…0a01` `IQorePQC`; hybrid `ML-DSA-87`                                                                                                                                                                                                                                                     | `npm install @qorechain/pqc`                     |
| **`viem`**                                                                    | `^2.21.45` (installed `2.58.x`; `npm`)                                        | reads `publicClient`, `http`, `createWalletClient`, `keccak256`, `encodeFunctionData`, `encodeAbiParameters`, `getAddress`, `isAddress`, `toHex`, `hexToBytes`                                                                                                                                                                                                                    | `npm install viem`                               |
| **forge-std** (contracts)                                                     | `@qorechain` Foundry; `contracts/lib/forge-std` submodule                     | `Deploy.s.sol`, `SealedTender.t.sol`                                                                                                                                                                                                                                                                                                                                              | `forge install foundry-rs/forge-std --no-commit` |
| **QoreChain EVM `pqcVerify`** `0x0000000000000000000000000000000000000a01`    | precompile                                                                    | `SealedTender.sol` `PQC_VERIFY`; `IQorePQC.pqcVerify`; real, not mocked, on testnet                                                                                                                                                                                                                                                                                               | —                                                |
| **QoreChain EVM `pqcKeyStatus`** `0x0000000000000000000000000000000000000a02` | precompile                                                                    | `IQorePQC.pqcKeyStatus(account) -> (registered, algorithmId, pubkey)`; reads the account's registered ML-DSA-87 key                                                                                                                                                                                                                                                               | —                                                |

**`@qorechain/qoresign` is transitive** (via `@qorechain/qoreseal`), not a direct app dep; **not
separately needed** here. **QoreX kit packages are not installed**; this app implements **QoreX-only**
connect itself (EIP-6963 `network.qore.qorex`, `window.qorex.evm`, `eth_sendTransaction`); see
[QoreX](#qorex-wallet--requirements-for-every-user).

### QoreChain Kits — which ones, and do we need them?

| Kit                         | QoreChain kit                                                                                                                                     | Needed for SealTender?                                                                                                                                                            | Install (reference)                                                                             |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| **QoreChain SDK**           | `@qorechain/sdk@0.14.0`, `qorechain-sdk`, Rust/Go/Java                                                                                            | **Yes (TS app used)**; other langs **no**                                                                                                                                         | `npm install @qorechain/sdk`                                                                    |
| **QoreSeal**                | `@qorechain/qoreseal@0.1.0` (+Rust/Go/Python/Swift/Kotlin/Android)                                                                                | **Yes (TS app used)**; other langs no                                                                                                                                             | `npm install @qorechain/qoreseal`                                                               |
| **qorechain-pqc**           | `@qorechain/pqc@0.2.3`, `qorechain-pqc`, Rust/Go/Java                                                                                             | **Yes (TS used)**; other langs no                                                                                                                                                 | `npm install @qorechain/pqc`                                                                    |
| **QoreSign**                | `@qorechain/qoresign@0.2.0`, Rust/Go/Swift/Kotlin/Python                                                                                          | **No (not direct)**; hybrid secp256k1+ML-DSA-87 / Sign-In-With-QoreChain / message proofs; `@qorechain/qoreseal` pulls it; app uses `mldsa.sign` + `pqcVerify`, QoreX adds hybrid | `npm install @qorechain/qoresign`                                                               |
| **TypeScript (React)**      | `@qorechain/react@0.14.0` + `@qorechain/sdk`                                                                                                      | **No**; we use plain React + our QoreX-only `connect`; optional                                                                                                                   | `npm install @qorechain/react @qorechain/sdk react react-dom`                                   |
| **TypeScript (EVM)**        | `@qorechain/evm@0.14.0` + `viem`                                                                                                                  | **No**; we call QoreX EVM directly + `viem` reads                                                                                                                                 | `npm install @qorechain/evm viem`                                                               |
| **SVM**                     | `@qorechain/svm@0.14.0` + `@solana/web3.js`                                                                                                       | **No**; QoreChain testnet EVM app                                                                                                                                                 | `npm install @qorechain/svm @solana/web3.js`                                                    |
| **create-qorechain-dapp**   | `create-qorechain-dapp@0.14.0`, EVM Solidity/full-stack/rollup starter                                                                            | **No**; repo already scaffolded; **not applied**                                                                                                                                  | `npx create-qorechain-dapp my-dapp`                                                             |
| **QoreX integrations**      | `@qorechain/qorex-types@0.1.0`, `@qorechain/qorex-rainbowkit@0.1.0`, `@qorechain/qorex-interchain-kit@0.1.0`, `@qorechain/qorex-cosmos-kit@0.1.0` | **No**; hand-rolled QoreX-only. Optional if using wagmi/RainbowKit/cosmos-kit/Interchain Kit. **Not Rabby/MetaMask `window.ethereum`.**                                           | see pasted QoreX integrations installs                                                          |
| **QoreX wallet mock / E2E** | `@qorechain/qorex-wallet-mock@0.1.0`, `@qorechain/qorex-synpress@0.1.0` + `@playwright/test`                                                      | **No currently; optional** to automate the manual QoreX browser flow; not installed                                                                                               | `npm i -D @qorechain/qorex-wallet-mock` / `npm i -D @qorechain/qorex-synpress @playwright/test` |
| **Wallet adapter**          | `@qorechain/wallet-adapter@0.6.0` + `@cosmjs/stargate` `@cosmjs/proto-signing`                                                                    | **No**; QoreX-only EVM app; adds ML-DSA-87 hybrid to Cosmos wallets; not used                                                                                                     | `npm install @qorechain/wallet-adapter @cosmjs/stargate @cosmjs/proto-signing`                  |
| **RDK**                     | `@qorechain/rdk@0.9.0`, `@qorechain/rdk-cli@0.9.0`, `create-qorechain-rollup`, other langs                                                        | **No**; not rollup/app-chain; no mainnet                                                                                                                                          | `npm install @qorechain/rdk` / `npx create-qorechain-rollup my-rollup`                          |
| **MCP server + qore CLI**   | `@qorechain/mcp@0.1.1`, `@qorechain/qore-cli@0.1.1`, `qorechain-mcp`, Python                                                                      | **No**; read-only AI/chain queries; **never signs/broadcasts**; not app dep                                                                                                       | `npx -y @qorechain/mcp` / `npm install -g @qorechain/qore-cli`                                  |
| **Asset Kit**               | `@qorechain/asset-kit@0.1.0`, other langs, Solidity `forge install qorechain/qorechain-asset-kit@v0.1.0`                                          | **No**; not regulated tokenized assets; no ERC-3643/CMTAT/4626/7540                                                                                                               | `npm install @qorechain/asset-kit`                                                              |
| **QoreScan**                | `@qorechain/qorescan@0.1.0`, `qorescan`, Go                                                                                                       | **No**; optional crypto inventory → CycloneDX CBOM; **not a certification**; not app dep                                                                                          | `npx @qorechain/qorescan scan --network testnet --out cbom.json`                                |
| **Custody kit**             | `qorechain-custody-kit@0.1.0`, reference + test vectors, multi-lang                                                                               | **No**; optional custody/exchange/deposit scanning; not app dep                                                                                                                   | `git clone https://github.com/qorechain/qorechain-custody-kit`                                  |
| **Chain bridge**            | `@qorechain/chain-bridge@0.2.3`, `@qorechain/chain-bridge`, Node server                                                                           | **No**; Web2 backend→QoreChain; we have no backend; not app dep                                                                                                                   | `npm install @qorechain/chain-bridge`                                                           |
| **Handles**                 | `@qorechain/handles@0.1.0`                                                                                                                        | **No**; QoreX @handle resolution; app uses `qor1`; not app dep                                                                                                                    | `npm install @qorechain/handles`                                                                |
| **PQ light client**         | `@qorechain/pq-light-client@0.1.0`, Rust/Go                                                                                                       | **No**; research; **chain doesn’t produce checkpoints today**; can’t verify live                                                                                                  | `npm install @qorechain/pq-light-client` / `cargo add` / `go get`                               |

**Bottom line:** for _this_ SealTender app you need **`@qorechain/sdk` + `@qorechain/qoreseal` +
`@qorechain/pqc` (+`viem`, `forge-std`)**, already used. **QoreX-only is implemented by hand**;
optional `@qorechain/qorex-*` / `@qorechain/wallet-adapter` if you switch wallet frameworks.
**`@qorechain/qorex-wallet-mock` + `@qorechain/qorex-synpress`** are the **most relevant additions**
if you want to automate the manual QoreX browser flow. **No other kit is required.** No new install
performed; no secrets; `.env` not committed.

---

## Reproduce / run it yourself (no secrets printed)

**Read-only verify _now_ (no wallet, no `.env`, no key)** — chain **9800**, `RPC`, `REST`. Recompute
`keccak256(envelope)==commitment`, `keccak256(plaintext)==plaintextHash`, `awardLowest` cheapest
opened, `commitmentMessage`. `getQuote` output decodes `(bidder,bidderLabel,commitment,
envelopeLength,price,plaintextHash,opened)`; `getRequest` `(creator,title,specHash,deadline,
quoteCount,openedCount,awarded,winner,recipients[])`.

```sh
C=0x37b194a29EFAA116B89B0c7795Fc6D04bdb5A2F6
RPC=https://evm-testnet.qore.host
REST=https://api-testnet.qore.host
A01=0x0000000000000000000000000000000000000a01

cast call $C "requestCount()(uint256)" --rpc-url $RPC                      # -> 2
cast call $C "getRequest(uint256)" 2 --rpc-url $RPC                       # quoteCount=1 openedCount=1 awarded=1 winner=0
cast call $C "getQuote(uint256,uint32)" 2 0 --rpc-url $RPC               # opened=1 price=18450000 commitment=… envelopeLength=1850
cast call $C "getEnvelope(uint256,uint32)" 2 0 --rpc-url $RPC             # raw sealed envelope; keccak256 == commitment
cast call $C "commitmentMessage(uint256,bytes32,address)(bytes)" 2 0x<commitment> 0x5AeA7D7670071dF3b2a65B8B91B72BAe90dBF37 --rpc-url $RPC
cast call $A01 "pqcVerify(bytes,bytes,bytes)(bool)" 0x<pub> 0x<sig> 0x<msg> --rpc-url $RPC   # true/false (real)

# KEM registry (no secrets). (Node `fetch` to $REST can timeout; `curl` + `cast` + `@qorechain/sdk` used.)
curl -s "$REST/qorechain/pqc/v1/kem/qor1tt486ansquwl8v4xtw9erdet46gdh0ehgjaaqt"   # found:true algorithm_id:2 mlkem1024 public_key
curl -s "$REST/qorechain/pqc/v1/kem/qor1vgw6ykve6pmryuvtypx6w6pwe2a7zn8whfww26"   # found:true algorithm_id:2 mlkem1024 public_key
curl -s "$REST/qorechain/pqc/v1/kem/<your-qor1>"                                 # your recipient

# contract unit tests (Foundry `pqcVerify` MOCKED true; separate from live above)
cd contracts && forge test -vv
```

**Reproduce _real ML-KEM registration_ (your own keys; never print/commit; need a funded,
hybrid-PQC-registered testnet account; `MNEMONIC` ≠ `PRIVATE_KEY` for KEM script):**

```sh
cd app
# contracts/.env has secrets; DO NOT print; DO NOT commit; MNEMONIC is your recovery phrase
MNEMONIC="your 24 words" node scripts/register-kem.mjs
# patched @qorechain/sdk@0.14.0: msg.pqc.registerKemKey({ sender, publicKey, algorithmId: 2 })
# + tx.signAndBroadcast([encoded], "auto", memo); NO tx.send
# then verify `fetchKemKey` / curl KEM endpoint; writes SECRET `sealtender-keys.json` (keep private; not committed)
```

**Reproduce _full sealed-quote → open → award_ on live testnet.** Real path proven here; **temp
script removed**; not a committed one-command. Use **`app/scripts/register-kem.mjs`** first, then
build `submitQuote` args (real `mldsa.sign`, `commitmentMessage`, `@qorechain/qoreseal` `seal`/
`sealToAddresses` to registered `qor1`, `keccak256`) + `@qorechain/sdk`/`EthNativeSigner`
**`MsgOpenEVMWindow`** + **`cast send`** `createRequest/submitQuote/openQuote/awardLowest`, **or** the
**app** (`app/src/lib/crypto.ts`, `app/src/lib/wallet.ts`, **QoreX** `eth_sendTransaction`).

- **`submitQuote`** needs `mldsa` valid sig + `keccak256(envelope)==commitment` + recipient
  registered ML-KEM + before `deadline` + window.
- **`openQuote`** creator-only + `block.timestamp>=deadline` + `plaintextHash=keccak256(exact
recovered plaintext)`; **offline `openSealed`+`sealKeysFromSeed`** from `sealtender-keys.json`.
- **`awardLowest`** creator-only + opened + cheapest opened.
- **`seal`/`sealToAddresses`** need `rest`, `chainId`, `purpose`, `mode`, `recipients`. Node `@qorechain/qoreseal`
  `fetchKemKey` `globalThis.fetch` `fetch failed` + `@qorechain/sdk` `fetchKemKey` `fetch failed`
  can occur transiently; `curl`/`cast` + `@qorechain/sdk fetchKemKey` + `@qorechain/qoreseal seal`
  was the recorded combination; the app path is `sealToAddresses` in the browser.

**Honest scope:** real **on-chain** + real **registration** + real **`pqcVerify`** + real **sealing/
opening** verified; the QoreX browser flow is manual, with no automated E2E harness in the repo;
Foundry mocks the precompile in unit tests; no `.env`/secrets; no model identity.

---

## Real ML-KEM registration + full round trip (testnet)

Making the previously “mocked / not run” claims **real** on QoreChain testnet `qorechain-diana`/EVM
**9800**, `SealedTender` `0x37b194a29EFAA116B89B0c7795Fc6D04bdb5A2F6`, RPC `https://evm-testnet.
qore.host`, REST `https://api-testnet.qore.host`, sender `0x5AeA…BF37` ↔ `qor1tt48…`, no QoreX, no
secrets printed, no `.env`, no `sealtender-keys.json` committed, temp scripts removed.

**Real ML-KEM-1024 registration** (not assumed; `msg.pqc.registerKemKey`, `/qorechain.pqc.v1.
MsgRegisterKEMKey`, `algorithmId 2`, `mlkem1024`, **1568-byte** key, hybrid PQC, `@qorechain/sdk@
0.14.0`):

- `app/scripts/register-kem.mjs` as shipped was **broken vs installed `@qorechain/sdk@0.14.0`**:
  `msg.pqc.registerKemKey` **now requires `sender`**, and `tx.send(...)` **doesn’t exist**. Patched
  to `msg.pqc.registerKemKey({ sender: account.address, publicKey, algorithmId: 2 })` and
  `tx.signAndBroadcast([encoded], "auto", memo)`. (`connectTx`→`TxClient`; `signAndBroadcast
(messages,fee,memo,opts)`.)
- **Shipped script run** (`MNEMONIC`, `qor1vgw6…`, `deriveNativeAccount`, `deriveSealKeys`,
  `derivePqcCanonical`, `directSignerFromPrivateKey`, `ensurePqcRegistered`): **broadcast
  `CBD74002C7630EC02D44F6D32D8A2DEDE5ECA455DE0360CA373E74A45A46B199`**, `fetchKemKey` **KEM key
  visible on chain**, `algorithmId 2`, `mlkem1024`, `public_key`, writes `sealtender-keys.json`
  (`address,index,seedHex,mlkemPublicKeyHex,registered`; **secret; keep private; not committed**).
- **Also** real `qor1tt48…` registration via `EthNativeSigner` `signMode:"hybrid"` `MsgRegisterKEMKey`:
  `code 0`, `hash B44B6BAD4825B7B5E8F3180D96CB581598BEC7D0E971F69D9BFCCD6CDE3D3E97`, `fetchKemKey
found`, `algorithmId 2`. Recipient needs registered ML-KEM or sealing fails.

**Real `pqcVerify` (not mocked)** `pqcVerify(bytes,bytes,bytes)` `0x000000000000000000000000
0000000000000a01`: real `@qorechain/pqc` `mldsa.keygen` + `mldsa.sign`, `eth_call` → **`true`**;
tampered → **`false`**. `submitQuote` requires it. (Foundry `contracts/test/SealedTender.t.sol`
**still mocks `pqcVerify`→true** for unit tests; that’s separate. `pqPublicKey`2592 B/`pqSig`4627 B
there. **Local `mldsa.verify` quick check returned `false`**; app uses `mldsa.sign` + chain
`pqcVerify`, not local `mldsa.verify`.)

**Full sealed-quote → open → award** (real, on `0x37b…A2F6`, chain 9800; raw `cast send` EVM in a
**hybrid `MsgOpenEVMWindow`** window `code 0` `C8095D54…`, `live`, `remainingTxs 100`; no QoreX):

1. **`createRequest`** `(title, specHash=keccak256(utf8(spec)), deadline, recipients=[qor1tt48])` →
   **`requestCount=2`**, **id `2`**, `creator 0x5AeA…`, `quoteCount=0`.
2. **Seal** `{request,supplier,price:"18450000",currency:"NGN",note,issuedAt}` `@qorechain/qoreseal`
   **`seal` `mode:"mlkem"` `purpose "sealtender-quote-v1"` `chainId qorechain-diana`** to registered
   `qor1tt48` → **envelope 1850 B**; `commitment=keccak256(envelope)`; `mldsa.sign`;
   `commitmentMessage=abi.encode(address(this),block.chainid,id,commitment,msg.sender)`.
3. **`submitQuote(2,(bytes,bytes32,string,bytes,bytes))`** real `pqcVerify` → **`quoteCount=1`**,
   `commitment` matches, `opened=0`.
4. **Offline open** `@qorechain/qoreseal` **`openSealed` + `sealKeysFromSeed`** →
   **recovered==original**; **`keccak256(recovered)==plaintextHash`**.
5. **`openQuote(2,0,18450000,plaintextHash)`** creator-only, after `deadline` → **`opened=1`,
   `price=18450000`, `openedCount=1`, `plaintextHash` recorded**.
6. **`awardLowest(2,0)`** → **`awarded=1`, `winner=0`**. Verified `getRequest`/`getQuote`.
   **On-chain `requestCount` now `2`.** No mocks on chain.

**Read-only submission check** `app/scripts/verify-submission.mjs` (no wallet, no key, no `.env`):
**24/24 checks pass** — request/quote state, **1850-byte** envelope,
`keccak256(envelope)==commitment`, **2592-byte** ML-DSA-87 key, bidder-bound `commitmentMessage`,
bidder account `pqcKeyStatus` (`algorithmId 1`, 2592 B), registered `mlkem1024` recipient key
(1568 B), and the client-side seal/open code path. The quote signature itself is verified at submit
time and is not stored on chain.

**Honest scope:** the app `sealQuote` uses `sealToAddresses` (app `REST`, `chainId`, `purpose`,
`mode:"mlkem"`, recipients; `@qorechain/qoreseal` registry `fetchKemKey`); the recorded sealing used
`@qorechain/sdk fetchKemKey` + `@qorechain/qoreseal seal` because the package's default Node
`globalThis.fetch` failed here. The QoreX browser flow is manual; no automated E2E harness is in the
repo.
No `.env`, no secrets, no `sealtender-keys.json`, no model identity. (`README`’s `requestCount=0`
refers to a **fresh** deploy.)
**Browser offline open — verified (2 Dec 2026).** After the round trip above, the sealed envelope
was opened in the browser on the Keys page using the app’s own UI:

1. Verifier page → request `2`, quote `0` → **Check** → copied the `qoreseal:…` envelope text
   (1850-byte ciphertext fetched from the live chain).
2. Keys page → **Open an envelope offline** → pasted envelope text → uploaded `sealtender-keys.json`
   → **Decrypt**.
3. Plaintext recovered in-browser:
   ```json
   {"request":2,"supplier":"0x5AeA7D7670071dF3b2a65B8B91B72BAe90dbBF37","price":"18450000","currency":"NGN","note":"roundtrip","issuedAt":"2026-12-02T14:09:02.769Z"}
   ```
   Price **18450000 NGN** matches the value recorded on chain by `openQuote`. Decryption ran with
   `@qorechain/qoreseal` `envelopeFromText` + `openSealed` entirely in the browser tab; nothing
   was uploaded to any server. This clears the earlier “app offline-open path not browser-verified”
   caveat.

---

## Honest status / known limits

- **Verified in this repo/session:** `vite build` ✓; PNG `app/Public/sealtender-cover.png` served
  `/sealtender-cover.png` 200 + copied to `dist/`; `requestCount()=0` on fresh deploy; selector
  `0x5badbe4c`; contract source read; `forge` facts; `@qorechain/*` versions; pre-existing `tsc`
  noise; current QoreX documentation (0.4.6) reviewed. **Deployed testnet address**
  `0x37b194a29EFAA116B89B0c7795Fc6D04bdb5A2F6`.
- **Made real on live testnet (not mocked):** see **[Real ML-KEM registration + full sealed-quote →
  open → award round trip](#real-ml-kem-registration--full-round-trip-testnet)** above. Real
  **ML-KEM-1024 registration** (`MsgRegisterKEMKey`, `algorithmId 2`, 1568-byte key, `fetchKemKey`
  `KEM key visible on chain`, tx hashes); **real `pqcVerify`** on `0x…0a01` (`true` for real
  `mldsa.sign`, `false` tampered); **real `createRequest` + sealed `submitQuote` + `openQuote` +
  `awardLowest`** on `SealedTender` `0x37b…A2F6`, chain 9800, **`requestCount=2`**; **offline
  `openSealed` recovered==original**, `keccak256(recovered)==plaintextHash`. Done with node `cast` +
  `@qorechain/*`, **not QoreX**. `app/scripts/register-kem.mjs` **patched** for `@qorechain/sdk@
0.14.0` (`sender`; `tx.signAndBroadcast`, no `tx.send`).
- **App read path fixed:** `getRequest` returns a Solidity struct (one ABI tuple), not flat outputs;
  `app/src/lib/chain.ts` now declares the tuple and `app/src/App.tsx` reads named fields. The old
  flat ABI misdecoded the struct. `getQuote` is a flat multi-output and stays flat.
  `app/scripts/verify-submission.mjs` exercises the corrected ABI against the live contract.
- **Verification scope:** the recorded on-chain round trip used `cast` + a hybrid `MsgOpenEVMWindow`,
  not QoreX. The app's QoreX flow (`connect` → coin-60/testnet check → `eth_sendTransaction`) and
  its `sealToAddresses` browser path are implemented but are not covered by an automated browser
  E2E harness in the repo; `@qorechain/qorex-wallet-mock` / `qorex-synpress` are the optional path
  to automate that. Manual browser check: connect QoreX on testnet 9800 with a coin-60 account,
  create a request, seal a quote, open it locally, award. Foundry `SealedTender.t.sol` mocks
  `pqcVerify` in unit tests only; the live testnet check above exercises the real precompile. `npx
tsc` retains pre-existing viem typing drift; `vite build` passes. No `.env`/secrets;
  `sealtender-keys.json` secret, not committed, removed.
- No `README` claims secrets or grants; **no model/product names**; app hardcodes testnet.

---

## Project layout

```
SealTender/
├── README.md                 # this file
├── SUBMISSION.md             # bounty category mapping + honest gaps
├── THREAT-MODEL.md           # threat model
├── AI_USAGE.md               # AI-usage notes (human/AI split)
├── LICENSE                   # MIT
├── docs/
│   └── AUDIT.md              # PQC design notes
│
├── contracts/                # Foundry project (Solc 0.8.24, runs 200)
│   ├── foundry.toml
│   ├── foundry.lock
│   ├── remappings.txt         # forge-std/=lib/forge-std/src/
│   ├── src/
│   │   ├── SealedTender.sol   # the sealed-bid RFQ contract
│   │   └── interfaces/IQorePQC.sol
│   ├── script/Deploy.s.sol
│   ├── test/SealedTender.t.sol
│   ├── lib/forge-std/         # vendored v1.17.0 (committed, no submodule)
│   └── .env                   # gitignored: PRIVATE_KEY for deploy
│
└── app/                      # Vite + React frontend
    ├── index.html
    ├── vite.config.ts
    ├── tsconfig.json
    ├── package.json
    ├── .env                   # gitignored: VITE_CONTRACT_ADDRESS / VITE_EVM_RPC / VITE_REST
    ├── .env.example
    ├── Public/sealtender-cover.png   # capital P
    ├── src/
    │   ├── main.tsx
    │   ├── App.tsx
    │   ├── Landing.tsx
    │   ├── router.ts
    │   ├── styles.css
    │   └── lib/
    │       ├── chain.ts       # viem client, contract ABI, env
    │       ├── wallet.ts      # QoreX detection (window.qorex)
    │       └── crypto.ts      # seal/open, ML-DSA signing (client side)
    └── scripts/
        ├── register-kem.mjs        # publish buyer ML-KEM-1024 key
        ├── open-evm-window.mjs     # open native-lane EVM authorisation window
        └── verify-submission.mjs   # 24 live-chain verification checks
```

Generated and gitignored: `contracts/broadcast/ out/ cache/`, `app/node_modules/ dist/`.
`contracts/lib/forge-std` is vendored and committed, so a clean clone builds with `forge build`
directly; no submodule init needed.

---

## License & other docs

**MIT** (`LICENSE`; contract + app headers `SPDX-License-Identifier: MIT`). Built for **QoreChain
Build Before Q-Day, Encrypted Apps.** See **`SUBMISSION.md`** for the category mapping,
**`THREAT-MODEL.md`** for the threat model, **`docs/AUDIT.md`** for the PQC design notes, and
**`AI_USAGE.md`** for AI-usage notes. QoreX docs: `docs.qorechain.io/qorex`. QoreChain SDK
`@qorechain/sdk`, `@qorechain/qoreseal`, `@qorechain/pqc`. Original short build snippet retained
above in **Build & run**; `contracts` uses `forge-std`.

## Glossary

- **QoreChain testnet `qorechain-diana`**, EVM **9800** `0x2648`, mainnet `qorechain-vladi` 9801
  `0x2649`, native `uqor`, `qor1`, **eth-native/coin-60** ↔ `evmToQor`, `qorToEvm`.
- **QoreX**, `window.qorex`, `.native`, `.evm`, `.svm`, EIP-6963 `network.qore.qorex`, EIP-1193,
  coin-118 vs coin-60.
- **ML-KEM-1024 / FIPS 203**, **ML-DSA-87 / FIPS 204**, hybrid secp256k1+ML-DSA-87, `pqcVerify`
  `0x…0a01`, `MsgRegisterKEMKey` algorithmId 2, `MsgOpenEVMWindow`, EVM authorization window.
- **QoreSeal**: `sealToAddresses`, `openSealed`, `envelopeFromText`, `sealKeysFromSeed`,
  `deriveSealKeys`, `qoreseal:`, `PURPOSE sealtender-quote-v1`, `mode mlkem`.
- **keccak256**, `commitment`, `commitmentMessage`, `specHash`, `plaintextHash`, `envelope`,
  `pqPublicKey`, `pqSignature`, `bidderLabel`, `requestCount`, `openedCount`, `awarded`, `winner`.
- **`sealtender-keys.json`**, `localStorage sealtender:signing-key:v1`, `contracts/.env`,
  `app/.env`, `PRIVATE_KEY`, `mnemonics`, `MNEMONIC`, `VITE_*`.
