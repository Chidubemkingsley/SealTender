import { useEffect, useState } from "react";
import { encodeFunctionData, keccak256 } from "viem";
import { ABI, CHAIN_HEX, CONTRACT, REST, publicClient } from "./lib/chain";
import { connect, sendTx, watchWallet, type Wallet } from "./lib/wallet";
import Landing from "./Landing";
import {
  bytesToHex,
  hexToBytes,
  keccakOfText,
  keysFromFile,
  openQuote,
  sealQuote,
  signCommitment,
  signingKeyFingerprint,
  type KeysFile,
} from "./lib/crypto";

type Req = {
  id: number;
  creator: string;
  title: string;
  specHash: string;
  deadline: number;
  quoteCount: number;
  openedCount: number;
  awarded: boolean;
  winner: number;
  recipients: string[];
};
type Quote = {
  index: number;
  bidder: string;
  label: string;
  commitment: string;
  size: number;
  price: bigint;
  plaintextHash: string;
  opened: boolean;
};

const short = (a?: string) => (a ? a.slice(0, 8) + "..." + a.slice(-4) : "");
const when = (t: number) => new Date(t * 1000).toLocaleString();
const go = (h: string) => {
  window.location.hash = h;
};
const now = () => Math.floor(Date.now() / 1000);

async function getReq(id: number): Promise<Req> {
  const r: any = await publicClient.readContract({
    address: CONTRACT,
    abi: ABI,
    functionName: "getRequest",
    args: [BigInt(id)],
  });
  // viem returns the single tuple output as an object with the component names.
  return {
    id,
    creator: r.creator,
    title: r.title,
    specHash: r.specHash,
    deadline: Number(r.deadline),
    quoteCount: Number(r.quoteCount),
    openedCount: Number(r.openedCount),
    awarded: r.awarded,
    winner: Number(r.winner),
    recipients: r.recipients,
  };
}
async function getQuotes(id: number, n: number): Promise<Quote[]> {
  const out: Quote[] = [];
  for (let i = 0; i < n; i++) {
    const q: any = await publicClient.readContract({
      address: CONTRACT,
      abi: ABI,
      functionName: "getQuote",
      args: [BigInt(id), i],
    });
    out.push({
      index: i,
      bidder: q[0],
      label: q[1],
      commitment: q[2],
      size: Number(q[3]),
      price: q[4],
      plaintextHash: q[5],
      opened: q[6],
    });
  }
  return out;
}
async function getEnvelope(id: number, i: number): Promise<`0x${string}`> {
  return (await publicClient.readContract({
    address: CONTRACT,
    abi: ABI,
    functionName: "getEnvelope",
    args: [BigInt(id), i],
  })) as `0x${string}`;
}

function Board() {
  const [rows, setRows] = useState<Req[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    (async () => {
      try {
        const n = (await publicClient.readContract({
          address: CONTRACT,
          abi: ABI,
          functionName: "requestCount",
        })) as bigint;
        const list: Req[] = [];
        for (let i = n; i >= 1n && list.length < 25; i--)
          list.push(await getReq(Number(i)));
        setRows(list);
      } catch (e: any) {
        setErr(e.message);
      }
    })();
  }, []);
  return (
    <section>
      <div className="kicker">Request for quotation</div>
      <h1>Quotes arrive sealed.</h1>
      <p className="muted">
        Each supplier's price is encrypted in their browser with ML-KEM-1024 and
        signed with ML-DSA-87. It cannot be read before the deadline and cannot
        be changed afterwards.
      </p>
      <div className="row">
        <button onClick={() => go("/new")}>New request</button>
        <button className="ghost" onClick={() => go("/keys")}>
          Keys
        </button>
      </div>
      {err && <p className="err">{err}</p>}
      {!rows && !err && <p className="muted">Reading the chain...</p>}
      {rows && rows.length === 0 && (
        <p className="muted">No requests yet. Create the first one.</p>
      )}
      {rows &&
        rows.map((r) => (
          <div className="card" key={r.id}>
            <div className="row" style={{ justifyContent: "space-between" }}>
              <strong>{r.title}</strong>
              <span className={"badge " + (r.awarded ? "open" : "sealed")}>
                {r.awarded ? "awarded #" + r.winner : "open"}
              </span>
            </div>
            <div className="mono muted">
              #{r.id} · closes {when(r.deadline)} · {r.quoteCount} sealed ·{" "}
              {r.openedCount} opened
            </div>
            <div className="row" style={{ marginTop: 8 }}>
              <button className="ghost" onClick={() => go("/request/" + r.id)}>
                Open
              </button>
              <button className="ghost" onClick={() => go("/verify/" + r.id)}>
                Verify
              </button>
            </div>
          </div>
        ))}
    </section>
  );
}

function NewRequest({ wallet }: { wallet: Wallet | null }) {
  const [title, setTitle] = useState("Steel supply - Q1");
  const [spec, setSpec] = useState(
    "40 tonnes of 12mm rebar, delivery within 21 days, Lagos.",
  );
  const [minutes, setMinutes] = useState(5);
  const [recipients, setRecipients] = useState(
    "qor1vgw6ykve6pmryuvtypx6w6pwe2a7zn8whfww26",
  );
  const [status, setStatus] = useState("");
  const [err, setErr] = useState("");
  async function create() {
    if (!wallet)
      return setErr("Connect the wallet that should own this request.");
    try {
      setErr("");
      setStatus("Sending...");
      const deadline = BigInt(
        Math.floor(Date.now() / 1000) + Math.max(1, Number(minutes)) * 60,
      );
      const list = recipients
        .split(/[,\n]/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (!list.length) throw new Error("Add at least one recipient address.");
      const data = encodeFunctionData({
        abi: ABI,
        functionName: "createRequest",
        args: [title, keccakOfText(spec), deadline, list],
      });
      const hash = await sendTx(wallet, data);
      setStatus("Created. Transaction " + hash);
      setTimeout(() => go("/app"), 1200);
    } catch (e: any) {
      setErr(e.message);
      setStatus("");
    }
  }
  return (
    <section>
      <div className="kicker">New request</div>
      <h1>Open a request for quotation</h1>
      <div className="card">
        <label>Title</label>
        <input value={title} onChange={(e) => setTitle(e.target.value)} />
        <label>Specification (its hash goes on chain)</label>
        <textarea
          rows={3}
          value={spec}
          onChange={(e) => setSpec(e.target.value)}
        />
        <label>Deadline, in minutes from now</label>
        <input
          type="number"
          min={1}
          value={minutes}
          onChange={(e) => setMinutes(Number(e.target.value))}
        />
        <label>
          Who may open quotes (qor1 addresses, comma or newline separated)
        </label>
        <textarea
          rows={2}
          value={recipients}
          onChange={(e) => setRecipients(e.target.value)}
        />
        <div className="row" style={{ marginTop: 12 }}>
          <button onClick={create} disabled={!wallet}>
            Create request
          </button>
        </div>
        {status && <p className="ok">{status}</p>}
        {err && <p className="err">{err}</p>}
        <p className="muted" style={{ marginTop: 10 }}>
          Recipients must have published an ML-KEM key. If one has not, sealing
          fails with a clear error.
        </p>
      </div>
    </section>
  );
}

function RequestView({ id, wallet }: { id: number; wallet: Wallet | null }) {
  const [req, setReq] = useState<Req | null>(null);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [price, setPrice] = useState("18450000");
  const [currency, setCurrency] = useState("NGN");
  const [note, setNote] = useState("Delivery in 21 days");
  const [label, setLabel] = useState("");
  const [keys, setKeys] = useState<KeysFile | null>(null);
  const [status, setStatus] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const r = await getReq(id);
      setReq(r);
      setQuotes(await getQuotes(id, r.quoteCount));
    } catch (e: any) {
      setErr(e.message);
    }
  }
  useEffect(() => {
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [id]);

  async function seal() {
    if (!wallet || !req) return;
    try {
      setBusy(true);
      setErr("");
      setStatus("Reading recipient keys from the chain registry...");
      const payload = {
        request: id,
        supplier: wallet.address,
        price,
        currency,
        note,
        issuedAt: new Date().toISOString(),
      };
      const { envelope, commitment } = await sealQuote(payload, req.recipients);
      setStatus("Signing the commitment with ML-DSA-87...");
      const message = (await publicClient.readContract({
        address: CONTRACT,
        abi: ABI,
        functionName: "commitmentMessage",
        args: [BigInt(id), commitment, wallet.address],
      })) as `0x${string}`;
      const sig = signCommitment(message);
      const pub = (await import("./lib/crypto")).signingKey().publicKey;
      setStatus("Sending the sealed quote...");
      const data = encodeFunctionData({
        abi: ABI,
        functionName: "submitQuote",
        args: [
          BigInt(id),
          {
            envelope: bytesToHex(envelope),
            commitment,
            bidderLabel: label || wallet.address,
            pqPublicKey: bytesToHex(pub),
            pqSignature: bytesToHex(sig),
          },
        ],
      });
      const hash = await sendTx(wallet, data);
      setStatus("Sealed. Transaction " + hash);
      await load();
    } catch (e: any) {
      setErr(e.message);
      setStatus("");
    } finally {
      setBusy(false);
    }
  }

  async function open(i: number) {
    if (!wallet || !keys) return;
    try {
      setBusy(true);
      setErr("");
      setStatus("Decrypting locally...");
      const envHex = await getEnvelope(id, i);
      const plaintext = openQuote(hexToBytes(envHex), keysFromFile(keys));
      const parsed = JSON.parse(plaintext);
      const hash = keccakOfText(plaintext);
      setStatus("Recording the opening on chain...");
      const data = encodeFunctionData({
        abi: ABI,
        functionName: "openQuote",
        args: [BigInt(id), i, BigInt(parsed.price), hash],
      });
      const tx = await sendTx(wallet, data);
      setStatus("Opened " + parsed.price + " " + parsed.currency + " - " + tx);
      await load();
    } catch (e: any) {
      setErr(e.message);
      setStatus("");
    } finally {
      setBusy(false);
    }
  }

  async function award(i: number) {
    if (!wallet) return;
    try {
      setBusy(true);
      setErr("");
      const data = encodeFunctionData({
        abi: ABI,
        functionName: "awardLowest",
        args: [BigInt(id), i],
      });
      const tx = await sendTx(wallet, data);
      setStatus("Awarded quote #" + i + " - " + tx);
      await load();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  if (!req)
    return (
      <section>
        <p className="muted">Reading request #{id}...</p>
        {err && <p className="err">{err}</p>}
      </section>
    );
  const isCreator =
    wallet && wallet.address.toLowerCase() === req.creator.toLowerCase();
  const closed = now() >= req.deadline;
  const opened = quotes.filter((q) => q.opened);
  const cheapest = opened.length
    ? opened.reduce((a, b) => (a.price <= b.price ? a : b))
    : null;

  return (
    <section>
      <div className="kicker">Request #{req.id}</div>
      <h1>{req.title}</h1>
      <div className="mono muted">
        owner {short(req.creator)} · closes {when(req.deadline)}{" "}
        {closed ? "(closed)" : "(open)"}
      </div>
      <div className="mono muted">spec hash {req.specHash}</div>
      <div className="mono muted">recipients {req.recipients.join(", ")}</div>

      <h2>Quotes</h2>
      {quotes.length === 0 && <p className="muted">No quotes yet.</p>}
      {quotes.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Supplier</th>
              <th>Commitment</th>
              <th>Size</th>
              <th>State</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {quotes.map((q) => (
              <tr key={q.index}>
                <td>{q.index}</td>
                <td className="mono">{q.label || short(q.bidder)}</td>
                <td className="mono">{short(q.commitment)}</td>
                <td className="mono">{q.size} B</td>
                <td>
                  {q.opened ? (
                    <span className="badge open">
                      {q.price.toString()} opened
                    </span>
                  ) : (
                    <span className="badge sealed">sealed</span>
                  )}
                </td>
                <td>
                  {isCreator && closed && !q.opened && (
                    <button
                      className="ghost"
                      disabled={busy || !keys}
                      onClick={() => open(q.index)}
                    >
                      Open
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {!closed && (
        <>
          <h2>Seal a quote</h2>
          <div className="card">
            <div className="row">
              <div style={{ flex: 2 }}>
                <label>Price (minor units)</label>
                <input
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                />
              </div>
              <div style={{ flex: 1 }}>
                <label>Currency</label>
                <input
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                />
              </div>
            </div>
            <label>Note</label>
            <input value={note} onChange={(e) => setNote(e.target.value)} />
            <label>
              Your label (optional; the binding identity is your wallet + key)
            </label>
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={wallet ? wallet.address : "connect a wallet"}
            />
            <div className="row" style={{ marginTop: 12 }}>
              <button onClick={seal} disabled={!wallet || busy}>
                Seal and submit
              </button>
            </div>
            <p className="muted" style={{ marginTop: 8 }}>
              Signing key in this browser:{" "}
              <span className="mono">{signingKeyFingerprint()}</span>
            </p>
          </div>
        </>
      )}

      {closed && isCreator && (
        <>
          <h2>Open and award</h2>
          <div className="card">
            <label>Your keys file (sealtender-keys.json)</label>
            <input
              type="file"
              accept="application/json"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                setKeys(JSON.parse(await f.text()));
              }}
            />
            {keys ? (
              <p className="ok" style={{ marginTop: 8 }}>
                Keys loaded — ready to decrypt.
              </p>
            ) : (
              <p className="muted" style={{ marginTop: 8 }}>
                Decryption happens in this tab. Nothing is uploaded to any
                server.
              </p>
            )}
            {cheapest && !req.awarded && (
              <button onClick={() => award(cheapest.index)} disabled={busy}>
                Award cheapest (quote #{cheapest.index})
              </button>
            )}
            {req.awarded && (
              <p className="ok">Awarded to quote #{req.winner}.</p>
            )}
          </div>
        </>
      )}

      {status && <p className="ok">{status}</p>}
      {err && <p className="err">{err}</p>}
      <p>
        <a onClick={() => go("/verify/" + req.id)}>
          Public verifier for this request
        </a>
      </p>
    </section>
  );
}

function KeysView() {
  const [address, setAddress] = useState(
    "qor1vgw6ykve6pmryuvtypx6w6pwe2a7zn8whfww26",
  );
  const [info, setInfo] = useState<any>(null);
  const [err, setErr] = useState("");
  const [envelopeText, setEnvelopeText] = useState("");
  const [keys, setKeys] = useState<KeysFile | null>(null);
  const [plain, setPlain] = useState("");
  async function check() {
    try {
      setErr("");
      setPlain("");
      const r = await fetch(REST + "/qorechain/pqc/v1/kem/" + address.trim());
      setInfo(await r.json());
    } catch (e: any) {
      setErr(e.message);
    }
  }
  async function openOffline() {
    try {
      setErr("");
      if (!keys) throw new Error("Load a keys file first.");
      const { envelopeFromText } = await import("@qorechain/qoreseal");
      setPlain(
        openQuote(envelopeFromText(envelopeText.trim()), keysFromFile(keys)),
      );
    } catch (e: any) {
      setErr(e.message);
    }
  }
  return (
    <section>
      <div className="kicker">Keys</div>
      <h1>Publish and use a seal key</h1>
      <div className="card">
        <h3>Check an address</h3>
        <label>qor1 address</label>
        <input value={address} onChange={(e) => setAddress(e.target.value)} />
        <div className="row" style={{ marginTop: 10 }}>
          <button onClick={check}>Read the registry</button>
        </div>
        {info && (
          <p className={info.found ? "ok" : "err"}>
            {info.found
              ? "ML-KEM key registered"
              : "No ML-KEM key registered. Run scripts/register-kem.mjs."}
          </p>
        )}
        {info?.key && (
          <p className="mono muted">
            algorithm {info.key.algorithmName ?? info.key.algorithmId} ·
            registered at height {info.key.registeredHeight}
          </p>
        )}
        {err && <p className="err">{err}</p>}
      </div>
      <div className="card">
        <h3>Open an envelope offline</h3>
        <label>Envelope text (qoreseal:...)</label>
        <textarea
          rows={3}
          value={envelopeText}
          onChange={(e) => setEnvelopeText(e.target.value)}
        />
        <label>Keys file</label>
        <input
          type="file"
          accept="application/json"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) setKeys(JSON.parse(await f.text()));
          }}
        />
        {keys ? (
          <p className="ok" style={{ marginTop: 6 }}>
            Keys loaded — ready to decrypt.
          </p>
        ) : (
          <p className="muted" style={{ marginTop: 6 }}>
            Decryption happens in this tab. Nothing is uploaded to any server.
          </p>
        )}
        <div className="row" style={{ marginTop: 10 }}>
          <button onClick={openOffline} disabled={!keys}>
            Decrypt
          </button>
        </div>
        {plain && (
          <pre className="mono" style={{ whiteSpace: "pre-wrap" }}>
            {plain}
          </pre>
        )}
      </div>
      <p className="muted">
        Registration is a script, not a button: it needs a hybrid-signed native
        transaction, which the QoreX EVM wallet cannot produce on its own.
      </p>
    </section>
  );
}

function VerifyView({ id }: { id?: number }) {
  const [reqId, setReqId] = useState(String(id ?? 1));
  const [index, setIndex] = useState("0");
  const [row, setRow] = useState<any>(null);
  const [copy, setCopy] = useState("");
  const [copyResult, setCopyResult] = useState("");
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState("");
  async function check() {
    try {
      setErr("");
      setRow(null);
      const rid = Number(reqId);
      const i = Number(index);
      const q: any = await publicClient.readContract({
        address: CONTRACT,
        abi: ABI,
        functionName: "getQuote",
        args: [BigInt(rid), i],
      });
      const env = await getEnvelope(rid, i);
      const pub = (await publicClient.readContract({
        address: CONTRACT,
        abi: ABI,
        functionName: "getPqPublicKey",
        args: [BigInt(rid), i],
      })) as `0x${string}`;
      const req = await getReq(rid);
      const recomputed = keccak256(env);
      const { envelopeToText } = await import("@qorechain/qoreseal");
      const envText = envelopeToText(hexToBytes(env));

      let award: { state: "none" | "match" | "mismatch"; text: string };
      if (!req.awarded) {
        award = { state: "none", text: "No award recorded yet." };
      } else {
        const all = await getQuotes(rid, req.quoteCount);
        const winner = all.find((x) => x.index === req.winner);
        const openedCount = all.filter((x) => x.opened).length;
        if (!winner || !winner.opened) {
          award = {
            state: "mismatch",
            text: `Recorded winner #${req.winner} is not an opened quote.`,
          };
        } else {
          const cheaper = all.filter(
            (x) =>
              x.opened && x.index !== winner.index && x.price < winner.price,
          );
          award = cheaper.length
            ? {
                state: "mismatch",
                text: `Opened quote #${cheaper[0].index} is cheaper than recorded winner #${winner.index}.`,
              }
            : {
                state: "match",
                text: `Recorded winner #${winner.index} is the cheapest of ${openedCount} opened quote(s).`,
              };
        }
      }

      setRow({
        commitment: q[2],
        recomputed,
        matches:
          String(recomputed).toLowerCase() === String(q[2]).toLowerCase(),
        opened: q[6],
        price: q[4] as bigint,
        plaintextHash: q[5],
        bidder: q[0],
        pubBytes: pub && pub !== "0x" ? (pub.length - 2) / 2 : 0,
        award,
        envText,
      });
    } catch (e: any) {
      setErr(e.message);
    }
  }
  async function checkCopy() {
    if (!row) return;
    const h = keccakOfText(copy);
    setCopyResult(
      String(h).toLowerCase() === String(row.plaintextHash).toLowerCase()
        ? "Match: this is the quote that was recorded on chain."
        : "No match: the recorded opening does not correspond to this text.",
    );
  }
  return (
    <section>
      <div className="kicker">Verifier</div>
      <h1>Check a quote</h1>
      <p className="muted">
        No wallet needed. Recomputes the commitment from the ciphertext stored
        on chain, then lets a supplier check the recorded opening against their
        own copy.
      </p>
      <div className="card">
        <div className="row">
          <div style={{ flex: 1 }}>
            <label>Request</label>
            <input value={reqId} onChange={(e) => setReqId(e.target.value)} />
          </div>
          <div style={{ flex: 1 }}>
            <label>Quote index</label>
            <input value={index} onChange={(e) => setIndex(e.target.value)} />
          </div>
          <button onClick={check}>Check</button>
        </div>
        {err && <p className="err">{err}</p>}
        {row && (
          <div style={{ marginTop: 12 }}>
            <p className={row.matches ? "ok" : "err"}>
              {row.matches
                ? "Commitment matches the stored envelope."
                : "MISMATCH: the stored envelope does not hash to the commitment."}
            </p>
            <p className="mono muted">supplier {short(row.bidder)}</p>
            <p className="mono muted">commitment {row.commitment}</p>
            <p className="mono muted">recomputed {row.recomputed}</p>
            <p className="mono muted">
              opening{" "}
              {row.opened
                ? row.price.toString() + " recorded, hash " + row.plaintextHash
                : "not opened"}
            </p>
            <p className="mono muted">
              ML-DSA-87 public key{" "}
              {row.pubBytes
                ? row.pubBytes +
                  " bytes" +
                  (row.pubBytes === 2592 ? " (expected size)" : "")
                : "not stored"}
            </p>
            <p className="muted">
              The quote signature was checked by pqcVerify (0x…0a01) inside
              submitQuote. It is not stored on chain, so it cannot be re-checked
              here.
            </p>
            <p
              className={
                row.award.state === "mismatch"
                  ? "err"
                  : row.award.state === "match"
                    ? "ok"
                    : "muted"
              }
            >
              Award: {row.award.text}
            </p>
            {row.envText && (
              <div style={{ marginTop: 8 }}>
                <label>
                  Envelope text (for offline opening on the Keys page) — this is
                  the real ciphertext fetched from the chain; it is unique to
                  this quote, this seal and these recipients.
                </label>
                <textarea
                  readOnly
                  rows={3}
                  className="mono"
                  style={{ width: "100%" }}
                  value={row.envText}
                  onFocus={(e) => e.currentTarget.select()}
                />
                <div className="row" style={{ marginTop: 6 }}>
                  <button
                    className="ghost"
                    onClick={() => {
                      navigator.clipboard?.writeText(row.envText);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    }}
                  >
                    {copied ? "Copied" : "Copy envelope text"}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
        {row?.opened && (
          <div style={{ marginTop: 12 }}>
            <h3>Supplier: check your own copy</h3>
            <textarea
              rows={3}
              value={copy}
              onChange={(e) => setCopy(e.target.value)}
              placeholder='{"request":1,"supplier":"0x...","price":"18450000",...}'
            />
            <div className="row" style={{ marginTop: 8 }}>
              <button className="ghost" onClick={checkCopy}>
                Compare with the record
              </button>
            </div>
            {copyResult && (
              <p className={copyResult.startsWith("Match") ? "ok" : "err"}>
                {copyResult}
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

export default function App() {
  const [hash, setHash] = useState(window.location.hash);
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    const on = () => {
      setHash(window.location.hash);
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);

  // Keep the connected account/network in sync with QoreX.
  useEffect(() => {
    if (!wallet) return;
    const off = watchWallet(wallet, {
      onAccounts: (accounts) => {
        if (!accounts.length) {
          setWallet(null);
          setErr("QoreX disconnected.");
          return;
        }
        setWallet((w) =>
          w ? { ...w, address: accounts[0] as `0x${string}` } : w,
        );
      },
      onChainChanged: (chainHex) => {
        if (chainHex !== CHAIN_HEX.toLowerCase()) {
          setWallet(null);
          setErr(
            "Wrong network. Switch QoreX to QoreChain Testnet (chain 9800).",
          );
        }
      },
    });
    return off;
  }, [wallet?.address, wallet?.provider]);

  const parts = hash.replace(/^#\/?/, "").split("/");
  const page = parts[0] || "";

  async function doConnect() {
    try {
      const w = await connect();
      setWallet(w);
      setErr("");
    } catch (e: any) {
      setErr(e.message);
    }
  }

  return (
    <div className="wrap">
      <header className="top">
        <div>
          <div className="kicker">QoreChain testnet · Encrypted Apps</div>
          <a className="wordmark" onClick={() => go("/app")}>
            Seal<em>Tender</em>
          </a>
        </div>
        <nav>
          <a onClick={() => go("/app")}>Requests</a>
          <a onClick={() => go("/new")}>New</a>
          <a onClick={() => go("/keys")}>Keys</a>
          <a onClick={() => go("/verify")}>Verify</a>
        </nav>
        <div className="wallet" onClick={doConnect}>
          {wallet ? short(wallet.address) : "Connect QoreX"}
        </div>
      </header>

      {err && <p className="err">{err}</p>}
      {page === "" && <Landing wallet={wallet} onConnect={doConnect} />}
      {page === "app" && <Board />}
      {page === "new" && <NewRequest wallet={wallet} />}
      {page === "request" && parts[1] && (
        <RequestView id={Number(parts[1])} wallet={wallet} />
      )}
      {page === "keys" && <KeysView />}
      {page === "verify" && (
        <VerifyView id={parts[1] ? Number(parts[1]) : undefined} />
      )}

      <footer>
        <span>SealTender · ML-KEM-1024 · ML-DSA-87</span>
        <span>qorechain-diana · chain 9800</span>
      </footer>
    </div>
  );
}
