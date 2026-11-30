/**
 * Фронтенд логикасының unit-тесттері (желісіз): `yarn test:app`
 * Rust math.rs тесттерімен бірдей кейстер + кодтау/декодтау.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import * as core from "../src/core.js";

const sha8 = (s) => new Uint8Array(createHash("sha256").update(s).digest().subarray(0, 8));

describe("Anchor дискриминаторлары", () => {
  for (const [name, d] of Object.entries(core.IX_DISCRIMINATOR)) {
    test(`global:${name}`, () => assert.deepEqual(d, sha8(`global:${name}`)));
  }
  for (const [name, d] of Object.entries(core.ACCOUNT_DISCRIMINATOR)) {
    test(`account:${name}`, () => assert.deepEqual(d, sha8(`account:${name}`)));
  }
});

describe("Нұсқаулық деректері", () => {
  test("deposit = дискриминатор + u64 LE", () => {
    const d = core.ixData.deposit(1_000_000n);
    assert.equal(d.length, 16);
    assert.deepEqual(d.slice(0, 8), core.IX_DISCRIMINATOR.deposit);
    assert.deepEqual([...d.slice(8)], [0x40, 0x42, 0x0f, 0, 0, 0, 0, 0]);
  });
  test("withdraw u64::MAX", () => {
    assert.deepEqual([...core.ixData.withdraw(core.U64_MAX).slice(8)], Array(8).fill(255));
  });
  test("init_user — тек дискриминатор", () => assert.equal(core.ixData.initUser().length, 8));
  test("u64 ауқымынан тыс сан қабылданбайды", () => {
    assert.throws(() => core.encodeU64(-1n), RangeError);
    assert.throws(() => core.encodeU64(core.U64_MAX + 1n), RangeError);
  });
});

describe("Share-математика (math.rs-пен бірдей)", () => {
  test("бірінші депозит 1:1", () => assert.equal(core.sharesForDeposit(1000, 0, 0), 1000n));
  test("пропорционал депозит", () => assert.equal(core.sharesForDeposit(200, 1000, 500), 100n));
  test("төмен дөңгелектенеді", () => assert.equal(core.sharesForDeposit(1, 3, 1), 0n));
  test("пропорционал шығару", () => assert.equal(core.assetsForShares(500, 1800, 1500), 600n));
  test("толық шығару", () => assert.equal(core.assetsForShares(1500, 1800, 1500), 1800n));
  test("бос vault-тан шығару — қате", () => assert.throws(() => core.assetsForShares(1, 0, 0)));
  test("депозит → шығару ешқашан пайда әкелмейді", () => {
    const [assets, supply] = [1_000_003n, 999_999n];
    const s = core.sharesForDeposit(777n, assets, supply);
    assert.ok(core.assetsForShares(s, assets + 777n, supply + s) <= 777n);
  });
  test("u64::MAX-та overflow жоқ", () => {
    const M = core.U64_MAX;
    assert.equal(core.sharesForDeposit(M, M, M), M);
  });
});

describe("Валидация (бағдарлама қателерімен бірдей)", () => {
  const base = { totalAssets: 1000n, totalShares: 1000n, depositCap: 0n, paused: false };
  test("0 → ZeroAmount", () => assert.equal(core.validateDeposit({ ...base, amount: 0n }), "ZeroAmount"));
  test("pause → VaultPaused", () =>
    assert.equal(core.validateDeposit({ ...base, paused: true, amount: 1n }), "VaultPaused"));
  test("лимит → DepositCapExceeded", () =>
    assert.equal(core.validateDeposit({ ...base, depositCap: 1500n, amount: 501n }), "DepositCapExceeded"));
  test("лимит шегінде — OK", () =>
    assert.equal(core.validateDeposit({ ...base, depositCap: 1500n, amount: 500n }), null));
  test("share 0 → ZeroShares", () =>
    assert.equal(core.validateDeposit({ ...base, totalAssets: 3n, totalShares: 1n, amount: 1n }), "ZeroShares"));
  test("баланс жетпейді", () =>
    assert.equal(core.validateDeposit({ ...base, amount: 10n, balance: 5n }), "InsufficientBalance"));
  test("шығару: share жетпейді", () =>
    assert.equal(
      core.validateWithdraw({ shares: 11n, totalAssets: 100n, totalShares: 100n, shareBalance: 10n }),
      "InsufficientShares"
    ));
  test("шығару: vault-та бос ликвидтілік жетпейді", () =>
    assert.equal(
      core.validateWithdraw({
        shares: 50n,
        totalAssets: 100n,
        totalShares: 100n,
        shareBalance: 100n,
        vaultLiquidity: 20n,
      }),
      "InsufficientLiquidity"
    ));
  test("шығару: OK", () =>
    assert.equal(
      core.validateWithdraw({ shares: 10n, totalAssets: 100n, totalShares: 100n, shareBalance: 10n }),
      null
    ));
});

describe("Аккаунттарды декодтау", () => {
  const key = (n) => new Uint8Array(32).fill(n);
  const u64 = (v) => core.encodeU64(v);
  const i32 = (v) => {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setInt32(0, v, true);
    return b;
  };
  const cat = (...p) => Uint8Array.from(p.flatMap((x) => [...x]));

  test("VaultConfig", () => {
    const data = cat(
      core.ACCOUNT_DISCRIMINATOR.VaultConfig,
      key(1), key(2), key(3), key(4),
      u64(5_000_000n), u64(0n), [1], [254], [253], [252]
    );
    const c = core.decodeVaultConfig(data);
    assert.deepEqual(c.tokenMint, key(2));
    assert.equal(c.totalAssets, 5_000_000n);
    assert.equal(c.depositCap, 0n);
    assert.equal(c.paused, true);
    assert.equal(c.vaultTokenBump, 252);
  });

  test("UserPosition", () => {
    const data = cat(core.ACCOUNT_DISCRIMINATOR.UserPosition, key(7), key(8), u64(100n), u64(90n), u64(1_700_000_000n), [255]);
    const p = core.decodeUserPosition(data);
    assert.equal(p.deposited, 100n);
    assert.equal(p.shares, 90n);
    assert.equal(p.lastUpdate, 1_700_000_000n);
  });

  test("Strategy (теріс тиктер)", () => {
    const data = cat(
      core.ACCOUNT_DISCRIMINATOR.Strategy,
      key(1), key(2), key(3), key(4), key(5), key(6), key(9),
      i32(-120), i32(60), u64(42n), [250], [251]
    );
    const s = core.decodeStrategy(data);
    assert.equal(s.tickLower, -120);
    assert.equal(s.tickUpper, 60);
    assert.equal(s.allocated, 42n);
    assert.equal(core.positionStatus(s, 0), "in-range");
    assert.equal(core.positionStatus(s, 60), "out-of-range");
    assert.equal(core.positionStatus(s, -121), "out-of-range");
    assert.equal(core.positionStatus({ ...s, positionNftMint: new Uint8Array(32) }, 0), "none");
  });

  test("басқа аккаунтты VaultConfig деп оқуға болмайды", () => {
    const data = cat(core.ACCOUNT_DISCRIMINATOR.Strategy, new Uint8Array(200));
    assert.throws(() => core.decodeVaultConfig(data), /дискриминатор/);
  });

  test("SPL Mint және Token Account", () => {
    const mint = new Uint8Array(82);
    mint.set(u64(123_456n), 36);
    mint[44] = 6;
    assert.deepEqual(core.decodeMint(mint), { supply: 123_456n, decimals: 6 });
    const acc = new Uint8Array(165);
    acc.set(key(3), 0);
    acc.set(u64(999n), 64);
    assert.equal(core.decodeTokenAccount(acc).amount, 999n);
  });

  test("Raydium PoolState", () => {
    const data = new Uint8Array(1544);
    data.set(key(10), 73); // mint0
    data.set(key(11), 105); // mint1
    data[233] = 9;
    data[234] = 6;
    new DataView(data.buffer).setUint16(235, 10, true);
    data.set(u64(1n << 32n), 253 + 8); // sqrt_price_x64 = 2^96 → sqrt = 2^32
    new DataView(data.buffer).setInt32(269, -42, true);
    const p = core.decodeClmmPool(data);
    assert.deepEqual(p.mint0, key(10));
    assert.equal(p.tickSpacing, 10);
    assert.equal(p.tickCurrent, -42);
    assert.equal(p.sqrtPriceX64, 1n << 96n);
  });
});

describe("Форматтау және бағалар", () => {
  test("parseAmount", () => {
    assert.equal(core.parseAmount("12.5", 6), 12_500_000n);
    assert.equal(core.parseAmount("0,000001", 6), 1n);
    assert.equal(core.parseAmount("7", 0), 7n);
    assert.throws(() => core.parseAmount("1.0000001", 6));
    assert.throws(() => core.parseAmount("abc", 6));
    assert.throws(() => core.parseAmount("-1", 6));
  });
  test("formatAmount", () => {
    assert.equal(core.formatAmount(12_500_000n, 6), "12.5");
    assert.equal(core.formatAmount(1_234_567_000_000n, 6), "1 234 567");
    assert.equal(core.formatAmount(1n, 6, 4), "0");
  });
  test("parse ↔ format айналымы", () => {
    for (const s of ["0.1", "1000", "3.141592"]) {
      assert.equal(core.formatAmount(core.parseAmount(s, 6), 6), s.replace("1000", "1 000"));
    }
  });
  test("share бағасы", () => {
    assert.equal(core.sharePrice(0n, 0n), 1);
    assert.equal(core.sharePrice(1800n, 1500n), 1.2);
  });
  test("sqrtPriceX64 → баға", () => {
    assert.equal(core.sqrtPriceX64ToPrice(1n << 64n, 6, 6), 1);
    assert.ok(Math.abs(core.sqrtPriceX64ToPrice(2n << 64n, 9, 6) - 4000) < 1e-6);
  });
  test("tick → баға", () => {
    assert.equal(core.tickToPrice(0, 6, 6), 1);
    assert.ok(Math.abs(core.tickToPrice(6932, 6, 6) - 2) < 1e-3);
  });
  test("Anchor қате коды → атау", () => {
    assert.equal(core.vaultErrorFromLogs("custom program error: 0x1771"), "VaultPaused");
    assert.equal(core.vaultErrorFromLogs("custom program error: 0x1772"), "DepositCapExceeded");
    assert.equal(core.vaultErrorFromLogs("ok"), null);
  });
});
