# Апта 11 — AMM және шоғырландырылған ликвидтілік (Raydium CLMM)

> **Тапсырма:** ликвидтілік пулдары мен баға диапазондарының қалай жұмыс істейтінін түсіну. Өз тест токендеріңді және devnet-те Raydium CLMM пулын құру.
>
> **Оқу нәтижесі:** PO3 · **Әдебиет:** Solana Superteams курсы; Raydium құжаттамасы · **Салмағы:** 5%
>
> Негізі: [8](../week-8) → [9](../week-9) → [10](../week-10)

---

## 📚 Теория

### AMM (x · y = k)

Классикалық AMM-де пулда екі токен бар: `x` және `y`. Своп кезінде олардың көбейтіндісі тұрақты қалады:

$$x \cdot y = k, \qquad P = \frac{y}{x}$$

Ликвидтілік **бүкіл баға ауқымына, 0-ден ∞-ке дейін** біркелкі жайылады. Сондықтан капиталдың көбі ешқашан болмайтын бағаларда «ұйықтап» жатады.

### CLMM — шоғырландырылған ликвидтілік

CLMM-де (Concentrated Liquidity Market Maker) провайдер ликвидтілікті **өзі таңдаған баға диапазонына** `[P_lower, P_upper]` салады.

| Ұғым | Мағынасы |
|---|---|
| **Tick** | Дискретті баға қадамы: $P(i) = 1.0001^{\,i}$. Әр тик бағаны 0.01%-ға өзгертеді |
| **tickSpacing** | Позиция шекаралары тек осы қадамға еселі тиктерде бола алады (ammConfig-пен келеді, комиссия деңгейімен байланысты) |
| **Tick array** | 60 тикті сақтайтын аккаунт: `start = ⌊tick / (spacing·60)⌋ · spacing·60` |
| **sqrtPriceX64** | Пул бағаны $\sqrt{P} \cdot 2^{64}$ түрінде сақтайды (Q64.64) |
| **Liquidity (L)** | Диапазон ішіндегі «виртуал» тереңдік: $L = \Delta y / \Delta\sqrt{P}$ |
| **Позиция** | NFT ретінде шығарылады; иесі комиссия жинап, ликвидтілікті өзгерте алады |

**Баға диапазонының әсері:**
- Баға **диапазон ішінде** болса, позицияда екі токен де бар және ол комиссия табады.
- Баға **диапазоннан төмен** түссе, позиция толығымен A токеніне айналады, комиссия тоқтайды.
- Баға **диапазоннан жоғары** көтерілсе, позиция толығымен B токеніне айналады, комиссия тоқтайды.

Тар диапазонда капитал тиімділігі жоғары, бірақ баға жиі шығып кетеді. Сондықтан 13-аптада позицияны ауыстыру (reposition) логикасы бар.

## 🎯 Не жасалды

### On-chain (бағдарлама)

| Файл | Өзгеріс |
|---|---|
| `raydium.rs` | 🆕 Raydium CLMM-ге CPI көмекшілері: program id (devnet), нұсқаулық дискриминаторлары, PoolState-тен минттерді оқу |
| `instructions/init_strategy.rs` | 🆕 `init_strategy`: vault-ты CLMM пулына байланыстырады. Пулдың иесі Raydium екенін және минттері vault минттерімен сәйкес келетінін тексереді |
| `instructions/strategy_funds.rs` | 🆕 `allocate` / `deallocate`: токендерді vault пулы мен стратегия арасында жылжытады (тек әкімші) |
| `state.rs` | 🆕 `Strategy` аккаунты |

**Неге жаңа `vault_authority` PDA?** Raydium позиция ашқанда жаңа аккаунттар құрады, ал олардың rent-ін `payer` төлейді. Деректері бар PDA (`VaultConfig`) System Program арқылы lamports жібере алмайды. Сондықтан деректері жоқ, system-owned PDA `["vault_authority", vault_config]` енгіздік. Ол стратегияның токен аккаунттарына иелік етеді және Raydium операцияларына `invoke_signed` арқылы қол қояды.

```mermaid
flowchart LR
    V[vault_token_account<br/>owner: VaultConfig] -- allocate --> A[strategy token A<br/>owner: vault_authority]
    A -- deallocate --> V
    A <--> R[(Raydium CLMM<br/>VLTA / VLTB пулы)]
    B[strategy token B<br/>owner: vault_authority] <--> R
```

### Devnet скрипттері

| Скрипт | Не істейді |
|---|---|
| `yarn week11:tokens` | Екі тест токенін құрады: **VLTA** және **VLTB** (6 decimals, әрқайсысы 1 000 000) |
| `yarn week11:pool [баға]` | Raydium SDK арқылы **VLTA/VLTB CLMM пулын** құрады (бастапқы баға, ең кіші tickSpacing) |
| `yarn week11:setup` | Vault құрады, депозит салады, `init_strategy` орындайды, vault_authority-ға SOL жібереді, `allocate` жасайды |

Минттер мен пулдың адресі `scripts/.devnet-state.json` файлына сақталады. Келесі апталардың скрипттері сол файлды пайдаланады.

## 🚀 Іске қосу (devnet)

```bash
solana config set --url devnet
solana airdrop 2

anchor build && anchor deploy --provider.cluster devnet
yarn install

yarn week11:tokens
yarn week11:pool 1
yarn week11:setup
```
