/**
 * Liquidity Vault — фронтендтің таза (dependency-free) логикасы.
 *
 * Мұнда тек байттармен жұмыс: Anchor дискриминаторлары, нұсқаулық деректерін
 * кодтау, аккаунттарды декодтау және share-математика (Rust `math.rs`-тің көшірмесі).
 * Браузерде де, Node-та да бірдей жұмыс істейді, сондықтан `node --test` арқылы
 * желісіз тексеріледі.
 */

// ── Anchor дискриминаторлары: sha256("global:<ix>")[0..8], sha256("account:<Name>")[0..8]
const hex = (h) => Uint8Array.from(h.match(/../g).map((b) => parseInt(b, 16)));

export const IX_DISCRIMINATOR = {
  initialize_vault: hex("30bfa32c47813fa4"),
  init_user: hex("0e33449fed4e9e66"),
  deposit: hex("f223c68952e1f2b6"),
  withdraw: hex("b712469c946da122"),
};

export const ACCOUNT_DISCRIMINATOR = {
  VaultConfig: hex("63562bd8b866774d"),
  UserPosition: hex("fbf8d1f553ea111b"),
  Strategy: hex("ae6e2777526aa966"),
};

// ── PDA seed-тер (constants.rs-пен бірдей)
const utf8 = (s) => new TextEncoder().encode(s);
export const SEEDS = {
  vaultConfig: utf8("vault_config"),
  shareMint: utf8("share_mint"),
  vaultToken: utf8("vault_token"),
  userPosition: utf8("user_position"),
  strategy: utf8("strategy"),
  vaultAuthority: utf8("vault_authority"),
  strategyToken: utf8("strategy_token"),
};

export const U64_MAX = (1n << 64n) - 1n;

// ── Кодтау ──────────────────────────────────────────────────────────────────
export function encodeU64(value) {
  const v = BigInt(value);
  if (v < 0n || v > U64_MAX) throw new RangeError(`u64 ауқымынан тыс: ${value}`);
  const out = new Uint8Array(8);
  new DataView(out.buffer).setBigUint64(0, v, true);
  return out;
}

function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** Нұсқаулық деректері: дискриминатор + Borsh аргументтер */
export const ixData = {
  initializeVault: (depositCap) => concat(IX_DISCRIMINATOR.initialize_vault, encodeU64(depositCap)),
  initUser: () => IX_DISCRIMINATOR.init_user.slice(),
  deposit: (amount) => concat(IX_DISCRIMINATOR.deposit, encodeU64(amount)),
  withdraw: (shares) => concat(IX_DISCRIMINATOR.withdraw, encodeU64(shares)),
};

// ── Декодтау ────────────────────────────────────────────────────────────────
class Reader {
  constructor(data, offset = 0) {
    this.data = data instanceof Uint8Array ? data : new Uint8Array(data);
    this.view = new DataView(this.data.buffer, this.data.byteOffset, this.data.byteLength);
    this.o = offset;
  }
  need(n) {
    if (this.o + n > this.data.length) throw new RangeError("Аккаунт деректері тым қысқа");
  }
  pubkey() {
    this.need(32);
    const k = this.data.slice(this.o, this.o + 32);
    this.o += 32;
    return k;
  }
  u8() {
    this.need(1);
    return this.data[this.o++];
  }
  bool() {
    return this.u8() !== 0;
  }
  u16() {
    this.need(2);
    const v = this.view.getUint16(this.o, true);
    this.o += 2;
    return v;
  }
  i32() {
    this.need(4);
    const v = this.view.getInt32(this.o, true);
    this.o += 4;
    return v;
  }
  u64() {
    this.need(8);
    const v = this.view.getBigUint64(this.o, true);
    this.o += 8;
    return v;
  }
  i64() {
    this.need(8);
    const v = this.view.getBigInt64(this.o, true);
    this.o += 8;
    return v;
  }
  u128() {
    const lo = this.u64();
    const hi = this.u64();
    return (hi << 64n) | lo;
  }
  skip(n) {
    this.need(n);
    this.o += n;
    return this;
  }
}

function checkDiscriminator(data, name) {
  const d = ACCOUNT_DISCRIMINATOR[name];
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (bytes.length < 8 || !d.every((b, i) => bytes[i] === b)) {
    throw new Error(`Аккаунт ${name} емес (дискриминатор сәйкес келмейді)`);
  }
}

/** state.rs → VaultConfig */
export function decodeVaultConfig(data) {
  checkDiscriminator(data, "VaultConfig");
  const r = new Reader(data, 8);
  return {
    authority: r.pubkey(),
    tokenMint: r.pubkey(),
    shareMint: r.pubkey(),
    vaultTokenAccount: r.pubkey(),
    totalAssets: r.u64(),
    depositCap: r.u64(),
    paused: r.bool(),
    bump: r.u8(),
    shareMintBump: r.u8(),
    vaultTokenBump: r.u8(),
  };
}

/** state.rs → UserPosition */
export function decodeUserPosition(data) {
  checkDiscriminator(data, "UserPosition");
  const r = new Reader(data, 8);
  return {
    owner: r.pubkey(),
    vault: r.pubkey(),
    deposited: r.u64(),
    shares: r.u64(),
    lastUpdate: r.i64(),
    bump: r.u8(),
  };
}

/** state.rs → Strategy */
export function decodeStrategy(data) {
  checkDiscriminator(data, "Strategy");
  const r = new Reader(data, 8);
  return {
    vault: r.pubkey(),
    poolState: r.pubkey(),
    mintA: r.pubkey(),
    mintB: r.pubkey(),
    tokenA: r.pubkey(),
    tokenB: r.pubkey(),
    positionNftMint: r.pubkey(),
    tickLower: r.i32(),
    tickUpper: r.i32(),
    allocated: r.u64(),
    authorityBump: r.u8(),
    bump: r.u8(),
  };
}

/** SPL Token Mint: supply (offset 36), decimals (offset 44) */
export function decodeMint(data) {
  const r = new Reader(data, 36);
  return { supply: r.u64(), decimals: r.u8() };
}

/** SPL Token Account: mint (0), owner (32), amount (64) */
export function decodeTokenAccount(data) {
  const r = new Reader(data);
  return { mint: r.pubkey(), owner: r.pubkey(), amount: r.u64() };
}

/**
 * Raydium CLMM PoolState-тің бізге керек бөлігі:
 * disc(8) bump(1) amm_config owner mint0 mint1 vault0 vault1 observation (7×32)
 * mint_decimals_0 mint_decimals_1 tick_spacing liquidity sqrt_price_x64 tick_current
 */
export function decodeClmmPool(data) {
  const r = new Reader(data, 9);
  r.skip(32 * 2);
  const mint0 = r.pubkey();
  const mint1 = r.pubkey();
  r.skip(32 * 3);
  return {
    mint0,
    mint1,
    decimals0: r.u8(),
    decimals1: r.u8(),
    tickSpacing: r.u16(),
    liquidity: r.u128(),
    sqrtPriceX64: r.u128(),
    tickCurrent: r.i32(),
  };
}

// ── Share-математика (math.rs-тің дәл көшірмесі, BigInt-те, төмен дөңгелектеу) ──
export function sharesForDeposit(amount, totalAssets, totalShares) {
  const [a, ta, ts] = [BigInt(amount), BigInt(totalAssets), BigInt(totalShares)];
  if (ts === 0n || ta === 0n) return a;
  const s = (a * ts) / ta;
  if (s > U64_MAX) throw new RangeError("MathOverflow");
  return s;
}

export function assetsForShares(shares, totalAssets, totalShares) {
  const [s, ta, ts] = [BigInt(shares), BigInt(totalAssets), BigInt(totalShares)];
  if (ts === 0n) throw new RangeError("InsufficientShares");
  const a = (s * ta) / ts;
  if (a > U64_MAX) throw new RangeError("MathOverflow");
  return a;
}

/**
 * Депозитті on-chain жібермей тұрып тексеру — бағдарлама қайтаратын қатемен бірдей.
 * Қате болса — VaultError атауын қайтарады, әйтпесе null.
 */
export function validateDeposit({ amount, totalAssets, totalShares, depositCap, paused, balance }) {
  const a = BigInt(amount);
  if (a <= 0n) return "ZeroAmount";
  if (paused) return "VaultPaused";
  if (BigInt(depositCap) > 0n && BigInt(totalAssets) + a > BigInt(depositCap)) {
    return "DepositCapExceeded";
  }
  if (sharesForDeposit(a, totalAssets, totalShares) === 0n) return "ZeroShares";
  if (balance !== undefined && a > BigInt(balance)) return "InsufficientBalance";
  return null;
}

export function validateWithdraw({ shares, totalAssets, totalShares, shareBalance, vaultLiquidity }) {
  const s = BigInt(shares);
  if (s <= 0n) return "ZeroAmount";
  if (s > BigInt(shareBalance)) return "InsufficientShares";
  const out = assetsForShares(s, totalAssets, totalShares);
  if (out === 0n) return "ZeroAmount";
  if (vaultLiquidity !== undefined && out > BigInt(vaultLiquidity)) return "InsufficientLiquidity";
  return null;
}

// ── UI форматтау ────────────────────────────────────────────────────────────
/** "12.5" → 12500000n (decimals = 6). Артық бөлшек цифрлар — қате. */
export function parseAmount(text, decimals) {
  const s = String(text).trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(s)) throw new Error("Сан енгізіңіз");
  const [int, frac = ""] = s.split(".");
  if (frac.length > decimals) throw new Error(`Ең көбі ${decimals} ондық таңба`);
  const v = BigInt(int + frac.padEnd(decimals, "0"));
  if (v > U64_MAX) throw new Error("Тым үлкен сан");
  return v;
}

/** 12500000n → "12.5" */
export function formatAmount(raw, decimals, maxFrac = decimals) {
  const v = BigInt(raw);
  const base = 10n ** BigInt(decimals);
  const int = v / base;
  let frac = (v % base).toString().padStart(decimals, "0").slice(0, maxFrac).replace(/0+$/, "");
  const intStr = int.toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return frac ? `${intStr}.${frac}` : intStr;
}

/** 1 share неше токенге тең (decimals бірдей) */
export function sharePrice(totalAssets, totalShares) {
  const ta = Number(totalAssets);
  const ts = Number(totalShares);
  return ts === 0 ? 1 : ta / ts;
}

/** Raydium sqrt_price_x64 → token1/token0 бағасы (decimals ескеріледі) */
export function sqrtPriceX64ToPrice(sqrtPriceX64, decimals0, decimals1) {
  const sqrt = Number(BigInt(sqrtPriceX64)) / 2 ** 64;
  return sqrt * sqrt * 10 ** (decimals0 - decimals1);
}

/** tick → баға: 1.0001^tick (decimals ескеріледі) */
export function tickToPrice(tick, decimals0, decimals1) {
  return Math.pow(1.0001, tick) * 10 ** (decimals0 - decimals1);
}

/** Позиция күйі: "none" | "in-range" | "out-of-range" */
export function positionStatus(strategy, tickCurrent) {
  if (!strategy || strategy.positionNftMint.every((b) => b === 0)) return "none";
  if (tickCurrent === undefined) return "unknown";
  return tickCurrent >= strategy.tickLower && tickCurrent < strategy.tickUpper
    ? "in-range"
    : "out-of-range";
}

/** Anchor қатесінің кодын (6000+) атауға айналдыру — errors.rs ретімен */
export const VAULT_ERRORS = [
  "ZeroAmount",
  "VaultPaused",
  "DepositCapExceeded",
  "MathOverflow",
  "ZeroShares",
  "InsufficientShares",
  "Unauthorized",
  "InvalidRaydiumAccount",
  "PoolMintMismatch",
  "InsufficientStrategyBalance",
  "SlippageNotSet",
  "SlippageExceeded",
  "PositionAlreadyOpen",
  "NoOpenPosition",
  "InvalidTickRange",
];

export function vaultErrorFromLogs(text) {
  const m = /custom program error: 0x([0-9a-f]+)/i.exec(String(text));
  if (!m) return null;
  const code = parseInt(m[1], 16);
  return code >= 6000 ? VAULT_ERRORS[code - 6000] ?? `Error ${code}` : null;
}

export const ERROR_TEXT = {
  ZeroAmount: "Сома нөлден үлкен болуы керек",
  VaultPaused: "Vault уақытша тоқтатылған (депозит жабық)",
  DepositCapExceeded: "Депозит лимитінен асып кетеді",
  ZeroShares: "Сома тым аз — share саны 0 болады",
  InsufficientShares: "Share жеткіліксіз",
  InsufficientBalance: "Әмиянда токен жеткіліксіз",
  InsufficientLiquidity: "Vault-та бос токен жеткіліксіз (бөлігі стратегияда)",
  Unauthorized: "Бұл әрекетті тек vault әкімшісі жасай алады",
  MathOverflow: "Сан тым үлкен",
};
