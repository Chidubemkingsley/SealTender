# AI usage

Built with an AI assistant (Cody, on CodeWords) as primary implementer; the human directed scope and
accepted or rejected each step.

AI, with verification: read QoreChain docs, npm packages and live testnet endpoints before proposing an
architecture (two documented constraints shaped it: native CosmWasm upload is governance-only on testnet,
and the ML-KEM registry is keyed by account address); verified the crypto path in a sandbox by sealing to
two recipients, reopening, checking deterministic key derivation and confirming ML-DSA-87 rejects tampered
messages (envelope ~3.4 KB for two recipients); wrote the contract, tests, app, scripts and docs; moved the
commitment check inside the contract so integrity does not depend on the client; documented its own weak
points rather than hiding them.

Human: rejected the public-sector framing for private-company RFQs; set the deadline; asked for a runnable
repository; supplies the testnet address and runs the wallet-bound steps.

Not done by the AI: deploying the contract, registering the KEM key, recording the demo.
