# Апта 12 — Raydium арқылы swap

> **Тапсырма:** vault-тағы токендерді Raydium CLMM пулы арқылы айырбастау. Алынатын соманың ең аз мөлшеріне шектеу (slippage) қою.
>
> **Оқу нәтижесі:** PO3 · **Әдебиет:** Solana Superteams курсы; Raydium құжаттамасы · **Салмағы:** 5%
>
> Негізі: [11-апта — CLMM пулы және стратегия](../week-11)

---

## 🎯 Не жасалды

| Файл | Өзгеріс |
|---|---|
| `instructions/strategy_op.rs` | 🆕 `StrategyOp`: Raydium операцияларына ортақ аккаунттар (әкімші, config, strategy, vault_authority, токен аккаунттар, CLMM program) |
| `instructions/raydium_swap.rs` | 🆕 `swap_via_raydium(amount_in, minimum_amount_out, a_to_b)`: Raydium `swap_v2`-ге CPI жасайды |
| `errors.rs` | 🆕 `SlippageNotSet`, `SlippageExceeded` |
| `scripts/week12-swap.ts` | 🆕 Баға ұсынысын есептеп, своп жасайтын devnet скрипті |

## 🔄 Своп қалай жұмыс істейді

```mermaid
sequenceDiagram
    actor Admin
    participant S as week12-swap.ts
    participant V as LiquidityVault
    participant R as Raydium CLMM
    participant T as Token Program
    S->>R: getPoolInfoFromRpc + computeAmountOut (quote)
    S->>S: min_out = quote × (1 − slippage), баға әсерін тексеру
    Admin->>V: swap_via_raydium(amount_in, min_out, a_to_b)
    V->>V: тексеру: min_out > 0, баланс, пул/аккаунттар стратегияныкі
    V->>R: CPI swap_v2 [invoke_signed: vault_authority PDA]
    R->>T: transfer strategy_in → pool vault
    R->>T: transfer pool vault → strategy_out
    R-->>V: other_amount_threshold тексерілді
    V->>V: reload(): алынған ≥ min_out? әйтпесе SlippageExceeded
```

## 🛡 Slippage қорғанысы: үш деңгей

| Деңгей | Қайда | Не тексереді |
|---|---|---|
| 1 | Скрипт | Баға әсері 5%-дан асса, транзакция жіберілмейді |
| 2 | Raydium `swap_v2` | `other_amount_threshold = minimum_amount_out` → `TooLittleOutputReceived` |
| 3 | Біздің бағдарлама | `minimum_amount_out > 0` міндетті. CPI-дан кейін `token.reload()` жасап, нақты алынған соманы өзіміз тексереміз |

$$
\text{min\_out} = \text{quote\_out} \times (1 - \text{slippage})
$$

## 🔐 Қауіпсіздік

- Тек **vault әкімшісі** шақыра алады (`has_one = authority`).
- Raydium аккаунттары `remaining_accounts` арқылы келеді, бірақ бағдарлама маңыздыларын тексереді:
  - `[0]` payer = `vault_authority` PDA;
  - `[2]` pool = `strategy.pool_state`;
  - `[3]`, `[4]` input/output = стратегияның өз токен аккаунттары.
- CLMM program адресі тұрақты (`RAYDIUM_CLMM_PROGRAM_ID`). Басқа бағдарламаға PDA қолтаңбасын беру мүмкін емес.

## 🚀 Іске қосу (devnet)

```bash
yarn week12:swap A 100          # 100 VLTA → VLTB, slippage 1%
yarn week12:swap B 50 0.005     # 50 VLTB → VLTA, slippage 0.5%
```

Мысал шығысы:

```
Своп: 100 VLTA → ~99.74 VLTB
Минимум (slippage 1%): 98.74
Баға әсері: 0.01%
✅ Алынды: 99.74 VLTB
```
