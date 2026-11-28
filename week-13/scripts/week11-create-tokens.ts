/**
 * 11-апта · 1-қадам: devnet-те екі тест токенін құру.
 *   VLTA — vault қабылдайтын негізгі токен
 *   VLTB — пулдағы екінші токен
 *
 *   yarn week11:tokens
 */
import { LAMPORTS_PER_SOL } from "@solana/web3.js";
import { createMint, getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import { connection, wallet, saveState } from "./common";

const DECIMALS = 6;
const SUPPLY = 1_000_000n; // әр токеннен 1 000 000 дана

async function main() {
  const sol = (await connection.getBalance(wallet.publicKey)) / LAMPORTS_PER_SOL;
  console.log(`Әмиян: ${wallet.publicKey.toBase58()} (${sol} SOL)`);
  if (sol < 1) {
    console.log("⚠️  SOL аз. Алдымен: solana airdrop 2 --url devnet (немесе faucet.solana.com)");
  }

  const mints: Record<string, string> = {};
  for (const name of ["VLTA", "VLTB"]) {
    const mint = await createMint(connection, wallet, wallet.publicKey, null, DECIMALS);
    const ata = await getOrCreateAssociatedTokenAccount(connection, wallet, mint, wallet.publicKey);
    await mintTo(connection, wallet, mint, ata.address, wallet, SUPPLY * 10n ** BigInt(DECIMALS));
    mints[name] = mint.toBase58();
    console.log(`✅ ${name}: ${mint.toBase58()} — ${SUPPLY} токен шығарылды`);
  }

  saveState({ mintA: mints.VLTA, mintB: mints.VLTB, poolId: undefined });
  console.log("Күй сақталды → scripts/.devnet-state.json");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
