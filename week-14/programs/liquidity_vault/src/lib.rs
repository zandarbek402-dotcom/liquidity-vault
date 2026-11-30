//! # Liquidity Vault
//!
//! Пайдаланушы токендерін қабылдап, оларды Raydium CLMM ликвидтілік
//! пулына орналастыратын DeFi-vault.
//!
//! - 8–10 апта: vault, депозит, шығару (PDA + CPI)
//! - 11 апта: Raydium CLMM пулы және vault стратегиясы
//! - 12 апта: vault-тан Raydium арқылы swap (slippage шектеуімен)
//! - 13 апта: vault атынан CLMM позициясы — ашу, комиссия, жабу, ауыстыру
//! - 14 апта: Capstone — веб-интерфейс (`app/`), e2e-тест, README

use anchor_lang::prelude::*;

pub mod constants;
pub mod errors;
pub mod events;
pub mod instructions;
pub mod math;
pub mod raydium;
pub mod state;

use instructions::*;

declare_id!("Fg6PaFpoGXkYsidMpWTK6W2BeZ7FEfcYkg476zPFsLnS");

#[program]
pub mod liquidity_vault {
    use super::*;

    /// Vault құру (config + share mint + vault token account)
    pub fn initialize_vault(ctx: Context<InitializeVault>, deposit_cap: u64) -> Result<()> {
        initialize_vault::handler(ctx, deposit_cap)
    }

    /// Пайдаланушы позициясын ашу
    pub fn init_user(ctx: Context<InitUser>) -> Result<()> {
        init_user::handler(ctx)
    }

    /// Депозит: токен салу → share-токен алу
    pub fn deposit(ctx: Context<Deposit>, amount: u64) -> Result<()> {
        deposit::handler(ctx, amount)
    }

    /// Шығару: share жағу → токендерді PDA қолтаңбасымен қайтару
    pub fn withdraw(ctx: Context<Withdraw>, shares: u64) -> Result<()> {
        withdraw::handler(ctx, shares)
    }

    /// Vault-ты Raydium CLMM пулына байланыстыру (11-апта)
    pub fn init_strategy(ctx: Context<InitStrategy>) -> Result<()> {
        init_strategy::handler(ctx)
    }

    /// Vault → стратегия: токендерді пулда жұмыс істеуге бөлу
    pub fn allocate(ctx: Context<StrategyFunds>, amount: u64) -> Result<()> {
        strategy_funds::allocate_handler(ctx, amount)
    }

    /// Стратегия → vault: токендерді қайтару
    pub fn deallocate(ctx: Context<StrategyFunds>, amount: u64) -> Result<()> {
        strategy_funds::deallocate_handler(ctx, amount)
    }

    /// Vault токендерін Raydium CLMM арқылы айырбастау (12-апта)
    pub fn swap_via_raydium<'info>(
        ctx: Context<'_, '_, 'info, 'info, StrategyOp<'info>>,
        amount_in: u64,
        minimum_amount_out: u64,
        a_to_b: bool,
    ) -> Result<()> {
        raydium_swap::handler(ctx, amount_in, minimum_amount_out, a_to_b)
    }

    /// Таңдалған баға диапазонында CLMM позициясын ашу (13-апта)
    #[allow(clippy::too_many_arguments)]
    pub fn open_position<'info>(
        ctx: Context<'_, '_, 'info, 'info, StrategyOp<'info>>,
        tick_lower: i32,
        tick_upper: i32,
        tick_array_lower_start: i32,
        tick_array_upper_start: i32,
        liquidity: u128,
        amount_0_max: u64,
        amount_1_max: u64,
    ) -> Result<()> {
        raydium_position::open_handler(
            ctx,
            tick_lower,
            tick_upper,
            tick_array_lower_start,
            tick_array_upper_start,
            liquidity,
            amount_0_max,
            amount_1_max,
        )
    }

    /// Ликвидтілікті азайту; liquidity = 0 — комиссия жинау
    pub fn decrease_liquidity<'info>(
        ctx: Context<'_, '_, 'info, 'info, StrategyOp<'info>>,
        liquidity: u128,
        amount_0_min: u64,
        amount_1_min: u64,
    ) -> Result<()> {
        raydium_position::decrease_handler(ctx, liquidity, amount_0_min, amount_1_min)
    }

    /// Бос позицияны жабу
    pub fn close_position<'info>(
        ctx: Context<'_, '_, 'info, 'info, StrategyOp<'info>>,
    ) -> Result<()> {
        raydium_position::close_handler(ctx)
    }

    /// Әкімші баптаулары
    pub fn update_config(
        ctx: Context<UpdateConfig>,
        deposit_cap: Option<u64>,
        paused: Option<bool>,
    ) -> Result<()> {
        update_config::handler(ctx, deposit_cap, paused)
    }
}
