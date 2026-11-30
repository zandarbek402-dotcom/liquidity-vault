use anchor_lang::prelude::*;
use anchor_spl::token::TokenAccount;

use crate::constants::*;
use crate::errors::VaultError;
use crate::raydium::RAYDIUM_CLMM_PROGRAM_ID;
use crate::state::{Strategy, VaultConfig};

/// Raydium CLMM-мен жұмыс істейтін барлық стратегия операцияларына ортақ аккаунттар.
/// Raydium-ның өз аккаунттары `remaining_accounts` арқылы беріледі.
#[derive(Accounts)]
pub struct StrategyOp<'info> {
    pub authority: Signer<'info>,

    #[account(
        seeds = [VAULT_CONFIG_SEED, vault_config.token_mint.as_ref()],
        bump = vault_config.bump,
        has_one = authority @ VaultError::Unauthorized,
    )]
    pub vault_config: Account<'info, VaultConfig>,

    #[account(
        mut,
        seeds = [STRATEGY_SEED, vault_config.key().as_ref()],
        bump = strategy.bump,
        has_one = token_a,
        has_one = token_b,
    )]
    pub strategy: Account<'info, Strategy>,

    /// CHECK: seeds арқылы тексерілетін PDA; Raydium-ға invoke_signed арқылы қол қояды
    #[account(
        mut,
        seeds = [VAULT_AUTHORITY_SEED, vault_config.key().as_ref()],
        bump = strategy.authority_bump
    )]
    pub vault_authority: UncheckedAccount<'info>,

    pub token_a: Account<'info, TokenAccount>,
    pub token_b: Account<'info, TokenAccount>,

    /// CHECK: адресі тексеріледі
    #[account(address = RAYDIUM_CLMM_PROGRAM_ID @ VaultError::InvalidRaydiumAccount)]
    pub clmm_program: UncheckedAccount<'info>,
}
