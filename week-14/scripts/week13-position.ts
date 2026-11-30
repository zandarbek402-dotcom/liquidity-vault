/**
 * 13-апта: vault атынан Raydium CLMM позициясын басқару.
 *
 *   yarn week13 open [ауқым%=5] [VLTA_саны=1000]   # ағымдағы баға ± ауқым
 *   yarn week13 status                              # диапазон, баға, ликвидтілік
 *   yarn week13 collect                             # комиссияларды жинау (liquidity = 0)
 *   yarn week13 close                               # барлық ликвидтілікті алып, позицияны жабу
 *   yarn week13 rebalance [ауқым%=5]                # баға диапазоннан шықса — жауып, жаңадан ашу
 *
 * Позиция NFT-сінің иесі — vault_authority PDA. Барлық Raydium операциялары
 * бағдарламаның open_position / decrease_liquidity / close_position нұсқаулықтары
 * арқылы CPI-мен орындалады.
 */
import { BN } from "@coral-xyz/anchor";
import {
  ComputeBudgetProgram,
  Keypair,
  PublicKey,
  SYSVAR_RENT_PUBKEY,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  getAccount,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { PoolUtils, PositionInfoLayout, PositionUtils, TickUtils } from "@raydium-io/raydium-sdk-v2";
import Decimal from "decimal.js";
import {
  MEMO_PROGRAM_ID,
  METADATA_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  clmmPdas,
  connection,
  explorer,
  getRaydium,
  meta,
  program,
  requireState,
  tickArrayStart,
  vaultPdas,
  wallet,
} from "./common";

const CU = ComputeBudgetProgram.setComputeUnitLimit({ units: 600_000 });
const SLIPPAGE = 0.01;

// ── Контекст: пул + vault PDA-лары ──────────────────────────────────────────
async function load() {
  const s = requireState("mintA", "mintB", "poolId");
  const mintA = new PublicKey(s.mintA);
  const mintB = new PublicKey(s.mintB);
  const pool = new PublicKey(s.poolId);
  const p = vaultPdas(mintA, mintB);
  const raydium = await getRaydium();
  const rpc = await raydium.clmm.getPoolInfoFromRpc(s.poolId);
  const strategy = await program.account.strategy.fetch(p.strategy);

  // Raydium-ның token0/token1 → біздің стратегия аккаунттары
  const mint0IsA = rpc.poolInfo.mintA.address === mintA.toBase58();
  const token0 = mint0IsA ? p.tokenA : p.tokenB!;
  const token1 = mint0IsA ? p.tokenB! : p.tokenA;
  return { s, mintA, mintB, pool, p, raydium, rpc, strategy, token0, token1, mint0IsA };
}
type Ctx = Awaited<ReturnType<typeof load>>;

const opAccounts = (c: Ctx) => ({
  authority: wallet.publicKey,
  vaultConfig: c.p.vaultConfig,
  strategy: c.p.strategy,
  vaultAuthority: c.p.vaultAuthority,
  tokenA: c.p.tokenA,
  tokenB: c.p.tokenB!,
  clmmProgram: c.rpc.poolInfo.programId,
});

const hasPosition = (c: Ctx) => !c.strategy.positionNftMint.equals(PublicKey.default);

async function balances(c: Ctx) {
  const a = await getAccount(connection, c.p.tokenA);
  const b = await getAccount(connection, c.p.tokenB!);
  return { a: Number(a.amount) / 1e6, b: Number(b.amount) / 1e6 };
}

// ── status ──────────────────────────────────────────────────────────────────
async function status(c: Ctx) {
  const tick = c.rpc.computePoolInfo.tickCurrent;
  console.log(`Пул: ${c.pool.toBase58()}`);
  console.log(`Баға (token1 / token0): ${c.rpc.poolInfo.price}  · ағымдағы тик: ${tick}`);
  const bal = await balances(c);
  console.log(`Стратегия балансы: ${bal.a} VLTA, ${bal.b} VLTB`);
  if (!hasPosition(c)) {
    console.log("Позиция жоқ.");
    return;
  }
  const { tickLower, tickUpper } = c.strategy;
  const inRange = tick >= tickLower && tick < tickUpper;
  const pos = await readPosition(c.strategy.positionNftMint);
  console.log(`Позиция NFT: ${c.strategy.positionNftMint.toBase58()}`);
  console.log(`Диапазон: [${tickLower}, ${tickUpper})  · ликвидтілік: ${pos.liquidity.toString()}`);
  console.log(inRange ? "🟢 Баға диапазон ішінде — комиссия жиналып жатыр" : "🔴 Баға диапазоннан тыс");
}

async function readPosition(nftMint: PublicKey) {
  const info = await connection.getAccountInfo(clmmPdas.personalPosition(nftMint));
  if (!info) throw new Error("personal_position табылмады");
  return PositionInfoLayout.decode(info.data);
}

// ── open ────────────────────────────────────────────────────────────────────
async function open(c: Ctx, rangePct: number, amountA: number) {
  if (hasPosition(c)) throw new Error("Позиция ашық тұр — алдымен close немесе rebalance");
  const { poolInfo, poolKeys } = c.rpc;
  const spacing = poolInfo.config.tickSpacing;
  const price = new Decimal(poolInfo.price);

  // Баға диапазоны: ағымдағы баға ± rangePct (тиктер tickSpacing-ке еселі болады)
  const lower = TickUtils.getPriceAndTick({
    poolInfo,
    price: price.mul(1 - rangePct / 100),
    baseIn: true,
  }).tick;
  const upper = TickUtils.getPriceAndTick({
    poolInfo,
    price: price.mul(1 + rangePct / 100),
    baseIn: true,
  }).tick;
  const [tickLower, tickUpper] = [Math.min(lower, upper), Math.max(lower, upper)];

  // Берілген VLTA мөлшеріне сай ликвидтілік және екінші токеннің керек мөлшері
  const inputIs0 = c.mint0IsA;
  const decimals = inputIs0 ? poolInfo.mintA.decimals : poolInfo.mintB.decimals;
  const liq = await PoolUtils.getLiquidityAmountOutFromAmountIn({
    poolInfo,
    slippage: SLIPPAGE,
    inputA: inputIs0,
    tickLower,
    tickUpper,
    amount: new BN(new Decimal(amountA).mul(10 ** decimals).toFixed(0)),
    add: true,
    amountHasFee: true,
    epochInfo: await c.raydium.fetchEpochInfo(),
  });

  const nft = Keypair.generate();
  const startLower = tickArrayStart(tickLower, spacing);
  const startUpper = tickArrayStart(tickUpper, spacing);
  const nftAccount = getAssociatedTokenAddressSync(nft.publicKey, c.p.vaultAuthority, true);

  const remaining = [
    meta(c.p.vaultAuthority, true), // 0 payer
    meta(c.p.vaultAuthority, true), // 1 position_nft_owner
    meta(nft.publicKey, true, true), // 2 position_nft_mint (signer)
    meta(nftAccount, true), // 3 position_nft_account
    meta(clmmPdas.metadata(nft.publicKey), true), // 4 metadata_account
    meta(c.pool, true), // 5 pool_state
    meta(clmmPdas.protocolPosition(c.pool, tickLower, tickUpper), true), // 6
    meta(clmmPdas.tickArray(c.pool, startLower), true), // 7
    meta(clmmPdas.tickArray(c.pool, startUpper), true), // 8
    meta(clmmPdas.personalPosition(nft.publicKey), true), // 9
    meta(c.token0, true), // 10 token_account_0
    meta(c.token1, true), // 11 token_account_1
    meta(poolKeys.vault.A, true), // 12 token_vault_0
    meta(poolKeys.vault.B, true), // 13 token_vault_1
    meta(SYSVAR_RENT_PUBKEY), // 14
    meta(SystemProgram.programId), // 15
    meta(TOKEN_PROGRAM_ID), // 16
    meta(ASSOCIATED_TOKEN_PROGRAM_ID), // 17
    meta(METADATA_PROGRAM_ID), // 18
    meta(TOKEN_2022_PROGRAM_ID), // 19
    meta(poolInfo.mintA.address), // 20 vault_0_mint
    meta(poolInfo.mintB.address), // 21 vault_1_mint
    meta(clmmPdas.bitmapExtension(c.pool), true), // 22
  ];

  const sig = await program.methods
    .openPosition(
      tickLower,
      tickUpper,
      startLower,
      startUpper,
      liq.liquidity,
      liq.amountSlippageA.amount,
      liq.amountSlippageB.amount
    )
    .accountsPartial(opAccounts(c))
    .remainingAccounts(remaining)
    .preInstructions([CU])
    .signers([nft])
    .rpc();

  console.log(`✅ Позиция ашылды: тик [${tickLower}, ${tickUpper}), ауқым ±${rangePct}%`);
  console.log(`   NFT: ${nft.publicKey.toBase58()}  ·  ликвидтілік: ${liq.liquidity.toString()}`);
  console.log(`   ${explorer(sig)}`);
}

// ── decrease / collect / close ──────────────────────────────────────────────
async function decreaseIx(c: Ctx, liquidity: BN, min0: BN, min1: BN) {
  const nftMint = c.strategy.positionNftMint;
  const { tickLower, tickUpper } = c.strategy;
  const spacing = c.rpc.poolInfo.config.tickSpacing;
  const { poolInfo, poolKeys } = c.rpc;
  return program.methods
    .decreaseLiquidity(liquidity, min0, min1)
    .accountsPartial(opAccounts(c))
    .remainingAccounts([
      meta(c.p.vaultAuthority, true), // 0 nft_owner
      meta(getAssociatedTokenAddressSync(nftMint, c.p.vaultAuthority, true)), // 1 nft_account
      meta(clmmPdas.personalPosition(nftMint), true), // 2
      meta(c.pool, true), // 3
      meta(clmmPdas.protocolPosition(c.pool, tickLower, tickUpper), true), // 4
      meta(poolKeys.vault.A, true), // 5
      meta(poolKeys.vault.B, true), // 6
      meta(clmmPdas.tickArray(c.pool, tickArrayStart(tickLower, spacing)), true), // 7
      meta(clmmPdas.tickArray(c.pool, tickArrayStart(tickUpper, spacing)), true), // 8
      meta(c.token0, true), // 9 recipient_token_account_0
      meta(c.token1, true), // 10 recipient_token_account_1
      meta(TOKEN_PROGRAM_ID), // 11
      meta(TOKEN_2022_PROGRAM_ID), // 12
      meta(MEMO_PROGRAM_ID), // 13
      meta(poolInfo.mintA.address), // 14
      meta(poolInfo.mintB.address), // 15
      meta(clmmPdas.bitmapExtension(c.pool), true), // 16
    ])
    .instruction();
}

async function closeIx(c: Ctx) {
  const nftMint = c.strategy.positionNftMint;
  return program.methods
    .closePosition()
    .accountsPartial(opAccounts(c))
    .remainingAccounts([
      meta(c.p.vaultAuthority, true), // 0 nft_owner
      meta(nftMint, true), // 1 position_nft_mint
      meta(getAssociatedTokenAddressSync(nftMint, c.p.vaultAuthority, true), true), // 2
      meta(clmmPdas.personalPosition(nftMint), true), // 3
      meta(SystemProgram.programId), // 4
      meta(TOKEN_PROGRAM_ID), // 5
    ])
    .instruction();
}

async function send(ixs: TransactionInstruction[]) {
  const tx = new Transaction().add(CU, ...ixs);
  return program.provider.sendAndConfirm!(tx);
}

/** Комиссия жинау: liquidity = 0 болғанда Raydium тек жиналған комиссияларды береді */
async function collect(c: Ctx) {
  if (!hasPosition(c)) throw new Error("Позиция жоқ");
  const before = await balances(c);
  const sig = await send([await decreaseIx(c, new BN(0), new BN(0), new BN(0))]);
  const after = await balances(c);
  console.log(
    `✅ Комиссия жиналды: +${(after.a - before.a).toFixed(6)} VLTA, +${(after.b - before.b).toFixed(6)} VLTB`
  );
  console.log(`   ${explorer(sig)}`);
}

/** Барлық ликвидтілікті алу (slippage 1%) + позицияны жабу — бір транзакцияда */
async function close(c: Ctx) {
  if (!hasPosition(c)) throw new Error("Позиция жоқ");
  const pos = await readPosition(c.strategy.positionNftMint);
  const amounts = await expectedAmounts(c, pos);
  const ixs: TransactionInstruction[] = [];
  if (!pos.liquidity.isZero()) {
    ixs.push(await decreaseIx(c, pos.liquidity, amounts.min0, amounts.min1));
  }
  ixs.push(await closeIx(c));
  const sig = await send(ixs);
  const bal = await balances(c);
  console.log(`✅ Позиция жабылды. Стратегия балансы: ${bal.a} VLTA, ${bal.b} VLTB`);
  console.log(`   ${explorer(sig)}`);
}

/** Ликвидтілікті алғанда күтілетін ең аз сомалар */
async function expectedAmounts(c: Ctx, pos: ReturnType<typeof PositionInfoLayout.decode>) {
  const r = PositionUtils.getAmountsFromLiquidity({
    poolInfo: c.rpc.poolInfo,
    ownerPosition: pos,
    liquidity: pos.liquidity,
    slippage: SLIPPAGE,
    add: false,
    epochInfo: await c.raydium.fetchEpochInfo(),
  });
  return { min0: r.amountSlippageA.amount, min1: r.amountSlippageB.amount };
}

/** Баға диапазоннан шықса: жабу → жаңа диапазонда қайта ашу */
async function rebalance(rangePct: number) {
  let c = await load();
  if (!hasPosition(c)) throw new Error("Позиция жоқ");
  const tick = c.rpc.computePoolInfo.tickCurrent;
  const { tickLower, tickUpper } = c.strategy;
  if (tick >= tickLower && tick < tickUpper) {
    console.log(`🟢 Баға диапазон ішінде (тик ${tick} ∈ [${tickLower}, ${tickUpper})) — ауыстыру керек емес`);
    return;
  }
  console.log(`🔴 Баға диапазоннан шықты (тик ${tick}) — позиция ауыстырылады`);
  await close(c);

  c = await load();
  const bal = await balances(c);
  // Позиция бір токенге айналғандықтан, қайта ашу үшін бар VLTA-ның 90%-ын саламыз
  const amountA = Math.floor(bal.a * 0.9);
  if (amountA <= 0) {
    console.log("⚠️  VLTA жоқ — алдымен week12:swap B ... арқылы теңестіріңіз");
    return;
  }
  await open(c, rangePct, amountA);
}

async function main() {
  const [cmd = "status", arg1, arg2] = process.argv.slice(2);
  switch (cmd) {
    case "status":
      return status(await load());
    case "open":
      return open(await load(), Number(arg1 ?? 5), Number(arg2 ?? 1000));
    case "collect":
      return collect(await load());
    case "close":
      return close(await load());
    case "rebalance":
      return rebalance(Number(arg1 ?? 5));
    default:
      throw new Error("Командалар: status | open | collect | close | rebalance");
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
