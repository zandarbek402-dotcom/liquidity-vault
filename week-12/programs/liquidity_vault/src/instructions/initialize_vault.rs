use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::constants::*;
use crate::events::VaultInitialized;
use crate::state::VaultConfig;

/// Жаңа vault құру: config + share mint + vault token account (үшеуі де PDA).
#[derive(Accounts)]
pub struct InitializeVault<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,

    /// Vault қабылдайтын негізгі токен
    pub token_mint: Account<'info, Mint>,

    #[account(
        init,
        payer = authority,
        space = 8 + VaultConfig::INIT_SPACE,
        seeds = [VAULT_CONFIG_SEED, token_mint.key().as_ref()],
        bump
    )]
    pub vault_config: Account<'info, VaultConfig>,

    /// Share-токен: decimals негізгі токенмен бірдей, mint authority = vault_config PDA
    #[account(
        init,
        payer = authority,
        seeds = [SHARE_MINT_SEED, vault_config.key().as_ref()],
        bump,
        mint::decimals = token_mint.decimals,
        mint::authority = vault_config,
    )]
    pub share_mint: Account<'info, Mint>,

    /// Пул: токендер осында сақталады, иесі = vault_config PDA
    #[account(
        init,
        payer = authority,
        seeds = [VAULT_TOKEN_SEED, vault_config.key().as_ref()],
        bump,
        token::mint = token_mint,
        token::authority = vault_config,
    )]
    pub vault_token_account: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
    pub rent: Sysvar<'info, Rent>,
}

pub fn handler(ctx: Context<InitializeVault>, deposit_cap: u64) -> Result<()> {
    let cfg = &mut ctx.accounts.vault_config;
    cfg.authority = ctx.accounts.authority.key();
    cfg.token_mint = ctx.accounts.token_mint.key();
    cfg.share_mint = ctx.accounts.share_mint.key();
    cfg.vault_token_account = ctx.accounts.vault_token_account.key();
    cfg.total_assets = 0;
    cfg.deposit_cap = deposit_cap;
    cfg.paused = false;
    cfg.bump = ctx.bumps.vault_config;
    cfg.share_mint_bump = ctx.bumps.share_mint;
    cfg.vault_token_bump = ctx.bumps.vault_token_account;

    msg!("Vault initialized for mint {}", cfg.token_mint);
    emit!(VaultInitialized {
        vault: cfg.key(),
        authority: cfg.authority,
        token_mint: cfg.token_mint,
        share_mint: cfg.share_mint,
        deposit_cap,
    });
    Ok(())
}
