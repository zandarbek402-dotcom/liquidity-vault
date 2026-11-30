/**
 * Liquidity Vault веб-интерфейсі: әмиян қосу, vault күйі, депозит / шығару.
 * Тәуелділіктер CDN-нен (esm.sh) жүктеледі — build қадамы қажет емес.
 */
import { Buffer } from "https://esm.sh/buffer@6.0.3";
globalThis.Buffer = globalThis.Buffer ?? Buffer;

const web3 = await import("https://esm.sh/@solana/web3.js@1.95.3");
const { createVaultClient, DEFAULT_PROGRAM_ID } = await import("./client.js");
const core = await import("./core.js");

const { Connection, Transaction, ComputeBudgetProgram, LAMPORTS_PER_SOL, PublicKey } = web3;
const { formatAmount, parseAmount, sharesForDeposit, assetsForShares, validateDeposit, validateWithdraw } =
  core;

const CLUSTERS = {
  devnet: "https://api.devnet.solana.com",
  localnet: "http://127.0.0.1:8899",
};
const $ = (id) => document.getElementById(id);

// ── Баптаулар: URL ?mint=&program=&cluster= → localStorage → devnet-state ──
const store = {
  get(k) {
    try {
      return localStorage.getItem(`lv:${k}`);
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(`lv:${k}`, v);
    } catch {
      /* storage жоқ болуы мүмкін */
    }
  },
};
const params = new URLSearchParams(location.search);
const settings = {
  cluster: params.get("cluster") ?? store.get("cluster") ?? "devnet",
  program: params.get("program") ?? store.get("program") ?? DEFAULT_PROGRAM_ID,
  mint: params.get("mint") ?? store.get("mint") ?? "",
};
if (!settings.mint) {
  // `yarn app` сервері 11-апта скрипті жасаған scripts/.devnet-state.json-ды береді
  try {
    const s = await (await fetch("./devnet-state.json")).json();
    settings.mint = s.mintA ?? "";
  } catch {
    /* статикалық хостингте бұл файл жоқ — минтті қолмен енгізу керек */
  }
}

$("cluster").value = settings.cluster;
$("program").value = settings.program;
$("mint").value = settings.mint;

// ── Күй ─────────────────────────────────────────────────────────────────────
let connection;
let client;
let state = null;
let wallet = null; // Phantom / Solflare / Backpack provider
let owner = null; // PublicKey
let busy = false;

function setup() {
  connection = new Connection(CLUSTERS[settings.cluster], "confirmed");
  client = createVaultClient(web3, connection, settings.program);
  $("airdrop").classList.toggle("hidden", !owner);
}

function notice(text, kind = "") {
  const n = $("notice");
  n.textContent = text;
  n.className = `notice ${kind}`;
  n.classList.toggle("hidden", !text);
}

const explorer = (sig) => {
  const c =
    settings.cluster === "localnet"
      ? `custom&customUrl=${encodeURIComponent(CLUSTERS.localnet)}`
      : settings.cluster;
  return `https://explorer.solana.com/tx/${sig}?cluster=${c}`;
};
const short = (k) => {
  const s = k.toString();
  return `${s.slice(0, 4)}…${s.slice(-4)}`;
};

function log(text, sig, isErr = false) {
  const ul = $("log");
  if (ul.firstElementChild?.classList.contains("muted")) ul.innerHTML = "";
  const li = document.createElement("li");
  const time = new Date().toLocaleTimeString();
  li.innerHTML = `<span class="muted">${time}</span> `;
  const span = document.createElement("span");
  span.textContent = text;
  if (isErr) span.className = "err";
  li.append(span);
  if (sig) {
    const a = document.createElement("a");
    a.href = explorer(sig);
    a.target = "_blank";
    a.rel = "noopener";
    a.textContent = ` ${short(sig)} ↗`;
    li.append(a);
  }
  ul.prepend(li);
}

// ── Әмиян ───────────────────────────────────────────────────────────────────
function detectWallet() {
  return window.phantom?.solana ?? window.solflare ?? window.backpack ?? window.solana ?? null;
}

async function connectWallet() {
  if (owner) {
    await wallet.disconnect?.();
    wallet = null;
    owner = null;
    $("connect").textContent = "Әмиянды қосу";
    setup();
    return refresh();
  }
  wallet = detectWallet();
  if (!wallet) {
    notice("Әмиян табылмады. Phantom (phantom.app) немесе Solflare кеңейтімін орнатыңыз.", "err");
    return;
  }
  try {
    await wallet.connect();
    owner = new PublicKey(wallet.publicKey.toString());
    $("connect").textContent = `${short(owner)} · шығу`;
    wallet.on?.("accountChanged", (pk) => {
      owner = pk ? new PublicKey(pk.toString()) : null;
      refresh();
    });
    setup();
    notice("");
    await refresh();
  } catch (e) {
    notice(`Қосылу тоқтатылды: ${e.message ?? e}`, "err");
  }
}

async function sendTx(ixs, label) {
  if (!owner) throw new Error("Алдымен әмиянды қосыңыз");
  const tx = new Transaction().add(ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }), ...ixs);
  tx.feePayer = owner;
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;

  // Транзакцияны алдын ала симуляциялау — қатені әмиян терезесіне дейін көрсету
  const sim = await connection.simulateTransaction(tx);
  if (sim.value.err) {
    const name = core.vaultErrorFromLogs((sim.value.logs ?? []).join("\n"));
    throw new Error(name ? core.ERROR_TEXT[name] ?? name : JSON.stringify(sim.value.err));
  }

  const signed = await wallet.signTransaction(tx);
  const sig = await connection.sendRawTransaction(signed.serialize());
  log(`${label}: жіберілді…`, sig);
  const res = await connection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
  if (res.value.err) throw new Error(`Транзакция қатемен аяқталды: ${JSON.stringify(res.value.err)}`);
  log(`${label}: расталды ✓`, sig);
  return sig;
}

// ── Күйді оқу және көрсету ──────────────────────────────────────────────────
async function refresh() {
  if (!settings.mint) {
    notice("Vault токенінің минтін енгізіп, «Жүктеу» батырмасын басыңыз.");
    return;
  }
  try {
    new PublicKey(settings.mint);
  } catch {
    notice("Минт адресі дұрыс емес", "err");
    return;
  }
  try {
    state = await client.fetchState(settings.mint, owner);
  } catch (e) {
    notice(`RPC қатесі: ${e.message ?? e}`, "err");
    return;
  }
  if (!state.exists) {
    notice(`Бұл минт үшін vault табылмады (${settings.cluster}). Минтті және Program ID-ні тексеріңіз.`, "err");
    render();
    return;
  }
  if (!$("notice").classList.contains("ok")) notice("");
  render();
}

function render() {
  const ok = state?.exists;
  const d = ok ? state.decimals : 0;
  const fmt = (v) => (ok ? formatAmount(v, d, 4) : "—");
  const cfg = ok ? state.config : null;

  $("tvl").textContent = ok ? fmt(cfg.totalAssets) : "—";
  $("price").textContent = ok ? core.sharePrice(cfg.totalAssets, state.totalShares).toFixed(6) : "—";
  $("liquid").textContent = ok ? fmt(state.vaultLiquidity) : "—";
  $("allocated").textContent = ok ? (state.strategy ? fmt(state.strategy.allocated) : "0") : "—";
  $("cap").textContent = ok ? (cfg.depositCap === 0n ? "шексіз" : fmt(cfg.depositCap)) : "—";
  $("status").innerHTML = ok
    ? cfg.paused
      ? '<span class="pill bad">Тоқтатылған</span>'
      : '<span class="pill ok">Белсенді</span>'
    : "—";

  // Пайдаланушы
  const u = ok ? state.user : null;
  $("me").textContent = owner ? owner.toString() : "қосылмаған";
  $("myTokens").textContent = u ? fmt(u.tokenBalance) : "—";
  $("myShares").textContent = u ? fmt(u.shareBalance) : "—";
  if (u && state.totalShares > 0n) {
    $("myValue").textContent = `${fmt(assetsForShares(u.shareBalance, cfg.totalAssets, state.totalShares))} токен`;
    $("myPct").textContent = `${((Number(u.shareBalance) / Number(state.totalShares)) * 100).toFixed(2)}%`;
  } else {
    $("myValue").textContent = u ? "0" : "—";
    $("myPct").textContent = u ? "0%" : "—";
  }
  $("airdrop").classList.toggle("hidden", !owner);

  // Стратегия
  const s = ok ? state.strategy : null;
  const pool = ok ? state.pool : null;
  $("stratState").textContent = !ok ? "—" : s ? "Raydium CLMM пулына қосылған" : "Әлі құрылмаған (week11:setup)";
  $("pool").textContent = s ? client.toPubkey(s.poolState).toString() : "—";
  if (pool) {
    const price = core.sqrtPriceX64ToPrice(pool.sqrtPriceX64, pool.decimals0, pool.decimals1);
    $("poolPrice").textContent = `${price.toPrecision(6)} (token1/token0) · tick ${pool.tickCurrent}`;
  } else {
    $("poolPrice").textContent = "—";
  }
  const st = core.positionStatus(s, pool?.tickCurrent);
  if (s && st !== "none") {
    const lo = pool ? core.tickToPrice(s.tickLower, pool.decimals0, pool.decimals1).toPrecision(5) : "";
    const hi = pool ? core.tickToPrice(s.tickUpper, pool.decimals0, pool.decimals1).toPrecision(5) : "";
    $("range").textContent = `tick [${s.tickLower}; ${s.tickUpper})${pool ? ` · баға ${lo} – ${hi}` : ""}`;
  } else {
    $("range").textContent = "—";
  }
  $("rangeState").innerHTML = {
    none: '<span class="pill idle">Позиция жоқ</span>',
    "in-range": '<span class="pill ok">🟢 Диапазон ішінде — комиссия жиналып жатыр</span>',
    "out-of-range": '<span class="pill bad">🔴 Диапазоннан тыс — rebalance керек</span>',
    unknown: '<span class="pill idle">Белгісіз</span>',
  }[st];

  updatePreviews();
}

// ── Депозит / шығару ────────────────────────────────────────────────────────
function updatePreviews() {
  const ok = state?.exists;
  const dp = $("depositPreview");
  const wp = $("withdrawPreview");
  dp.classList.remove("err");
  wp.classList.remove("err");
  $("depositBtn").disabled = !ok || !owner || busy;
  $("withdrawBtn").disabled = !ok || !owner || busy;
  if (!ok) return;
  const { config: cfg, decimals: d, totalShares } = state;

  const dv = $("depositAmount").value;
  if (dv) {
    try {
      const amount = parseAmount(dv, d);
      const err = validateDeposit({
        amount,
        totalAssets: cfg.totalAssets,
        totalShares,
        depositCap: cfg.depositCap,
        paused: cfg.paused,
        balance: state.user?.tokenBalance,
      });
      if (err) throw new Error(core.ERROR_TEXT[err] ?? err);
      dp.textContent = `Аласыз: ≈ ${formatAmount(sharesForDeposit(amount, cfg.totalAssets, totalShares), d, 6)} share`;
    } catch (e) {
      dp.textContent = e.message;
      dp.classList.add("err");
      $("depositBtn").disabled = true;
    }
  } else dp.textContent = "Аласыз: — share";

  const wv = $("withdrawAmount").value;
  if (wv) {
    try {
      const shares = parseAmount(wv, d);
      const err = validateWithdraw({
        shares,
        totalAssets: cfg.totalAssets,
        totalShares,
        shareBalance: state.user?.shareBalance ?? 0n,
        vaultLiquidity: state.vaultLiquidity,
      });
      if (err) throw new Error(core.ERROR_TEXT[err] ?? err);
      wp.textContent = `Қайтарылады: ≈ ${formatAmount(assetsForShares(shares, cfg.totalAssets, totalShares), d, 6)} токен`;
    } catch (e) {
      wp.textContent = e.message;
      wp.classList.add("err");
      $("withdrawBtn").disabled = true;
    }
  } else wp.textContent = "Қайтарылады: — токен";
}

async function run(label, fn) {
  if (busy) return;
  busy = true;
  updatePreviews();
  try {
    await fn();
    notice(`${label} сәтті орындалды ✓`, "ok");
  } catch (e) {
    const msg = e.message ?? String(e);
    log(`${label}: ${msg}`, null, true);
    notice(`${label}: ${msg}`, "err");
  } finally {
    busy = false;
    await refresh();
  }
}

async function onDeposit(ev) {
  ev.preventDefault();
  await run("Депозит", async () => {
    if (!state.user.tokenAccountExists) throw new Error("Әмиянда бұл токеннің аккаунты жоқ");
    const amount = parseAmount($("depositAmount").value, state.decimals);
    const ixs = [];
    // Бірінші рет: пайдаланушы позициясын (PDA) сол транзакцияда ашамыз
    if (!state.user.position) ixs.push(client.instructions.initUser(owner, settings.mint));
    ixs.push(client.instructions.deposit(owner, settings.mint, amount));
    await sendTx(ixs, "Депозит");
    $("depositAmount").value = "";
  });
}

async function onWithdraw(ev) {
  ev.preventDefault();
  await run("Шығару", async () => {
    const shares = parseAmount($("withdrawAmount").value, state.decimals);
    await sendTx([client.instructions.withdraw(owner, settings.mint, shares)], "Шығару");
    $("withdrawAmount").value = "";
  });
}

async function onAirdrop() {
  await run("Airdrop", async () => {
    const sig = await connection.requestAirdrop(owner, LAMPORTS_PER_SOL);
    await connection.confirmTransaction(sig, "confirmed");
    log("+1 SOL airdrop", sig);
  });
}

// ── Оқиғалар ────────────────────────────────────────────────────────────────
$("connect").onclick = connectWallet;
$("load").onclick = () => {
  settings.mint = $("mint").value.trim();
  settings.program = $("program").value.trim() || DEFAULT_PROGRAM_ID;
  store.set("mint", settings.mint);
  store.set("program", settings.program);
  setup();
  refresh();
};
$("cluster").onchange = () => {
  settings.cluster = $("cluster").value;
  store.set("cluster", settings.cluster);
  setup();
  refresh();
};
document.querySelectorAll(".tab").forEach((t) => {
  t.onclick = () => {
    document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("active", x === t));
    $("depositForm").classList.toggle("hidden", t.dataset.tab !== "deposit");
    $("withdrawForm").classList.toggle("hidden", t.dataset.tab !== "withdraw");
  };
});
$("depositAmount").oninput = updatePreviews;
$("withdrawAmount").oninput = updatePreviews;
$("depositMax").onclick = () => {
  if (!state?.user) return;
  $("depositAmount").value = formatAmount(state.user.tokenBalance, state.decimals).replace(/ /g, "");
  updatePreviews();
};
$("withdrawMax").onclick = () => {
  if (!state?.user) return;
  $("withdrawAmount").value = formatAmount(state.user.shareBalance, state.decimals).replace(/ /g, "");
  updatePreviews();
};
$("depositForm").onsubmit = onDeposit;
$("withdrawForm").onsubmit = onWithdraw;
$("airdrop").onclick = onAirdrop;

// Әмиян бұрын рұқсат берген болса — үнсіз қайта қосылу
setup();
const w = detectWallet();
if (w?.connect) {
  w.connect({ onlyIfTrusted: true })
    .then(() => {
      wallet = w;
      owner = new PublicKey(w.publicKey.toString());
      $("connect").textContent = `${short(owner)} · шығу`;
      refresh();
    })
    .catch(() => {});
}
refresh();
setInterval(() => !busy && state?.exists && refresh(), 15_000);
