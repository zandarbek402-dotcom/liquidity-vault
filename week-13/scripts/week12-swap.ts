/**
 * 12-апта: vault стратегиясындағы токендерді Raydium CLMM пулы арқылы айырбастау.
 *
 *   yarn week12:swap A 100          # 100 VLTA → VLTB
 *   yarn week12:swap B 50 0.005     # 50 VLTB → VLTA, slippage 0.5%
 *
 * 1) Raydium SDK арқылы пулды оқып, баға ұсынысын (quote) есептейміз
 * 2) minimum_amount_out = quote × (1 − slippage)
 * 3) Бағдарламаның swap_via_raydium нұсқаулығын шақырамыз — ол vault_authority
 *    PDA атынан Raydium swap_v2-ге CPI жасайды және алынған соманы өзі де тексереді
 */
import { BN } from "@coral-xyz/anchor";
import { ComputeBudgetProgram, PublicKey } from "@solana/web3.js";
import { getAccount, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { PoolUtils } from "@raydium-io/raydium-sdk-v2";
import Decimal from "decimal.js";
import {
  MEMO_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  clmmPdas,
  connection,
  explorer,
  getRaydium,
  meta,
  program,
  requireState,
  vaultPdas,
  wallet,
} from "./common";

/** Баға әсері осыдан асса, своп жасамаймыз */
const MAX_PRICE_IMPACT_PCT = 5;

async function main() {
  const side = (process.argv[2] ?? "A").toUpperCase();
  const amountUi = new Decimal(process.argv[3] ?? "100");
  const slippage = Number(process.argv[4] ?? "0.01");
  if (!["A", "B"].includes(side)) throw new Error("Бағыт: A (VLTA→VLTB) немесе B (VLTB→VLTA)");

  const s = requireState("mintA", "mintB", "poolId");
  const mintA = new PublicKey(s.mintA);
  const mintB = new PublicKey(s.mintB);
  const p = vaultPdas(mintA, mintB);
  const aToB = side === "A"; // біздің A = vault токені (VLTA)

  const raydium = await getRaydium();
  const { poolInfo, poolKeys, computePoolInfo, tickData } = await raydium.clmm.getPoolInfoFromRpc(
    s.poolId
  );

  // Пулдағы mintA/mintB (mint0/mint1) біздің A/B-мен сәйкес келмеуі мүмкін
  const inputMint = aToB ? mintA : mintB;
  const poolIn: "A" | "B" = poolInfo.mintA.address === inputMint.toBase58() ? "A" : "B";
  const poolOut: "A" | "B" = poolIn === "A" ? "B" : "A";
  const mintIn = poolIn === "A" ? poolInfo.mintA : poolInfo.mintB;
  const mintOut = poolIn === "A" ? poolInfo.mintB : poolInfo.mintA;

  const amountIn = new BN(amountUi.mul(10 ** mintIn.decimals).toFixed(0));
  const quote = await PoolUtils.computeAmountOutFormat({
    poolInfo: computePoolInfo,
    tickArrayCache: tickData[s.poolId],
    amountIn,
    tokenOut: mintOut,
    slippage,
    epochInfo: await raydium.fetchEpochInfo(),
  });

  const impact = Number(quote.priceImpact.toFixed(4));
  console.log(`Пул бағасы: 1 ${mintInSymbol(aToB)} ≈ ${aToB ? poolPriceAtoB(poolInfo, mintA) : 1 / poolPriceAtoB(poolInfo, mintA)}`);
  console.log(`Своп: ${amountUi} ${mintInSymbol(aToB)} → ~${quote.amountOut.amount.toExact()} ${mintInSymbol(!aToB)}`);
  console.log(`Минимум (slippage ${slippage * 100}%): ${quote.minAmountOut.amount.toExact()}`);
  console.log(`Баға әсері: ${impact}%  · Комиссия: ${quote.fee.toString()}`);
  if (impact > MAX_PRICE_IMPACT_PCT) {
    throw new Error(`Баға әсері тым жоғары (${impact}% > ${MAX_PRICE_IMPACT_PCT}%) — своп тоқтатылды`);
  }

  const inputAcc = aToB ? p.tokenA : p.tokenB!;
  const outputAcc = aToB ? p.tokenB! : p.tokenA;
  const before = await getAccount(connection, outputAcc);

  const pool = new PublicKey(s.poolId);
  const remaining = [
    meta(p.vaultAuthority, true), // 0 payer
    meta(poolKeys.config.id), // 1 amm_config
    meta(pool, true), // 2 pool_state
    meta(inputAcc, true), // 3 input_token_account
    meta(outputAcc, true), // 4 output_token_account
    meta(poolKeys.vault[poolIn], true), // 5 input_vault
    meta(poolKeys.vault[poolOut], true), // 6 output_vault
    meta(computePoolInfo.observationId, true), // 7 observation_state
    meta(TOKEN_PROGRAM_ID), // 8
    meta(TOKEN_2022_PROGRAM_ID), // 9
    meta(MEMO_PROGRAM_ID), // 10
    meta(mintIn.address), // 11 input_vault_mint
    meta(mintOut.address), // 12 output_vault_mint
    meta(clmmPdas.bitmapExtension(pool), true), // 13 bitmap extension
    ...quote.remainingAccounts.map((k) => meta(k, true)), // tick arrays
  ];

  const sig = await program.methods
    .swapViaRaydium(amountIn, quote.minAmountOut.amount.raw, aToB)
    .accountsPartial({
      authority: wallet.publicKey,
      vaultConfig: p.vaultConfig,
      strategy: p.strategy,
      vaultAuthority: p.vaultAuthority,
      tokenA: p.tokenA,
      tokenB: p.tokenB!,
      clmmProgram: poolInfo.programId,
    })
    .remainingAccounts(remaining)
    .preInstructions([ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 })])
    .rpc();

  const after = await getAccount(connection, outputAcc);
  const received = new Decimal((after.amount - before.amount).toString()).div(10 ** mintOut.decimals);
  console.log(`✅ Алынды: ${received} ${mintInSymbol(!aToB)}`);
  console.log(`   ${explorer(sig)}`);
}

const mintInSymbol = (a: boolean) => (a ? "VLTA" : "VLTB");

/** 1 VLTA қанша VLTB тұрады */
function poolPriceAtoB(poolInfo: { price: number; mintA: { address: string } }, mintA: PublicKey) {
  return poolInfo.mintA.address === mintA.toBase58() ? poolInfo.price : 1 / poolInfo.price;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
