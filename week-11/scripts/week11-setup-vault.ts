/**
 * 11-апта · 3-қадам: vault-ты пулға байланыстыру.
 *   1) VLTA үшін vault құру (жоқ болса), депозит салу
 *   2) init_strategy — vault ↔ Raydium пулы, vault_authority PDA-ның токен аккаунттары
 *   3) vault_authority PDA-ға SOL жіберу (Raydium аккаунттарының rent-і үшін)
 *   4) allocate — vault пулынан стратегияға VLTA бөлу
 *   5) стратегияға VLTB салу (позиция ашу үшін екінші токен керек)
 *
 *   yarn week11:setup
 */
import { BN } from "@coral-xyz/anchor";
import { LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { getAccount, getAssociatedTokenAddressSync, transfer } from "@solana/spl-token";
import { connection, program, requireState, vaultPdas, wallet } from "./common";

const ONE = 10 ** 6;
const DEPOSIT = 10_000 * ONE;
const ALLOCATE = 5_000 * ONE;
const TOKEN_B_FOR_STRATEGY = 5_000 * ONE;

async function exists(pk: PublicKey) {
  return (await connection.getAccountInfo(pk)) !== null;
}

async function main() {
  const s = requireState("mintA", "mintB", "poolId");
  const tokenMint = new PublicKey(s.mintA);
  const otherMint = new PublicKey(s.mintB);
  const poolState = new PublicKey(s.poolId);
  const p = vaultPdas(tokenMint, otherMint);
  const me = wallet.publicKey;

  if (!(await exists(p.vaultConfig))) {
    await program.methods
      .initializeVault(new BN(0))
      .accountsPartial({
        authority: me,
        tokenMint,
        vaultConfig: p.vaultConfig,
        shareMint: p.shareMint,
        vaultTokenAccount: p.vaultTokenAccount,
      })
      .rpc();
    console.log("✅ Vault құрылды:", p.vaultConfig.toBase58());
  }

  if (!(await exists(p.userPosition(me)))) {
    await program.methods
      .initUser()
      .accountsPartial({ owner: me, vaultConfig: p.vaultConfig, userPosition: p.userPosition(me) })
      .rpc();
  }

  await program.methods
    .deposit(new BN(DEPOSIT))
    .accountsPartial({
      user: me,
      vaultConfig: p.vaultConfig,
      tokenMint,
      shareMint: p.shareMint,
      vaultTokenAccount: p.vaultTokenAccount,
      userPosition: p.userPosition(me),
      userTokenAccount: getAssociatedTokenAddressSync(tokenMint, me),
      userShareAccount: getAssociatedTokenAddressSync(p.shareMint, me),
    })
    .rpc();
  console.log(`✅ Депозит: ${DEPOSIT / ONE} VLTA`);

  if (!(await exists(p.strategy))) {
    await program.methods
      .initStrategy()
      .accountsPartial({
        authority: me,
        vaultConfig: p.vaultConfig,
        tokenMint,
        otherMint,
        poolState,
        strategy: p.strategy,
        vaultAuthority: p.vaultAuthority,
        tokenA: p.tokenA,
        tokenB: p.tokenB!,
      })
      .rpc();
    console.log("✅ Стратегия құрылды:", p.strategy.toBase58());
  }

  // vault_authority — деректері жоқ PDA, Raydium аккаунттарының rent-ін осы төлейді
  await provider_send(
    new Transaction().add(
      SystemProgram.transfer({
        fromPubkey: me,
        toPubkey: p.vaultAuthority,
        lamports: 0.2 * LAMPORTS_PER_SOL,
      })
    )
  );
  console.log("✅ vault_authority-ға 0.2 SOL жіберілді");

  await program.methods
    .allocate(new BN(ALLOCATE))
    .accountsPartial({
      authority: me,
      vaultConfig: p.vaultConfig,
      vaultTokenAccount: p.vaultTokenAccount,
      strategy: p.strategy,
      vaultAuthority: p.vaultAuthority,
      tokenA: p.tokenA,
    })
    .rpc();
  console.log(`✅ Стратегияға бөлінді: ${ALLOCATE / ONE} VLTA`);

  await transfer(
    connection,
    wallet,
    getAssociatedTokenAddressSync(otherMint, me),
    p.tokenB!,
    wallet,
    TOKEN_B_FOR_STRATEGY
  );
  console.log(`✅ Стратегияға ${TOKEN_B_FOR_STRATEGY / ONE} VLTB салынды`);

  const a = await getAccount(connection, p.tokenA);
  const b = await getAccount(connection, p.tokenB!);
  console.log(`Стратегия балансы: ${Number(a.amount) / ONE} VLTA, ${Number(b.amount) / ONE} VLTB`);
}

async function provider_send(tx: Transaction) {
  return program.provider.sendAndConfirm!(tx);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
