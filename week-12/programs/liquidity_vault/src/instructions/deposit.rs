use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token::{self, Mint, MintTo, Token, TokenAccount, Transfer};

use crate::constants::*;
use crate::errors::VaultError;
use crate::events::DepositEvent;
use crate::math::shares_for_deposit;
use crate::state::{UserPosition, VaultConfig};

/// Депозит: пайдаланушы токендерді vault-қа салып, share-токен (өз үлесін) алады.
#[derive(Accounts)]
pub struct Deposit<'info> {
    #[account(mut)]
    pub user: Signer<'info>,

    #[account(
        mut,
        seeds = [VAULT_CONFIG_SEED, token_mint.key().as_ref()],
        bump = vault_config.bump,
        has_one = token_mint,
        has_one = share_mint,
        has_one = vault_token_account,
    )]
    pub vault_config: Account<'info, VaultConfig>,

    pub token_mint: Account<'info, Mint>,

    #[account(mut)]
    pub share_mint: Account<'info, Mint>,

    #[account(mut)]
    pub vault_token_account: Account<'info, TokenAccount>,

    #[account(
        mut,
        seeds = [USER_POSITION_SEED, vault_config.key().as_ref(), user.key().as_ref()],
        bump = user_position.bump,
    )]
    pub user_position: Account<'info, UserPosition>,

    /// Пайдаланушының негізгі токен аккаунты (одан алынады)
    #[account(
        mut,
        token::mint = token_mint,
        token::authority = user,
    )]
    pub user_token_account: Account<'info, TokenAccount>,

    /// Пайдаланушының share ATA-сы (жоқ болса автоматты құрылады)
    #[account(
        init_if_needed,
        payer = user,
        associated_token::mint = share_mint,
        associated_token::authority = user,
    )]
    pub user_share_account: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<Deposit>, amount: u64) -> Result<()> {
    require!(amount > 0, VaultError::ZeroAmount);

    let cfg = &ctx.accounts.vault_config;
    require!(!cfg.paused, VaultError::VaultPaused);

    let new_total = cfg
        .total_assets
        .checked_add(amount)
        .ok_or(VaultError::MathOverflow)?;
    if cfg.deposit_cap > 0 {
        require!(new_total <= cfg.deposit_cap, VaultError::DepositCapExceeded);
    }

    // 1) Қанша share берілетінін есептеу (транзакцияға дейінгі күй бойынша)
    let shares = shares_for_deposit(amount, cfg.total_assets, ctx.accounts.share_mint.supply)?;
    require!(shares > 0, VaultError::ZeroShares);

    // 2) user -> vault: токендерді аудару (қолды пайдаланушы қояды)
    token::transfer(
        CpiContext::new(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.user_token_account.to_account_info(),
                to: ctx.accounts.vault_token_account.to_account_info(),
                authority: ctx.accounts.user.to_account_info(),
            },
        ),
        amount,
    )?;

    // 3) share-токен шығару: mint authority — VaultConfig PDA, сондықтан seeds арқылы қол қоямыз
    let token_mint_key = ctx.accounts.token_mint.key();
    let bump = [cfg.bump];
    let signer_seeds: &[&[&[u8]]] = &[&[VAULT_CONFIG_SEED, token_mint_key.as_ref(), &bump]];

    token::mint_to(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            MintTo {
                mint: ctx.accounts.share_mint.to_account_info(),
                to: ctx.accounts.user_share_account.to_account_info(),
                authority: ctx.accounts.vault_config.to_account_info(),
            },
            signer_seeds,
        ),
        shares,
    )?;

    // 4) Күйді жаңарту
    let cfg = &mut ctx.accounts.vault_config;
    cfg.total_assets = new_total;

    let now = Clock::get()?.unix_timestamp;
    let pos = &mut ctx.accounts.user_position;
    pos.deposited = pos
        .deposited
        .checked_add(amount)
        .ok_or(VaultError::MathOverflow)?;
    pos.shares = pos.shares.checked_add(shares).ok_or(VaultError::MathOverflow)?;
    pos.last_update = now;

    msg!("Deposited {} tokens, minted {} shares", amount, shares);
    emit!(DepositEvent {
        vault: cfg.key(),
        user: ctx.accounts.user.key(),
        amount,
        shares,
        total_assets: cfg.total_assets,
    });
    Ok(())
}
