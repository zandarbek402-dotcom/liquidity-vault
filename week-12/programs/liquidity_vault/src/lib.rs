//! # Liquidity Vault
//!
//! Пайдаланушы токендерін қабылдап, оларды Raydium CLMM ликвидтілік
//! пулына орналастыратын DeFi-vault.
//!
//! - 8–10 апта: vault, депозит, шығару (PDA + CPI)
//! - 11 апта: Raydium CLMM пулы және vault стратегиясы
//! - 12 апта: vault-тан Raydium арқылы swap (slippage шектеуімен)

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

    /// Әкімші баптаулары
    pub fn update_config(
        ctx: Context<UpdateConfig>,
        deposit_cap: Option<u64>,
        paused: Option<bool>,
    ) -> Result<()> {
        update_config::handler(ctx, deposit_cap, paused)
    }
}
