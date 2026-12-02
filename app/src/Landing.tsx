import { go } from "./router";
import type { Wallet } from "./lib/wallet";

const short = (a?: string) => (a ? a.slice(0, 8) + "..." + a.slice(-4) : "");

export default function Landing({ wallet, onConnect }: { wallet: Wallet | null; onConnect: () => void | Promise<void> }) {
  return (
    <section className="landing">
      <figure className="landing-hero">
        <img src="/sealtender-cover.png" alt="SealTender — supplier quotes arrive sealed" />
      </figure>

      <div className="landing-cta">
        <button onClick={() => go("/app")}>Enter the app</button>
        <button className="ghost" onClick={() => go("/verify")}>Verify a quote</button>
        {wallet
          ? <span className="wallet connected mono">Connected {short(wallet.address)}</span>
          : <button className="ghost" onClick={() => onConnect()}>Connect QoreX</button>}
      </div>

      <div className="landing-points">
        <div className="card">
          <h3>Sealed in your browser</h3>
          <p className="muted">Every supplier encrypts their price with ML-KEM-1024 before it leaves their machine. No one — not the chain, not you, not us — can read it before the deadline.</p>
        </div>
        <div className="card">
          <h3>Binding once submitted</h3>
          <p className="muted">Each sealed quote is committed on QoreChain under an ML-DSA-87 signature. After submission nothing can be changed; after the deadline only you, the requester, can open it.</p>
        </div>
        <div className="card">
          <h3>Verifiable by anyone</h3>
          <p className="muted">No wallet needed. Anyone can recompute the commitment from the ciphertext on chain and check the recorded opening against their own copy. Read-only.</p>
        </div>
      </div>

      <div className="card landing-setup">
        <h3>Connect with QoreX</h3>
        <p className="muted">This app works with QoreChain's own wallet, <strong>QoreX</strong>. It is not Rabby, MetaMask, or any <span className="mono">window.ethereum</span> wallet.</p>
        <ol>
          <li>Install <strong>QoreX</strong> for your browser (Chrome / Firefox / Safari).</li>
          <li>Turn on <strong>Developer mode</strong> — tap the version number at the bottom of the popup seven times — then choose <strong>Switch to testnet (diana)</strong>. This app uses QoreChain testnet, chain <span className="mono">9800</span>.</li>
          <li>Add an <strong>Ethereum-style account (coin 60)</strong> under <em>Your accounts</em> — only those can send on QoreChain's EVM lane — and switch to it.</li>
          <li>Press <strong>Connect QoreX</strong> and approve this site. Approving reveals only your public address; your keys never leave QoreX. Every transaction is shown to you decoded before anything is signed.</li>
        </ol>
        <p className="muted">Reading and verifying need no connection at all. Only <em>create</em>, <em>submit</em>, <em>open</em> and <em>award</em> need a connected account.</p>
      </div>
    </section>
  );
}
