/**
 * 11-апта · 2-қадам: VLTA/VLTB үшін Raydium CLMM пулын құру (devnet).
 *
 *   yarn week11:pool [бастапқы_баға=1]
 *
 * Баға = 1 VLTA қанша VLTB тұрады. Пулдың ammConfig-і ең кіші tickSpacing-пен таңдалады.
 */
import { PublicKey } from "@solana/web3.js";
import Decimal from "decimal.js";
import { CLMM_PROGRAM_ID, explorer, getRaydium, requireState, saveState, txVersion } from "./common";

async function main() {
  const initialPrice = new Decimal(process.argv[2] ?? "1");
  const { mintA, mintB } = requireState("mintA", "mintB");
  const raydium = await getRaydium();

  const mint1 = await raydium.token.getTokenInfo(mintA);
  const mint2 = await raydium.token.getTokenInfo(mintB);

  // Комиссия деңгейлері (ammConfig): tradeFeeRate және tickSpacing анықтайды
  const configs = await raydium.api.getClmmConfigs();
  const cfg = [...configs].sort((a, b) => a.tickSpacing - b.tickSpacing)[0];
  console.log(
    `ammConfig: ${cfg.id} — fee ${cfg.tradeFeeRate / 10_000}%, tickSpacing ${cfg.tickSpacing}`
  );

  const { execute, extInfo } = await raydium.clmm.createPool({
    programId: CLMM_PROGRAM_ID,
    mint1,
    mint2,
    ammConfig: { ...cfg, id: new PublicKey(cfg.id), fundOwner: "", description: "" },
    initialPrice,
    txVersion,
  });
  const { txId } = await execute({ sendAndConfirm: true });

  const poolId = extInfo.address.id.toString();
  saveState({ poolId });
  console.log(`✅ CLMM пулы құрылды: ${poolId}`);
  console.log(`   ${explorer(txId)}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
