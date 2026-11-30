/**
 * 14-апта: веб-интерфейстің клиенті (app/src/client.js) localnet-те нақты
 * бағдарламамен жұмыс істейтінін тексеретін e2e-тест.
 *
 * `anchor test` ts-mocha тесттерінен кейін автоматты түрде іске қосады
 * (ANCHOR_PROVIDER_URL және ANCHOR_WALLET айнымалыларын Anchor өзі береді).
 * UI жіберетін транзакциялар дәл осы нұсқаулықтардан құрылады.
 */
import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as web3 from "@solana/web3.js";
import { createMint, getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import { createVaultClient } from "../app/src/client.js";
import { vaultErrorFromLogs } from "../app/src/core.js";

const { Connection, Keypair, Transaction, LAMPORTS_PER_SOL, sendAndConfirmTransaction } = web3;

const RPC = process.env.ANCHOR_PROVIDER_URL ?? "http://127.0.0.1:8899";
const WALLET = process.env.ANCHOR_WALLET ?? path.join(os.homedir(), ".config/solana/id.json");
const DECIMALS = 6;
const ONE = 10n ** BigInt(DECIMALS);

describe("Week 14 — веб-интерфейс клиенті (localnet e2e)", () => {
  const conn = new Connection(RPC, "confirmed");
  const admin = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(WALLET, "utf8"))));
  const client = createVaultClient(web3, conn);
  const alice = Keypair.generate();
  let mint;

  const send = (ixs, ...signers) => sendAndConfirmTransaction(conn, new Transaction().add(...ixs), signers);

  before(async () => {
    const sig = await conn.requestAirdrop(alice.publicKey, 2 * LAMPORTS_PER_SOL);
    await conn.confirmTransaction({ signature: sig, ...(await conn.getLatestBlockhash()) });

    mint = await createMint(conn, admin, admin.publicKey, null, DECIMALS);
    // Vault-ты да клиенттің нұсқаулығымен құрамыз (лимит: 10 000 токен)
    await send([client.instructions.initializeVault(admin.publicKey, mint, 10_000n * ONE)], admin);

    const ata = await getOrCreateAssociatedTokenAccount(conn, admin, mint, alice.publicKey);
    await mintTo(conn, admin, mint, ata.address, admin, 5_000n * ONE);
  });

  test("бос vault-тың күйі дұрыс оқылады", async () => {
    const s = await client.fetchState(mint, alice.publicKey);
    assert.equal(s.exists, true);
    assert.equal(s.decimals, DECIMALS);
    assert.equal(s.config.totalAssets, 0n);
    assert.equal(s.config.depositCap, 10_000n * ONE);
    assert.equal(s.totalShares, 0n);
    assert.equal(s.strategy, null);
    assert.equal(s.user.position, null);
    assert.equal(s.user.tokenBalance, 5_000n * ONE);
  });

  test("UI сценарийі: init_user + deposit бір транзакцияда", async () => {
    await send(
      [
        client.instructions.initUser(alice.publicKey, mint),
        client.instructions.deposit(alice.publicKey, mint, 1_000n * ONE),
      ],
      alice
    );
    const s = await client.fetchState(mint, alice.publicKey);
    assert.equal(s.config.totalAssets, 1_000n * ONE);
    assert.equal(s.vaultLiquidity, 1_000n * ONE);
    assert.equal(s.totalShares, 1_000n * ONE);
    assert.equal(s.user.shareBalance, 1_000n * ONE);
    assert.equal(s.user.tokenBalance, 4_000n * ONE);
    assert.equal(s.user.position.deposited, 1_000n * ONE);
    assert.equal(s.user.position.shares, 1_000n * ONE);
  });

  test("шығару: share жағылады, токен қайтарылады", async () => {
    await send([client.instructions.withdraw(alice.publicKey, mint, 400n * ONE)], alice);
    const s = await client.fetchState(mint, alice.publicKey);
    assert.equal(s.user.shareBalance, 600n * ONE);
    assert.equal(s.user.tokenBalance, 4_400n * ONE);
    assert.equal(s.config.totalAssets, 600n * ONE);
  });

  test("қате кодтары UI-да атауға айналады (симуляция)", async () => {
    const tx = new Transaction().add(client.instructions.withdraw(alice.publicKey, mint, 10_000n * ONE));
    tx.feePayer = alice.publicKey;
    tx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash;
    const sim = await conn.simulateTransaction(tx);
    assert.ok(sim.value.err);
    assert.equal(vaultErrorFromLogs(sim.value.logs.join("\n")), "InsufficientShares");
  });

  test("лимиттен асатын депозит DepositCapExceeded береді", async () => {
    const tx = new Transaction().add(client.instructions.deposit(alice.publicKey, mint, 9_500n * ONE));
    tx.feePayer = alice.publicKey;
    tx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash;
    const sim = await conn.simulateTransaction(tx);
    assert.equal(vaultErrorFromLogs(sim.value.logs.join("\n")), "DepositCapExceeded");
  });

  test("басқа минт үшін vault жоқ", async () => {
    const s = await client.fetchState(Keypair.generate().publicKey, alice.publicKey);
    assert.equal(s.exists, false);
  });
});
