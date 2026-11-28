# Апта 9 — Vault: депозит және share-токендер

> **Тапсырма:** депозитті іске асыру — пайдаланушы токендерді vault-қа салады және **share-токендер** (өз үлесін) алады.
>
> **Оқу нәтижесі:** PO2 · **Әдебиет:** Solana Superteams курсы · **Салмағы:** 5%
>
> Негізі: [Апта 8 — каркас](../week-8) (config, user PDA, share mint)

---

## 🎯 Не қосылды

| Файл | Өзгеріс |
|---|---|
| `instructions/deposit.rs` | 🆕 `deposit(amount)` нұсқаулығы |
| `math.rs` | 🆕 share есептеу формуласы + Rust unit-тесттер |
| `events.rs` | 🆕 `DepositEvent` |
| `lib.rs` | `deposit` кіру нүктесі |

## 🔄 Депозит қалай жұмыс істейді

```mermaid
sequenceDiagram
    actor U as User
    participant P as LiquidityVault
    participant T as Token Program
    U->>P: deposit(amount)
    P->>P: тексеру: amount > 0, !paused, cap
    P->>P: shares = amount × supply / total_assets
    P->>T: transfer(user_ata → vault, amount) [қол: user]
    P->>T: mint_to(share_mint → user_share_ata, shares) [қол: VaultConfig PDA]
    P->>P: total_assets += amount, position.update()
    P-->>U: emit DepositEvent
```

### Share формуласы (ERC-4626 стилі)

$$
\text{shares} =
\begin{cases}
\text{amount}, & \text{vault бос болса (1:1)} \\[4pt]
\left\lfloor \dfrac{\text{amount} \times \text{total\_shares}}{\text{total\_assets}} \right\rfloor, & \text{әйтпесе}
\end{cases}
$$

**Мысал:** Алиса 1000 салады → 1000 share. Боб 500 салады → 500 share. Vault кейін 300 пайда тапса (total_assets = 1800), 1 share = 1.2 токен болады — пайда үлеске сай бөлінеді.

### Қауіпсіздік шешімдері

- **Overflow жоқ:** барлық көбейту `u128`-де, `checked_*` операциялары.
- **Дөңгелектеу vault пайдасына** (төмен қарай) — пайдаланушы артық share ала алмайды; `shares == 0` болса — `ZeroShares` қатесі.
- **Donation-шабуылдан қорғаныс:** формула vault-тың нақты балансын емес, ішкі `total_assets` есебін қолданады. Біреу пулға тікелей токен жіберсе, share бағасы бұрмаланбайды.
- **`has_one`** тексерулері: `token_mint`, `share_mint`, `vault_token_account` — config-те сақталғанмен бірдей болуы міндетті. Жалған аккаунт жіберу мүмкін емес.
- **`seeds` тексеруі** `user_position`-да — басқа адамның позициясын пайдалану мүмкін емес.
- **`init_if_needed`** — пайдаланушының share ATA-сы жоқ болса, автоматты түрде құрылады.
- **PDA қолтаңбасы:** share-токенді тек `VaultConfig` PDA шығара алады (`CpiContext::new_with_signer`).

## 🚀 Іске қосу

```bash
cd week-9
yarn install
anchor keys sync
anchor build
anchor test
cargo test -p liquidity_vault   # math.rs unit-тесттері
```

### Тесттер

- ✅ бірінші депозит: share 1:1 шығарылады
- ✅ екінші пайдаланушы пропорционал share алады
- ✅ қайталама депозит позицияны жинақтайды
- ✅ 0 депозит қабылданбайды (`ZeroAmount`)
- ✅ pause кезінде депозит жабық (`VaultPaused`)
- ✅ депозит лимитінен асуға болмайды (`DepositCapExceeded`)
- ✅ басқа біреудің позициясымен депозит жасауға болмайды (`ConstraintSeeds`)
- ✅ `math.rs`: 1:1, пропорция, дөңгелектеу, overflow (4 unit-тест)
