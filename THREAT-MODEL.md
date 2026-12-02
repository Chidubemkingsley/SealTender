# Threat model

Assets: a supplier's price before the deadline; the integrity of every quote; the link between the
awarded price and the sealed quote.

| Adversary | Covered |
|---|---|
| Competing supplier reading the chain | yes - ML-KEM-1024 ciphertext |
| Buyer after the deadline | by design, opening is their job |
| Buyer before the deadline | **no** - they hold keys and can decrypt early |
| Supplier denying or altering a quote | yes - commitment, signature, stored envelope |
| Replayer with a valid signature | yes - signed bytes include the submitting address |
| Future quantum adversary | yes - ML-KEM-1024 and ML-DSA-87 |
| Compromised front end | partly - recipients and keys come from chain; verifier recomputes commitments |

Trust: chain authoritative; browser holds plaintext and keys; no backend; QoreX signs EVM transactions only
and never sees seal keys; qoreseal and @qorechain/pqc are 0.x and pending external review.

Limits: (1) a recipient can open early - no threshold KEM; commit-reveal is the next step. (2) bidderLabel
is a label, not an identity. (3) opening is as honest as the buyer's client - a supplier comparing their own
copy with plaintextHash makes a false award public. (4) one wallet can submit many quotes. (5) key loss is
data loss. (6) the quote-signing ML-DSA key is generated in the browser and is separate from the account's
registered ML-DSA-87 key; the signed message binds the bidder address, and the recipient KEM key is
account-bound by its hybrid-signed registration, but the quote key itself is not the account key. A
stronger binding via QoreX `signArbitrary` is a possible next step.
