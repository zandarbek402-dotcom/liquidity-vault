import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import { Keypair, PublicKey, LAMPORTS_PER_SOL } from "@solana/web3.js";
import {
  createMint,
  getAccount,
  getMint,
  getAssociatedTokenAddressSync,
  getOrCreateAssociatedTokenAccount,
  mintTo,
} from "@solana/spl-token";
import { expect } from "chai";
import { LiquidityVault } from "../target/types/liquidity_vault";

const DECIMALS = 6;
const ONE = 10 ** DECIMALS;
const CAP = new BN(1_000_000).mul(new BN(ONE));

async function expectError(p: Promise<unknown>, code: string) {
  try {
    await p;
    expect.fail(`Expected error ${code}`);
  } catch (e: any) {
    expect(String(e)).to.include(code);
  }
}

describe("Week 10 — Liquidity Vault: депозит, CPI және шығару", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const program = anchor.workspace.LiquidityVault as Program<LiquidityVault>;
  const conn = provider.connection;
  const admin = (provider.wallet as anchor.Wallet).payer;
  const alice = Keypair.generate();
  const bob = Keypair.generate();

  const pda = (seeds: Buffer[]) =>
    PublicKey.findProgramAddressSync(seeds, program.programId)[0];

  let tokenMint: PublicKey;
  let vaultConfig: PublicKey;
  let shareMint: PublicKey;
  let vaultTokenAccount: PublicKey;

  const positionOf = (u: PublicKey) =>
    pda([Buffer.from("user_position"), vaultConfig.toBuffer(), u.toBuffer()]);
  const tokenAtaOf = (u: PublicKey) => getAssociatedTokenAddressSync(tokenMint, u);
  const shareAtaOf = (u: PublicKey) => getAssociatedTokenAddressSync(shareMint, u);
  const balance = async (a: PublicKey) => Number((await getAccount(conn, a)).amount);

  const deposit = (user: Keypair, amount: number) =>
    program.methods
      .deposit(new BN(amount))
      .accountsPartial({
        user: user.publicKey,
        vaultConfig,
        tokenMint,
        shareMint,
        vaultTokenAccount,
        userPosition: positionOf(user.publicKey),
        userTokenAccount: tokenAtaOf(user.publicKey),
        userShareAccount: shareAtaOf(user.publicKey),
      })
      .signers([user])
      .rpc();

  const withdraw = (user: Keypair, shares: number) =>
    program.methods
      .withdraw(new BN(shares))
      .accountsPartial({
        user: user.publicKey,
        vaultConfig,
        tokenMint,
        shareMint,
        vaultTokenAccount,
        userPosition: positionOf(user.publicKey),
        userTokenAccount: tokenAtaOf(user.publicKey),
        userShareAccount: shareAtaOf(user.publicKey),
      })
      .signers([user])
      .rpc();

  before(async () => {
    for (const kp of [alice, bob]) {
      const sig = await conn.requestAirdrop(kp.publicKey, 2 * LAMPORTS_PER_SOL);
      await conn.confirmTransaction({ signature: sig, ...(await conn.getLatestBlockhash()) });
    }

    tokenMint = await createMint(conn, admin, admin.publicKey, null, DECIMALS);
    vaultConfig = pda([Buffer.from("vault_config"), tokenMint.toBuffer()]);
    shareMint = pda([Buffer.from("share_mint"), vaultConfig.toBuffer()]);
    vaultTokenAccount = pda([Buffer.from("vault_token"), vaultConfig.toBuffer()]);

    await program.methods
      .initializeVault(CAP)
      .accountsPartial({
        authority: admin.publicKey,
        tokenMint,
        vaultConfig,
        shareMint,
        vaultTokenAccount,
      })
      .rpc();

    for (const kp of [alice, bob]) {
      const ata = await getOrCreateAssociatedTokenAccount(conn, admin, tokenMint, kp.publicKey);
      await mintTo(conn, admin, tokenMint, ata.address, admin, 10_000 * ONE);
      await program.methods
        .initUser()
        .accountsPartial({
          owner: kp.publicKey,
          vaultConfig,
          userPosition: positionOf(kp.publicKey),
        })
        .signers([kp])
        .rpc();
    }
  });

  it("бірінші депозит: share 1:1 шығарылады", async () => {
    await deposit(alice, 1_000 * ONE);

    expect(await balance(shareAtaOf(alice.publicKey))).to.eq(1_000 * ONE);
    expect(await balance(vaultTokenAccount)).to.eq(1_000 * ONE);
    expect(await balance(tokenAtaOf(alice.publicKey))).to.eq(9_000 * ONE);

    const cfg = await program.account.vaultConfig.fetch(vaultConfig);
    expect(cfg.totalAssets.toNumber()).to.eq(1_000 * ONE);

    const pos = await program.account.userPosition.fetch(positionOf(alice.publicKey));
    expect(pos.deposited.toNumber()).to.eq(1_000 * ONE);
    expect(pos.shares.toNumber()).to.eq(1_000 * ONE);
  });

  it("екінші пайдаланушы пропорционал share алады", async () => {
    await deposit(bob, 500 * ONE);

    expect(await balance(shareAtaOf(bob.publicKey))).to.eq(500 * ONE);
    const mint = await getMint(conn, shareMint);
    expect(Number(mint.supply)).to.eq(1_500 * ONE);

    const cfg = await program.account.vaultConfig.fetch(vaultConfig);
    expect(cfg.totalAssets.toNumber()).to.eq(1_500 * ONE);
  });

  it("қайталама депозит позицияны жинақтайды", async () => {
    await deposit(alice, 250 * ONE);
    const pos = await program.account.userPosition.fetch(positionOf(alice.publicKey));
    expect(pos.deposited.toNumber()).to.eq(1_250 * ONE);
    expect(pos.shares.toNumber()).to.eq(1_250 * ONE);
  });

  it("0 депозит қабылданбайды", async () => {
    await expectError(deposit(alice, 0), "ZeroAmount");
  });

  it("pause кезінде депозит жабық", async () => {
    await program.methods
      .updateConfig(null, true)
      .accountsPartial({ authority: admin.publicKey, vaultConfig })
      .rpc();
    await expectError(deposit(alice, ONE), "VaultPaused");
    await program.methods
      .updateConfig(null, false)
      .accountsPartial({ authority: admin.publicKey, vaultConfig })
      .rpc();
  });

  it("депозит лимитінен асуға болмайды", async () => {
    await program.methods
      .updateConfig(new BN(2_000 * ONE), null)
      .accountsPartial({ authority: admin.publicKey, vaultConfig })
      .rpc();
    await expectError(deposit(bob, 1_000 * ONE), "DepositCapExceeded");
    await program.methods
      .updateConfig(CAP, null)
      .accountsPartial({ authority: admin.publicKey, vaultConfig })
      .rpc();
  });

  it("басқа біреудің позициясымен депозит жасауға болмайды", async () => {
    await expectError(
      program.methods
        .deposit(new BN(ONE))
        .accountsPartial({
          user: bob.publicKey,
          vaultConfig,
          tokenMint,
          shareMint,
          vaultTokenAccount,
          userPosition: positionOf(alice.publicKey), // ← бөгде PDA
          userTokenAccount: tokenAtaOf(bob.publicKey),
          userShareAccount: shareAtaOf(bob.publicKey),
        })
        .signers([bob])
        .rpc(),
      "ConstraintSeeds"
    );
  });

  // ───────────────────────── Week 10: withdraw ─────────────────────────
  // Осы сәтте: alice = 1250 share, bob = 500 share, total_assets = 1750

  it("шығару: share жағылады, токендер PDA қолтаңбасымен қайтарылады", async () => {
    const before = await balance(tokenAtaOf(alice.publicKey));
    await withdraw(alice, 250 * ONE);

    expect(await balance(shareAtaOf(alice.publicKey))).to.eq(1_000 * ONE);
    expect(await balance(tokenAtaOf(alice.publicKey))).to.eq(before + 250 * ONE);
    expect(await balance(vaultTokenAccount)).to.eq(1_500 * ONE);

    const mint = await getMint(conn, shareMint);
    expect(Number(mint.supply)).to.eq(1_500 * ONE);

    const cfg = await program.account.vaultConfig.fetch(vaultConfig);
    expect(cfg.totalAssets.toNumber()).to.eq(1_500 * ONE);

    const pos = await program.account.userPosition.fetch(positionOf(alice.publicKey));
    expect(pos.shares.toNumber()).to.eq(1_000 * ONE);
    expect(pos.deposited.toNumber()).to.eq(1_000 * ONE);
  });

  it("балансынан көп share шығаруға болмайды", async () => {
    await expectError(withdraw(bob, 501 * ONE), "InsufficientShares");
  });

  it("0 share шығару қабылданбайды", async () => {
    await expectError(withdraw(bob, 0), "ZeroAmount");
  });

  it("pause кезінде де шығуға болады (пайдаланушы қаражаты бұғатталмайды)", async () => {
    await program.methods
      .updateConfig(null, true)
      .accountsPartial({ authority: admin.publicKey, vaultConfig })
      .rpc();
    await withdraw(bob, 100 * ONE);
    expect(await balance(shareAtaOf(bob.publicKey))).to.eq(400 * ONE);
    await program.methods
      .updateConfig(null, false)
      .accountsPartial({ authority: admin.publicKey, vaultConfig })
      .rpc();
  });

  it("бөгде адам басқаның share-аккаунтынан шығара алмайды", async () => {
    await expectError(
      program.methods
        .withdraw(new BN(ONE))
        .accountsPartial({
          user: bob.publicKey,
          vaultConfig,
          tokenMint,
          shareMint,
          vaultTokenAccount,
          userPosition: positionOf(bob.publicKey),
          userTokenAccount: tokenAtaOf(bob.publicKey),
          userShareAccount: shareAtaOf(alice.publicKey), // ← alice-тікі
        })
        .signers([bob])
        .rpc(),
      "ConstraintTokenOwner"
    );
  });

  it("жалған vault token account жіберуге болмайды (has_one)", async () => {
    await expectError(
      program.methods
        .withdraw(new BN(ONE))
        .accountsPartial({
          user: bob.publicKey,
          vaultConfig,
          tokenMint,
          shareMint,
          vaultTokenAccount: tokenAtaOf(alice.publicKey), // ← жалған пул
          userPosition: positionOf(bob.publicKey),
          userTokenAccount: tokenAtaOf(bob.publicKey),
          userShareAccount: shareAtaOf(bob.publicKey),
        })
        .signers([bob])
        .rpc(),
      "ConstraintHasOne"
    );
  });

  it("толық шығару: vault босайды, барлығы өз токенін қайтарады", async () => {
    await withdraw(alice, 1_000 * ONE);
    await withdraw(bob, 400 * ONE);

    expect(await balance(tokenAtaOf(alice.publicKey))).to.eq(10_000 * ONE);
    expect(await balance(tokenAtaOf(bob.publicKey))).to.eq(10_000 * ONE);
    expect(await balance(vaultTokenAccount)).to.eq(0);
    expect(Number((await getMint(conn, shareMint)).supply)).to.eq(0);

    const cfg = await program.account.vaultConfig.fetch(vaultConfig);
    expect(cfg.totalAssets.toNumber()).to.eq(0);
  });

  it("босаған vault-қа қайта депозит 1:1 жұмыс істейді", async () => {
    await deposit(bob, 300 * ONE);
    expect(await balance(shareAtaOf(bob.publicKey))).to.eq(300 * ONE);
  });
});
