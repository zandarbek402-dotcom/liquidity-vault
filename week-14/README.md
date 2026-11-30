# Апта 14 — CAPSTONE BUILD WEEK: Liquidity Vault

> **Тапсырма:** өнімді аяқтау — әмиян қосылатын қарапайым веб-интерфейс, тесттер және README.
>
> **Оқу нәтижесі:** PO5 · **Әдебиет:** «Блокчейн на практике» оқу құралы; Solana Superteams курсы · **Салмағы:** 30%
>
> Негізі: [8–10 — vault](../week-8) → [11 — пул](../week-11) → [12 — swap](../week-12) → [13 — CLMM позиция](../week-13)

---

## 🧩 Өнім туралы

**Liquidity Vault** — Solana-дағы DeFi-vault. Пайдаланушы токен салады да, оның орнына vault-тағы үлесін көрсететін **share-токен** алады. Vault әкімшісі жиналған капиталды **Raydium CLMM** пулына орналастырады (своп, тар диапазонда позиция, комиссия жинау, rebalance). Пайдаланушы кез келген уақытта share-ді жағып, үлесіне сай токенін қайтарып ала алады.

```mermaid
flowchart LR
    U[👤 Пайдаланушы<br/>Phantom / Solflare] -- deposit --> V[(Vault PDA<br/>vault_token)]
    V -- share-токен --> U
    U -- withdraw: share жағу --> V
    V -- allocate --> S[Strategy PDA<br/>token_a / token_b]
    S -- swap_via_raydium<br/>open_position / collect / close --> R[[Raydium CLMM пулы]]
    R -- комиссия --> S
```

| Қабат | Не бар | Қайда |
|---|---|---|
| On-chain бағдарлама | 12 нұсқаулық: vault, депозит/шығару, стратегия, swap, CLMM позициясы | `programs/liquidity_vault/` |
| **Веб-интерфейс (жаңа)** | Әмиян қосу, vault статистикасы, депозит / шығару, стратегия мен позиция күйі | `app/` |
| Әкімші скрипттері | Токендер, пул, стратегия, swap, позиция (devnet) | `scripts/` |
| Тесттер | Anchor интеграциялық + Rust unit + фронтенд unit + **UI клиентінің e2e** | `tests/`, `app/test/`, `math.rs` |

## 🖥️ Веб-интерфейс (`app/`)

Build қадамы жоқ: таза HTML + ES-модульдер, `@solana/web3.js` CDN-нен (esm.sh) жүктеледі.

**Мүмкіндіктер**

- 🔌 **Әмиян қосу** — Phantom, Solflare, Backpack (injected provider); бұрын рұқсат берілсе, автоматты қайта қосылу.
- 📊 **Vault статистикасы** — TVL (`total_assets`), share бағасы, vault-тағы бос токен, стратегиядағы капитал, депозит лимиті, pause күйі.
- 👤 **Менің позициям** — токен және share балансы, share-дің токендегі құны, vault-тағы үлесім (%).
- 💰 **Депозит** — бірінші депозитте `init_user` + `deposit` **бір транзакцияда** жіберіледі; алынатын share алдын ала есептеледі.
- 💸 **Шығару** — `MAX` батырмасы, қайтарылатын токенді алдын ала көрсету, vault-та бос ликвидтілік жетпесе ескерту.
- 🌊 **Raydium стратегиясы** — пул, ағымдағы баға мен тик, позиция диапазоны, 🟢 диапазон ішінде / 🔴 диапазоннан тыс.
- 🛡️ **Қателерден қорғау** — транзакция әмиянға жіберілмес бұрын симуляцияланады; Anchor қате коды (`0x1771` → `VaultPaused`) түсінікті мәтінге айналады. Сол тексерістер (`ZeroAmount`, `VaultPaused`, `DepositCapExceeded`, `ZeroShares`, `InsufficientShares`) форма деңгейінде де бар.
- 🔗 Әр транзакцияға Solana Explorer сілтемесі; devnet/localnet ауыстырғышы; devnet-те `+1 SOL airdrop`.

**Құрылымы**

| Файл | Рөлі |
|---|---|
| `app/src/core.js` | Тәуелділіксіз логика: Anchor дискриминаторлары, Borsh кодтау, аккаунттарды декодтау (`VaultConfig`, `UserPosition`, `Strategy`, SPL, Raydium `PoolState`), `math.rs`-тің BigInt көшірмесі, валидация |
| `app/src/client.js` | PDA-лар, нұсқаулықтар (аккаунт реті Rust `#[derive(Accounts)]`-пен бірдей), бір `getMultipleAccountsInfo` сұранысымен күйді оқу |
| `app/src/main.js` | UI: әмиян, формалар, рендер, транзакция журналы |
| `app/serve.mjs` | Тәуелділіксіз статикалық сервер + `scripts/.devnet-state.json`-ды береді (минт автоматты толады) |

> IDL-ге тәуелді емес: нұсқаулықтар мен аккаунт форматы қолмен кодталған, ал дұрыстығын тесттер дискриминаторларды `sha256`-мен қайта есептеп және localnet-те нақты бағдарламаға транзакция жіберіп тексереді.

## 🚀 Іске қосу

### 1. Бағдарлама және devnet ортасы (11–13 апталардағыдай)

```bash
cd week-14
yarn install
anchor keys sync && anchor build
anchor deploy --provider.cluster devnet

yarn week11:tokens    # VLTA / VLTB тест токендері
yarn week11:pool      # Raydium CLMM пулы
yarn week11:setup     # vault + стратегия
yarn week13 open 5 1000   # (міндетті емес) CLMM позициясы
```

### 2. Веб-интерфейс

```bash
yarn app              # → http://localhost:5173
```

1. Браузерде Phantom-ды **Devnet**-ке ауыстырыңыз (Settings → Developer Settings → Testnet Mode).
2. «Әмиянды қосу» → рұқсат беру.
3. Минт өрісі `scripts/.devnet-state.json`-нан өзі толады (немесе `?mint=<адрес>` / қолмен енгізу).
4. Әмиянға VLTA жіберу: `spl-token transfer <VLTA_MINT> 1000 <ӘМИЯН> --fund-recipient --allow-unfunded-recipient`.
5. Депозит → share алу → шығару.

Localnet үшін: `solana-test-validator` + `anchor deploy`, UI-да **Localnet** таңдаңыз.

## ✅ Тесттер

```bash
anchor test        # Anchor интеграциялық тесттер + UI клиентінің localnet e2e-тесті
yarn test:app      # фронтенд логикасының 41 unit-тесті (желісіз, ~1 сек)
cargo test -p liquidity_vault   # math.rs unit-тесттері
```

| Тест жинағы | Не тексереді |
|---|---|
| `tests/liquidity_vault.ts` | Депозит/шығару, pause, лимит, бөгде аккаунттармен шабуылдар, `has_one` |
| `tests/app-e2e.test.mjs` | **UI жіберетін нұсқаулықтар** localnet-те: vault құру, `init_user + deposit` бір tx-та, шығару, күйді оқу, қате кодтарын тану |
| `app/test/core.test.mjs` | Дискриминаторлар (`sha256`-пен), Borsh кодтау, барлық аккаунт декодерлері, `math.rs`-пен бірдей кейстер, валидация, форматтау, тик → баға |
| `math.rs` (`cargo test`) | Share-математика: 1:1, пропорция, дөңгелектеу, overflow, «депозит→шығару пайда әкелмейді» |

## 🔐 Қауіпсіздік

- Фронтенд ешқандай құпия кілт сақтамайды — қол қоюды тек әмиян жасайды.
- Әр транзакция алдымен симуляцияланады; қате болса, әмиян терезесі ашылмайды.
- Барлық тексерістер on-chain қайталанады (UI тексерісі — тек ыңғайлылық үшін).
- Пайдаланушы `pause` кезінде де шыға алады — қаражат бұғатталмайды.
- Стратегия операциялары (swap, позиция) тек vault әкімшісіне рұқсат етілген; UI оларды тек оқиды.

## 🎤 Demo Day (15-апта) сценарийі — 5–7 минут

1. **Мәселе** (30 с): DeFi-де пассив ликвидтілікті басқару қиын — CLMM диапазонын үнемі қадағалау керек.
2. **Шешім** (30 с): vault — пайдаланушы тек депозит салады, стратегияны бағдарлама орындайды.
3. **Live demo** (3–4 мин): әмиян қосу → депозит → share алу → `yarn week12:swap` → `yarn week13 status` (UI-да 🟢/🔴) → rebalance → шығару.
4. **Архитектура** (1 мин): PDA-лар, CPI Raydium-ға, `invoke_signed`.
5. **Келесі қадамдар** (30 с): автоматты rebalance (keeper), бірнеше пул, комиссияны share бағасына қосу.
