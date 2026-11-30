use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::constants::*;
use crate::errors::VaultError;
use crate::events::StrategyInitialized;
use crate::raydium::{read_pool_mints, RAYDIUM_CLMM_PROGRAM_ID};
use crate::state::{Strategy, VaultConfig};

/// Vault-ты Raydium CLMM пулына байланыстыру.
#[derive(Accounts)]
pub struct InitStrategy<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,

    #[account(
        seeds = [VAULT_CONFIG_SEED, token_mint.key().as_ref()],
        bump = vault_config.bump,
        has_one = authority @ VaultError::Unauthorized,
        has_one = token_mint,
    )]
    pub vault_config: Account<'info, VaultConfig>,

    pub token_mint: Account<'info, Mint>,

    #[account(constraint = other_mint.key() != token_mint.key() @ VaultError::PoolMintMismatch)]
    pub other_mint: Account<'info, Mint>,

    /// CHECK: Raydium CLMM PoolState; иесі мен минттері handler-де тексеріледі
    #[account(owner = RAYDIUM_CLMM_PROGRAM_ID @ VaultError::InvalidRaydiumAccount)]
    pub pool_state: UncheckedAccount<'info>,

    #[account(
        init,
        payer = authority,
        space = 8 + Strategy::INIT_SPACE,
        seeds = [STRATEGY_SEED, vault_config.key().as_ref()],
        bump
    )]
    pub strategy: Account<'info, Strategy>,

    /// CHECK: деректері жоқ PDA — Raydium операцияларына қол қояды және rent төлейді
    #[account(seeds = [VAULT_AUTHORITY_SEED, vault_config.key().as_ref()], bump)]
    pub vault_authority: UncheckedAccount<'info>,

    #[account(
        init,
        payer = authority,
        seeds = [STRATEGY_TOKEN_SEED, strategy.key().as_ref(), token_mint.key().as_ref()],
        bump,
        token::mint = token_mint,
        token::authority = vault_authority,
    )]
    pub token_a: Account<'info, TokenAccount>,

    #[account(
        init,
        payer = authority,
        seeds = [STRATEGY_TOKEN_SEED, strategy.key().as_ref(), other_mint.key().as_ref()],
        bump,
        token::mint = other_mint,
        token::authority = vault_authority,
    )]
    pub token_b: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
    pub rent: Sysvar<'info, Rent>,
}

pub fn handler(ctx: Context<InitStrategy>) -> Result<()> {
    // Пул дәл осы екі токеннің пулы болуы керек
    let (m0, m1) = read_pool_mints(&ctx.accounts.pool_state.to_account_info())?;
    let a = ctx.accounts.token_mint.key();
    let b = ctx.accounts.other_mint.key();
    require!(
        (m0 == a && m1 == b) || (m0 == b && m1 == a),
        VaultError::PoolMintMismatch
    );

    let s = &mut ctx.accounts.strategy;
    s.vault = ctx.accounts.vault_config.key();
    s.pool_state = ctx.accounts.pool_state.key();
    s.mint_a = a;
    s.mint_b = b;
    s.token_a = ctx.accounts.token_a.key();
    s.token_b = ctx.accounts.token_b.key();
    s.position_nft_mint = Pubkey::default();
    s.tick_lower = 0;
    s.tick_upper = 0;
    s.allocated = 0;
    s.authority_bump = ctx.bumps.vault_authority;
    s.bump = ctx.bumps.strategy;

    emit!(StrategyInitialized {
        vault: s.vault,
        pool_state: s.pool_state,
        mint_b: b,
    });
    Ok(())
}
