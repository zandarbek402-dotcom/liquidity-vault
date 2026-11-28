# Апта 10 — CPI және vault-тан шығару

> **Тапсырма:** шығаруды іске асыру — share-токендер жағылады, vault токендерді пайдаланушыға **Token Program арқылы PDA қолтаңбасымен** қайтарады.
>
> **Оқу нәтижесі:** PO3 · **Әдебиет:** Прасти Наранян «Блокчейн. Разработка приложений»; Solana Superteams курсы · **Салмағы:** 5%
>
> Негізі: [Апта 8 — каркас](../week-8) → [Апта 9 — депозит](../week-9)

---

## 🎯 Не қосылды

| Файл | Өзгеріс |
|---|---|
| `instructions/withdraw.rs` | 🆕 `withdraw(shares)` — екі CPI: `burn` + `transfer` (invoke_signed) |
| `math.rs` | 🆕 `assets_for_shares` + 4 жаңа unit-тест |
| `events.rs` | 🆕 `WithdrawEvent` |
| `lib.rs` | `withdraw` кіру нүктесі |

Енді vault-тың **толық өмірлік циклі** дайын:

```mermaid
flowchart LR
    I[initialize_vault] --> U[init_user] --> D[deposit] --> W[withdraw]
    W -. қайта .-> D
```

## 🔁 CPI дегеніміз не?

**CPI (Cross-Program Invocation)** — бір бағдарламаның басқа бағдарламаны шақыруы. Біздің vault токендерді өзі жылжытпайды — ол **SPL Token Program**-ды шақырады.

| | `CpiContext::new` | `CpiContext::new_with_signer` |
|---|---|---|
| Кім қол қояды | Транзакцияға қол қойған пайдаланушы | Бағдарлама PDA-сы (seeds + bump) |
| Ішінде | `invoke` | `invoke_signed` |
| Біздің мысалда | `burn` — share жағу | `transfer` — vault → user |

PDA-ның жеке кілті жоқ. Runtime `seeds + bump + program_id`-ден адресті қайта есептеп, ол шақырушы бағдарламаға тиесілі екенін тексереді — тек сонда PDA «қол қойды» деп саналады. Сондықтан пулдағы токендерді тек біздің бағдарлама логикасы арқылы ғана алуға болады.

## 🔄 Шығару қалай жұмыс істейді

```mermaid
sequenceDiagram
    actor U as User
    participant P as LiquidityVault
    participant T as Token Program
    U->>P: withdraw(shares)
    P->>P: тексеру: shares > 0, баланс ≥ shares
    P->>P: amount = shares × total_assets / supply
    P->>T: CPI burn(user_share_ata, shares) [қол: user]
    P->>T: CPI transfer(vault → user_ata, amount) [invoke_signed: VaultConfig PDA]
    P->>P: total_assets -= amount, position.update()
    P-->>U: emit WithdrawEvent
```

```rust
// PDA қолтаңбасы: seeds = ["vault_config", token_mint, bump]
let signer_seeds: &[&[&[u8]]] = &[&[VAULT_CONFIG_SEED, token_mint_key.as_ref(), &bump]];

token::transfer(
    CpiContext::new_with_signer(
        token_program,
        Transfer { from: vault_token_account, to: user_token_account, authority: vault_config },
        signer_seeds,
    ),
    amount,
)?;
```

### Шығару формуласы

$$
\text{amount} = \left\lfloor \frac{\text{shares} \times \text{total\_assets}}{\text{total\_shares}} \right\rfloor
$$

### Қауіпсіздік шешімдері

- **Алдымен есептеу, сосын CPI, соңында күй** — сандар share жағылғанға дейінгі күй бойынша есептеледі.
- **Дөңгелектеу vault пайдасына** — `deposit → withdraw` айналымы ешқашан пайда әкелмейді (unit-тест `roundtrip_never_profits`).
- **Pause шығуды бұғаттамайды** — әкімші пайдаланушы қаражатын «қамап» қоя алмайды.
- **`token::authority = user`** — тек өз share-аккаунтыңнан жағуға болады.
- **`has_one = vault_token_account`** — жалған пул аккаунтын жіберу мүмкін емес.

## 🚀 Іске қосу

```bash
cd week-10
yarn install
anchor keys sync
anchor build
anchor test
cargo test -p liquidity_vault
```

### Тесттер (15 интеграциялық + 9 unit)

**Депозит (9-апта):** 1:1 бірінші депозит · пропорционал share · жинақтау · `ZeroAmount` · `VaultPaused` · `DepositCapExceeded` · `ConstraintSeeds`

**Шығару (10-апта):**
- ✅ share жағылады, токендер PDA қолтаңбасымен қайтарылады
- ✅ балансынан көп share шығаруға болмайды (`InsufficientShares`)
- ✅ 0 share шығару қабылданбайды (`ZeroAmount`)
- ✅ pause кезінде де шығуға болады
- ✅ бөгде адам басқаның share-аккаунтынан шығара алмайды (`ConstraintTokenOwner`)
- ✅ жалған vault token account жіберуге болмайды (`ConstraintHasOne`)
- ✅ толық шығару: vault босайды, барлығы өз токенін қайтарады
- ✅ босаған vault-қа қайта депозит 1:1 жұмыс істейді
