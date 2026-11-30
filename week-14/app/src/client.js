/**
 * Liquidity Vault клиенті: PDA-лар, нұсқаулықтар, күйді оқу.
 *
 * `@solana/web3.js` модулі сырттан беріледі (браузерде — CDN, Node-та — node_modules),
 * сондықтан бір код әрі веб-интерфейсте, әрі localnet e2e-тестінде қолданылады.
 */
import {
  SEEDS,
  ixData,
  decodeVaultConfig,
  decodeUserPosition,
  decodeStrategy,
  decodeMint,
  decodeTokenAccount,
  decodeClmmPool,
} from "./core.js";

export const DEFAULT_PROGRAM_ID = "Fg6PaFpoGXkYsidMpWTK6W2BeZ7FEfcYkg476zPFsLnS";
export const TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const ASSOCIATED_TOKEN_PROGRAM_ID = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";

export function createVaultClient(web3, connection, programId = DEFAULT_PROGRAM_ID) {
  const { PublicKey, SystemProgram, TransactionInstruction, SYSVAR_RENT_PUBKEY } = web3;
  const PROGRAM_ID = new PublicKey(programId);
  const TOKEN_PROGRAM = new PublicKey(TOKEN_PROGRAM_ID);
  const ATA_PROGRAM = new PublicKey(ASSOCIATED_TOKEN_PROGRAM_ID);
  const toBuf = (u8) => (globalThis.Buffer ? globalThis.Buffer.from(u8) : u8);
  const pk = (k) => (k instanceof PublicKey ? k : new PublicKey(k));
  const pda = (seeds, prog = PROGRAM_ID) =>
    PublicKey.findProgramAddressSync(seeds.map(toBuf), prog)[0];

  // ── PDA-лар ────────────────────────────────────────────────────────────────
  function pdas(tokenMint) {
    const mint = pk(tokenMint);
    const vaultConfig = pda([SEEDS.vaultConfig, mint.toBytes()]);
    const strategy = pda([SEEDS.strategy, vaultConfig.toBytes()]);
    return {
      tokenMint: mint,
      vaultConfig,
      shareMint: pda([SEEDS.shareMint, vaultConfig.toBytes()]),
      vaultTokenAccount: pda([SEEDS.vaultToken, vaultConfig.toBytes()]),
      strategy,
      vaultAuthority: pda([SEEDS.vaultAuthority, vaultConfig.toBytes()]),
      userPosition: (owner) => pda([SEEDS.userPosition, vaultConfig.toBytes(), pk(owner).toBytes()]),
    };
  }

  const ata = (mint, owner) =>
    pda([pk(owner).toBytes(), TOKEN_PROGRAM.toBytes(), pk(mint).toBytes()], ATA_PROGRAM);

  const m = (pubkey, isWritable = false, isSigner = false) => ({
    pubkey: pk(pubkey),
    isWritable,
    isSigner,
  });
  const ix = (keys, data) =>
    new TransactionInstruction({ programId: PROGRAM_ID, keys, data: toBuf(data) });

  // ── Нұсқаулықтар (аккаунт реті Rust `#[derive(Accounts)]` ретімен бірдей) ──
  const instructions = {
    initializeVault(authority, tokenMint, depositCap) {
      const p = pdas(tokenMint);
      return ix(
        [
          m(authority, true, true),
          m(p.tokenMint),
          m(p.vaultConfig, true),
          m(p.shareMint, true),
          m(p.vaultTokenAccount, true),
          m(TOKEN_PROGRAM),
          m(SystemProgram.programId),
          m(SYSVAR_RENT_PUBKEY),
        ],
        ixData.initializeVault(depositCap)
      );
    },

    initUser(owner, tokenMint) {
      const p = pdas(tokenMint);
      return ix(
        [
          m(owner, true, true),
          m(p.vaultConfig),
          m(p.userPosition(owner), true),
          m(SystemProgram.programId),
        ],
        ixData.initUser()
      );
    },

    deposit(user, tokenMint, amount) {
      const p = pdas(tokenMint);
      return ix(
        [
          m(user, true, true),
          m(p.vaultConfig, true),
          m(p.tokenMint),
          m(p.shareMint, true),
          m(p.vaultTokenAccount, true),
          m(p.userPosition(user), true),
          m(ata(p.tokenMint, user), true),
          m(ata(p.shareMint, user), true),
          m(TOKEN_PROGRAM),
          m(ATA_PROGRAM),
          m(SystemProgram.programId),
        ],
        ixData.deposit(amount)
      );
    },

    withdraw(user, tokenMint, shares) {
      const p = pdas(tokenMint);
      return ix(
        [
          m(user, true, true),
          m(p.vaultConfig, true),
          m(p.tokenMint),
          m(p.shareMint, true),
          m(p.vaultTokenAccount, true),
          m(p.userPosition(user), true),
          m(ata(p.tokenMint, user), true),
          m(ata(p.shareMint, user), true),
          m(TOKEN_PROGRAM),
        ],
        ixData.withdraw(shares)
      );
    },
  };

  // ── Күйді оқу: бір getMultipleAccountsInfo сұранысымен ─────────────────────
  async function fetchState(tokenMint, owner) {
    const p = pdas(tokenMint);
    const keys = [p.vaultConfig, p.tokenMint, p.shareMint, p.vaultTokenAccount, p.strategy];
    if (owner) keys.push(p.userPosition(owner), ata(p.tokenMint, owner), ata(p.shareMint, owner));
    const infos = await connection.getMultipleAccountsInfo(keys, "confirmed");
    const [cfgInfo, mintInfo, shareInfo, vaultTokInfo, stratInfo, posInfo, userTokInfo, userShareInfo] =
      infos;

    if (!cfgInfo || !cfgInfo.owner.equals(PROGRAM_ID)) {
      return { pdas: p, exists: false };
    }
    const config = decodeVaultConfig(cfgInfo.data);
    const mint = decodeMint(mintInfo.data);
    const share = decodeMint(shareInfo.data);
    const vaultLiquidity = decodeTokenAccount(vaultTokInfo.data).amount;
    const strategy = stratInfo ? decodeStrategy(stratInfo.data) : null;

    let pool = null;
    if (strategy) {
      try {
        const poolInfo = await connection.getAccountInfo(new PublicKey(strategy.poolState));
        if (poolInfo) pool = decodeClmmPool(poolInfo.data);
      } catch {
        pool = null; // пул оқылмаса да UI жұмыс істей береді
      }
    }

    const user = owner
      ? {
          position: posInfo ? decodeUserPosition(posInfo.data) : null,
          tokenBalance: userTokInfo ? decodeTokenAccount(userTokInfo.data).amount : 0n,
          tokenAccountExists: !!userTokInfo,
          shareBalance: userShareInfo ? decodeTokenAccount(userShareInfo.data).amount : 0n,
        }
      : null;

    return {
      pdas: p,
      exists: true,
      config,
      decimals: mint.decimals,
      totalShares: share.supply,
      vaultLiquidity,
      strategy,
      pool,
      user,
    };
  }

  return { PROGRAM_ID, pdas, ata, instructions, fetchState, toPubkey: (b) => new PublicKey(b) };
}
