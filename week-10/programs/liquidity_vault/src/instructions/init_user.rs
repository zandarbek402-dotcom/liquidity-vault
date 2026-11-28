use anchor_lang::prelude::*;

use crate::constants::*;
use crate::events::UserInitialized;
use crate::state::{UserPosition, VaultConfig};

/// Пайдаланушы позициясын (PDA) ашу.
#[derive(Accounts)]
pub struct InitUser<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,

    #[account(
        seeds = [VAULT_CONFIG_SEED, vault_config.token_mint.as_ref()],
        bump = vault_config.bump
    )]
    pub vault_config: Account<'info, VaultConfig>,

    #[account(
        init,
        payer = owner,
        space = 8 + UserPosition::INIT_SPACE,
        seeds = [USER_POSITION_SEED, vault_config.key().as_ref(), owner.key().as_ref()],
        bump
    )]
    pub user_position: Account<'info, UserPosition>,

    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<InitUser>) -> Result<()> {
    let pos = &mut ctx.accounts.user_position;
    pos.owner = ctx.accounts.owner.key();
    pos.vault = ctx.accounts.vault_config.key();
    pos.deposited = 0;
    pos.shares = 0;
    pos.last_update = Clock::get()?.unix_timestamp;
    pos.bump = ctx.bumps.user_position;

    emit!(UserInitialized {
        vault: pos.vault,
        owner: pos.owner,
    });
    Ok(())
}
