import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import { Keypair, PublicKey, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { createMint, getAccount, getMint } from "@solana/spl-token";
import { expect } from "chai";
import { LiquidityVault } from "../target/types/liquidity_vault";

const DECIMALS = 6;
const CAP = new BN(1_000_000).mul(new BN(10 ** DECIMALS)); // 1 000 000 токен

async function expectError(p: Promise<unknown>, code: string) {
  try {
    await p;
    expect.fail(`Expected error ${code}`);
  } catch (e: any) {
    expect(String(e)).to.include(code);
  }
}

describe("Week 8 — Liquidity Vault каркасы", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const program = anchor.workspace.LiquidityVault as Program<LiquidityVault>;
  const conn = provider.connection;
  const admin = (provider.wallet as anchor.Wallet).payer;
  const alice = Keypair.generate();

  const pda = (seeds: Buffer[]) =>
    PublicKey.findProgramAddressSync(seeds, program.programId)[0];

  let tokenMint: PublicKey;
  let vaultConfig: PublicKey;
  let shareMint: PublicKey;
  let vaultTokenAccount: PublicKey;
  let alicePosition: PublicKey;

  before(async () => {
    const sig = await conn.requestAirdrop(alice.publicKey, 2 * LAMPORTS_PER_SOL);
    await conn.confirmTransaction({ signature: sig, ...(await conn.getLatestBlockhash()) });

    tokenMint = await createMint(conn, admin, admin.publicKey, null, DECIMALS);
    vaultConfig = pda([Buffer.from("vault_config"), tokenMint.toBuffer()]);
    shareMint = pda([Buffer.from("share_mint"), vaultConfig.toBuffer()]);
    vaultTokenAccount = pda([Buffer.from("vault_token"), vaultConfig.toBuffer()]);
    alicePosition = pda([
      Buffer.from("user_position"),
      vaultConfig.toBuffer(),
      alice.publicKey.toBuffer(),
    ]);
  });

  it("vault-ты инициализациялайды", async () => {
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

    const cfg = await program.account.vaultConfig.fetch(vaultConfig);
    expect(cfg.authority.toBase58()).to.eq(admin.publicKey.toBase58());
    expect(cfg.tokenMint.toBase58()).to.eq(tokenMint.toBase58());
    expect(cfg.shareMint.toBase58()).to.eq(shareMint.toBase58());
    expect(cfg.vaultTokenAccount.toBase58()).to.eq(vaultTokenAccount.toBase58());
    expect(cfg.totalAssets.toNumber()).to.eq(0);
    expect(cfg.depositCap.eq(CAP)).to.be.true;
    expect(cfg.paused).to.be.false;
  });

  it("share mint және vault token account PDA-ға тиесілі", async () => {
    const mint = await getMint(conn, shareMint);
    expect(mint.decimals).to.eq(DECIMALS);
    expect(mint.mintAuthority!.toBase58()).to.eq(vaultConfig.toBase58());
    expect(Number(mint.supply)).to.eq(0);

    const vault = await getAccount(conn, vaultTokenAccount);
    expect(vault.owner.toBase58()).to.eq(vaultConfig.toBase58());
    expect(vault.mint.toBase58()).to.eq(tokenMint.toBase58());
  });

  it("бір минтке екінші vault құруға болмайды", async () => {
    await expectError(
      program.methods
        .initializeVault(CAP)
        .accountsPartial({
          authority: admin.publicKey,
          tokenMint,
          vaultConfig,
          shareMint,
          vaultTokenAccount,
        })
        .rpc(),
      "already in use"
    );
  });

  it("пайдаланушы PDA-сын ашады", async () => {
    await program.methods
      .initUser()
      .accountsPartial({ owner: alice.publicKey, vaultConfig, userPosition: alicePosition })
      .signers([alice])
      .rpc();

    const pos = await program.account.userPosition.fetch(alicePosition);
    expect(pos.owner.toBase58()).to.eq(alice.publicKey.toBase58());
    expect(pos.vault.toBase58()).to.eq(vaultConfig.toBase58());
    expect(pos.deposited.toNumber()).to.eq(0);
    expect(pos.shares.toNumber()).to.eq(0);
  });

  it("әкімші pause және cap өзгерте алады", async () => {
    await program.methods
      .updateConfig(new BN(500), true)
      .accountsPartial({ authority: admin.publicKey, vaultConfig })
      .rpc();
    let cfg = await program.account.vaultConfig.fetch(vaultConfig);
    expect(cfg.paused).to.be.true;
    expect(cfg.depositCap.toNumber()).to.eq(500);

    // қайтадан бастапқы күйге
    await program.methods
      .updateConfig(CAP, false)
      .accountsPartial({ authority: admin.publicKey, vaultConfig })
      .rpc();
    cfg = await program.account.vaultConfig.fetch(vaultConfig);
    expect(cfg.paused).to.be.false;
  });

  it("бөгде адам config өзгерте алмайды", async () => {
    await expectError(
      program.methods
        .updateConfig(null, true)
        .accountsPartial({ authority: alice.publicKey, vaultConfig })
        .signers([alice])
        .rpc(),
      "Unauthorized"
    );
  });
});
