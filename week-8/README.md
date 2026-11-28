# Апта 8 — РК1 · BUILD SPRINT: Liquidity Vault каркасы

> **Тапсырма:** сквозной жобаны бастау — пайдаланушы токендерін қабылдап, оларды ликвидтілік пулына орналастыратын DeFi-vault. Дайын шаблонда vault каркасын жинау: **баптау аккаунты (config)**, **пайдаланушы PDA-сы** және **share-токен**.
>
> **Оқу нәтижесі:** PO2 · **Әдебиет:** Solana Superteams курсы · **Салмағы:** 5%

---

## 🎯 Не жасалды

| Компонент | Түрі | Seeds | Сипаттама |
|---|---|---|---|
| `VaultConfig` | PDA аккаунт | `["vault_config", token_mint]` | Vault баптаулары: әкімші, минттер, лимит, pause |
| `share_mint` | PDA SPL Mint | `["share_mint", vault_config]` | Vault үлесін білдіретін токен; mint authority = `VaultConfig` |
| `vault_token_account` | PDA Token Account | `["vault_token", vault_config]` | Ликвидтілік пулы; иесі = `VaultConfig` |
| `UserPosition` | PDA аккаунт | `["user_position", vault_config, owner]` | Пайдаланушының vault-тағы позициясы |

### Нұсқаулықтар (instructions)

| Нұсқаулық | Кім шақырады | Не істейді |
|---|---|---|
| `initialize_vault(deposit_cap)` | Әкімші | Config, share mint және пул аккаунтын бір транзакцияда құрады |
| `init_user()` | Пайдаланушы | Өзінің `UserPosition` PDA-сын ашады |
| `update_config(cap?, paused?)` | Тек әкімші | Депозит лимитін / pause күйін өзгертеді |

## 🏗 Архитектура

```mermaid
flowchart TD
    A[Admin] -->|initialize_vault| C[VaultConfig PDA]
    C -->|mint authority| S[Share Mint PDA]
    C -->|owner| V[Vault Token Account PDA]
    T[Token Mint, мысалы USDC] -.-> C
    U[User] -->|init_user| P[UserPosition PDA]
    P -.->|vault| C
```

**Неге PDA?** Share-токен шығару және пулдан токен алу құқығы жеке кілтте емес, бағдарламаның өзінде (PDA) болады. Сондықтан ешкім (тіпті әкімші де) пулдағы токендерді бағдарлама логикасынан тыс ала алмайды.

## 📁 Құрылымы

```
week-8/
├── Anchor.toml
├── programs/liquidity_vault/src/
│   ├── lib.rs                 # #[program] — кіру нүктесі
│   ├── constants.rs           # PDA seed-тер
│   ├── state.rs               # VaultConfig, UserPosition
│   ├── errors.rs              # VaultError
│   ├── events.rs              # emit!() оқиғалары
│   └── instructions/
│       ├── initialize_vault.rs
│       ├── init_user.rs
│       └── update_config.rs
└── tests/liquidity_vault.ts   # 6 интеграциялық тест
```

## 🚀 Іске қосу

Талаптар: Rust, Solana CLI ≥ 1.18, Anchor 0.30.1, Node 18+, Yarn.

```bash
cd week-8
yarn install
anchor keys sync     # program id-ді өз кілтіңізге ауыстырады
anchor build
anchor test
```

### Тесттер

- ✅ vault-ты инициализациялайды
- ✅ share mint және vault token account PDA-ға тиесілі
- ✅ бір минтке екінші vault құруға болмайды
- ✅ пайдаланушы PDA-сын ашады
- ✅ әкімші pause және cap өзгерте алады
- ✅ бөгде адам config өзгерте алмайды (`Unauthorized`)

---

## 📝 РК1: 1–7 апталар тақырыптары бойынша қысқа конспект

| # | Тақырып | Негізгі ұғымдар |
|---|---|---|
| 1 | Solana архитектурасы | Proof of History, Tower BFT, Sealevel (параллель орындау), Gulf Stream |
| 2 | Аккаунттар моделі | Барлығы — аккаунт; `owner`, `lamports`, `data`, `executable`; rent-exempt |
| 3 | Транзакциялар | Instruction = program_id + accounts + data; қолтаңбалар, recent blockhash, комиссия |
| 4 | Rust негіздері | Ownership, borrowing, `Result`/`Option`, struct/enum, trait |
| 5 | Anchor | `#[program]`, `#[derive(Accounts)]`, constraints (`init`, `mut`, `has_one`, `seeds`), IDL |
| 6 | PDA | `find_program_address`, bump, бағдарлама атынан қол қою (`invoke_signed`) |
| 7 | SPL Token | Mint, Token Account, ATA, `mint_to`, `transfer`, `burn`, decimals |

**Жиі сұрақтар:**
- *PDA мен кәдімгі аккаунттың айырмасы?* — PDA-ның жеке кілті жоқ (ed25519 қисығынан тыс), оған тек оны туғызған бағдарлама seeds + bump арқылы «қол қоя» алады.
- *`space = 8 + INIT_SPACE` неге 8?* — Anchor аккаунт түрін анықтайтын 8 байттық дискриминатор.
- *`has_one = authority` не тексереді?* — `vault_config.authority == authority.key()`; әйтпесе қате.
