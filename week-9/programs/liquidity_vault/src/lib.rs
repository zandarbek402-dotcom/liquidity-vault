//! # Liquidity Vault — Week 9: депозит және share-токендер
//!
//! Пайдаланушы токендерін vault-қа салады және өз үлесін білдіретін
//! share-токендер алады.

use anchor_lang::prelude::*;

pub mod constants;
pub mod errors;
pub mod events;
pub mod instructions;
pub mod math;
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

    /// Әкімші баптаулары
    pub fn update_config(
        ctx: Context<UpdateConfig>,
        deposit_cap: Option<u64>,
        paused: Option<bool>,
    ) -> Result<()> {
        update_config::handler(ctx, deposit_cap, paused)
    }
}
