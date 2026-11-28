# Апта 13 — CLMM-пулдағы позиция (Raydium)

> **Тапсырма:** vault атынан таңдалған баға диапазонында позиция ашу, комиссияларды жинау, позицияны жабу және баға диапазоннан шыққанда оны жаңа диапазонға ауыстыру.
>
> **Оқу нәтижесі:** PO3 · **Әдебиет:** Solana Superteams курсы; Raydium құжаттамасы · **Салмағы:** 5%
>
> Негізі: [11 — пул және стратегия](../week-11) → [12 — swap](../week-12)

---

## 🎯 Не жасалды

### On-chain: `instructions/raydium_position.rs`

| Нұсқаулық | Raydium CPI | Не істейді |
|---|---|---|
| `open_position(tick_lower, tick_upper, …, liquidity, amount_0_max, amount_1_max)` | `open_position_v2` | Позиция ашады. NFT иесі — `vault_authority` PDA, токендер стратегия аккаунттарынан алынады |
| `decrease_liquidity(liquidity, amount_0_min, amount_1_min)` | `decrease_liquidity_v2` | Ликвидтілікті азайтады. **`liquidity = 0` болса — тек комиссия жинайды** |
| `close_position()` | `close_position` | Бос позицияны жабады: NFT жағылады, rent қайтарылады |

`Strategy` аккаунты ашық позицияны (NFT минті, `tick_lower`, `tick_upper`) сақтайды. Бір уақытта тек бір позиция ашық бола алады.

### Скрипт: `yarn week13 <команда>`

| Команда | Не істейді |
|---|---|
| `open [ауқым%] [VLTA]` | Ағымдағы баға ± ауқым% диапазонында позиция ашады |
| `status` | Бағаны, тикті, диапазонды, ликвидтілікті көрсетеді (🟢 ішінде / 🔴 тыс) |
| `collect` | Комиссияларды стратегия аккаунттарына жинайды |
| `close` | Барлық ликвидтілікті алып (slippage 1%), позицияны бір транзакцияда жабады |
| `rebalance [ауқым%]` | Баға диапазоннан шықса, жабады да, жаңа баға айналасында қайта ашады |

## 🔄 Позицияның өмірлік циклі

```mermaid
stateDiagram-v2
    [*] --> Open: open (баға ± ауқым)
    Open --> InRange
    InRange --> InRange: своптар → комиссия жиналады
    InRange --> InRange: collect (decrease 0)
    InRange --> OutOfRange: баға шекарадан шықты
    OutOfRange --> Closed: close (decrease all + close)
    Closed --> Open: rebalance → жаңа диапазон
    InRange --> Closed: close
    Closed --> [*]
```

## 📐 Диапазон қалай есептеледі

1. Пулдың ағымдағы бағасы $P$ алынады.
2. Шекаралар: $P_{low} = P(1 - r)$, $P_{high} = P(1 + r)$.
3. `TickUtils.getPriceAndTick` бағаларды tickSpacing-ке еселі тиктерге айналдырады: $\text{tick} = \log_{1.0001} P$.
4. Tick array бастауы: $\lfloor \text{tick} / (\text{spacing} \cdot 60) \rfloor \cdot \text{spacing} \cdot 60$.
5. `PoolUtils.getLiquidityAmountOutFromAmountIn` берілген VLTA мөлшерінен $L$ ликвидтілігін және екінші токеннің керек мөлшерін (slippage-пен `amount_max`) есептейді.

**Неге ауыстыру (rebalance) керек?** Баға диапазоннан шыққанда позиция толығымен бір токенге айналады да, комиссия табуды тоқтатады. Rebalance позицияны жауып, капиталды жаңа баға айналасына қайта салады.

## 🔐 Қауіпсіздік

- Барлық операцияларды тек **vault әкімшісі** жасай алады.
- Позиция NFT-сі `vault_authority` PDA-ға тиесілі. Оны тек бағдарлама `invoke_signed` арқылы басқарады, ешкім ұрлай алмайды.
- Бағдарлама Raydium аккаунттарын тексереді: payer/owner = `vault_authority`, pool = `strategy.pool_state`. Токен аккаунттар тек стратегияныкі бола алады. `close_position`-да NFT = `strategy.position_nft_mint`.
- Ликвидтілікті алғанда `amount_min` slippage-пен беріледі.

## 🚀 Демо сценарий (devnet)

```bash
yarn week13 open 5 1000      # ±5% диапазон, 1000 VLTA
yarn week12:swap A 500       # саудалар → комиссия
yarn week12:swap B 400
yarn week13 status
yarn week13 collect          # комиссия жинау
yarn week12:swap A 3000      # бағаны диапазоннан шығару
yarn week13 status           # 🔴 диапазоннан тыс
yarn week13 rebalance 5      # жабу → жаңа диапазон
yarn week13 close
```
