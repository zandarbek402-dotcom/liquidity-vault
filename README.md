# 🏦 Liquidity Vault — Solana Superteam курсы (8–15 апталар)

Сквозной жоба: пайдаланушы токендерін қабылдап, оларды **Raydium CLMM** ликвидтілік пулына орналастыратын DeFi-vault.

`Anchor 0.30.1` · `SPL Token` · `PDA` · `CPI` · `Raydium CLMM`

Әр апта — өз папкасындағы толық Anchor жобасы. Әр келесі апта алдыңғысының үстіне құрылады.

| Апта | Тақырып | Не жасалды | Папка |
|:---:|---|---|---|
| 8 | РК1; BUILD SPRINT: каркас Liquidity Vault | Config аккаунты, пайдаланушы PDA-сы, share-токен | [`week-8/`](./week-8) |
| 9 | Vault: депозит және share-токендер | `deposit` — токен салу → share алу | [`week-9/`](./week-9) |
| 10 | CPI және vault-тан шығару | `withdraw` — share жағу → PDA қолтаңбасымен қайтару | [`week-10/`](./week-10) |
| 11 | AMM және CLMM (Raydium) | Тест токендері, devnet CLMM пулы, vault стратегиясы | [`week-11/`](./week-11) |
| 12 | Swap через Raydium | `swap_via_raydium` — vault-тан своп, slippage шектеуі | [`week-12/`](./week-12) |
| 13 | Позиция в CLMM-пуле | Позиция ашу, комиссия жинау, жабу, rebalance | [`week-13/`](./week-13) |
| 14 | CAPSTONE BUILD WEEK | Әмиян қосылатын веб-интерфейс, e2e + unit тесттер, README | [`week-14/`](./week-14) |
| 15 | РК2; SOLANA DEMO DAY | Offline интерактивті демо, сөз мәтіні, сұрақ-жауап, дайындық тізімі | [`week-15/`](./week-15) |

## Іске қосу

```bash
cd week-N
yarn install
anchor keys sync
anchor build
anchor test
```

## Жылдам ашу

| Не | Команда |
|---|---|
| Веб-интерфейс (devnet, Phantom) | `cd week-14 && yarn app` → http://localhost:5173 |
| Offline демо (ештеңе орнатпай) | `week-15/demo/index.html` файлын браузерде ашу |
| Тесттер | `cd week-14 && yarn test:app && anchor test` |

Талаптар: Rust, Solana CLI ≥ 1.18, Anchor CLI 0.30.1, Node 18+, Yarn.
