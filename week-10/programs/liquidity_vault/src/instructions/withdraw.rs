use anchor_lang::prelude::*;
use anchor_spl::token::{self, Burn, Mint, Token, TokenAccount, Transfer};

use crate::constants::*;
use crate::errors::VaultError;
use crate::events::WithdrawEvent;
use crate::math::assets_for_shares;
use crate::state::{UserPosition, VaultConfig};

/// Шығару: share-токендер жағылады, vault токендерді пайдаланушыға
/// Token Program-ға CPI арқылы PDA қолтаңбасымен қайтарады.
#[derive(Accounts)]
pub struct Withdraw<'info> {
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

    /// Токендер қайтарылатын аккаунт
    #[account(
        mut,
        token::mint = token_mint,
        token::authority = user,
    )]
    pub user_token_account: Account<'info, TokenAccount>,

    /// Жағылатын share-токендер осы аккаунттан алынады
    #[account(
        mut,
        token::mint = share_mint,
        token::authority = user,
    )]
    pub user_share_account: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
}

pub fn handler(ctx: Context<Withdraw>, shares: u64) -> Result<()> {
    require!(shares > 0, VaultError::ZeroAmount);
    require!(
        ctx.accounts.user_share_account.amount >= shares,
        VaultError::InsufficientShares
    );
    // Ескерту: pause тек депозитті тоқтатады — пайдаланушылар әрқашан шыға алады.

    let cfg = &ctx.accounts.vault_config;

    // 1) Қайтарылатын токен саны (share жағылғанға дейінгі күй бойынша)
    let amount = assets_for_shares(shares, cfg.total_assets, ctx.accounts.share_mint.supply)?;
    require!(amount > 0, VaultError::ZeroAmount);
    let new_total = cfg
        .total_assets
        .checked_sub(amount)
        .ok_or(VaultError::MathOverflow)?;

    // 2) CPI #1: share-токендерді жағу (қолды пайдаланушы қояды)
    token::burn(
        CpiContext::new(
            ctx.accounts.token_program.to_account_info(),
            Burn {
                mint: ctx.accounts.share_mint.to_account_info(),
                from: ctx.accounts.user_share_account.to_account_info(),
                authority: ctx.accounts.user.to_account_info(),
            },
        ),
        shares,
    )?;

    // 3) CPI #2: vault → user. Vault аккаунтының иесі — VaultConfig PDA,
    //    сондықтан бағдарлама seeds + bump арқылы «қол қояды» (invoke_signed).
    let token_mint_key = ctx.accounts.token_mint.key();
    let bump = [cfg.bump];
    let signer_seeds: &[&[&[u8]]] = &[&[VAULT_CONFIG_SEED, token_mint_key.as_ref(), &bump]];

    token::transfer(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.vault_token_account.to_account_info(),
                to: ctx.accounts.user_token_account.to_account_info(),
                authority: ctx.accounts.vault_config.to_account_info(),
            },
            signer_seeds,
        ),
        amount,
    )?;

    // 4) Күйді жаңарту
    let cfg = &mut ctx.accounts.vault_config;
    cfg.total_assets = new_total;

    let now = Clock::get()?.unix_timestamp;
    let pos = &mut ctx.accounts.user_position;
    pos.shares = pos.shares.saturating_sub(shares);
    pos.deposited = pos.deposited.saturating_sub(amount);
    pos.last_update = now;

    msg!("Burned {} shares, withdrew {} tokens", shares, amount);
    emit!(WithdrawEvent {
        vault: cfg.key(),
        user: ctx.accounts.user.key(),
        shares,
        amount,
        total_assets: cfg.total_assets,
    });
    Ok(())
}
