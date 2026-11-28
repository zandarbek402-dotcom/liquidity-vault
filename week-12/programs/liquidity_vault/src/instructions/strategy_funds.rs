use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

use crate::constants::*;
use crate::errors::VaultError;
use crate::events::StrategyFundsMoved;
use crate::state::{Strategy, VaultConfig};

/// Vault пулы ↔ стратегия аккаунты арасында токен жылжыту (тек әкімші).
#[derive(Accounts)]
pub struct StrategyFunds<'info> {
    pub authority: Signer<'info>,

    #[account(
        seeds = [VAULT_CONFIG_SEED, vault_config.token_mint.as_ref()],
        bump = vault_config.bump,
        has_one = authority @ VaultError::Unauthorized,
        has_one = vault_token_account,
    )]
    pub vault_config: Account<'info, VaultConfig>,

    #[account(mut)]
    pub vault_token_account: Account<'info, TokenAccount>,

    #[account(
        mut,
        seeds = [STRATEGY_SEED, vault_config.key().as_ref()],
        bump = strategy.bump,
        has_one = token_a,
    )]
    pub strategy: Account<'info, Strategy>,

    /// CHECK: seeds арқылы тексерілетін PDA
    #[account(
        seeds = [VAULT_AUTHORITY_SEED, vault_config.key().as_ref()],
        bump = strategy.authority_bump
    )]
    pub vault_authority: UncheckedAccount<'info>,

    #[account(mut)]
    pub token_a: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
}

/// vault_token_account → strategy.token_a (қол: VaultConfig PDA)
pub fn allocate_handler(ctx: Context<StrategyFunds>, amount: u64) -> Result<()> {
    require!(amount > 0, VaultError::ZeroAmount);
    let cfg = &ctx.accounts.vault_config;
    let bump = [cfg.bump];
    let seeds: &[&[&[u8]]] = &[&[VAULT_CONFIG_SEED, cfg.token_mint.as_ref(), &bump]];

    token::transfer(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.vault_token_account.to_account_info(),
                to: ctx.accounts.token_a.to_account_info(),
                authority: ctx.accounts.vault_config.to_account_info(),
            },
            seeds,
        ),
        amount,
    )?;

    let s = &mut ctx.accounts.strategy;
    s.allocated = s.allocated.checked_add(amount).ok_or(VaultError::MathOverflow)?;
    emit!(StrategyFundsMoved {
        vault: s.vault,
        to_strategy: true,
        amount,
        allocated: s.allocated,
    });
    Ok(())
}

/// strategy.token_a → vault_token_account (қол: vault_authority PDA)
pub fn deallocate_handler(ctx: Context<StrategyFunds>, amount: u64) -> Result<()> {
    require!(amount > 0, VaultError::ZeroAmount);
    require!(
        ctx.accounts.token_a.amount >= amount,
        VaultError::InsufficientStrategyBalance
    );
    let cfg_key = ctx.accounts.vault_config.key();
    let bump = [ctx.accounts.strategy.authority_bump];
    let seeds: &[&[&[u8]]] = &[&[VAULT_AUTHORITY_SEED, cfg_key.as_ref(), &bump]];

    token::transfer(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.token_a.to_account_info(),
                to: ctx.accounts.vault_token_account.to_account_info(),
                authority: ctx.accounts.vault_authority.to_account_info(),
            },
            seeds,
        ),
        amount,
    )?;

    let s = &mut ctx.accounts.strategy;
    s.allocated = s.allocated.saturating_sub(amount);
    emit!(StrategyFundsMoved {
        vault: s.vault,
        to_strategy: false,
        amount,
        allocated: s.allocated,
    });
    Ok(())
}
