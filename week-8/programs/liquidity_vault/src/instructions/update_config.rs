use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::VaultError;
use crate::events::ConfigUpdated;
use crate::state::VaultConfig;

/// Әкімші: депозит лимитін және pause күйін өзгерту.
#[derive(Accounts)]
pub struct UpdateConfig<'info> {
    pub authority: Signer<'info>,

    #[account(
        mut,
        seeds = [VAULT_CONFIG_SEED, vault_config.token_mint.as_ref()],
        bump = vault_config.bump,
        has_one = authority @ VaultError::Unauthorized
    )]
    pub vault_config: Account<'info, VaultConfig>,
}

pub fn handler(
    ctx: Context<UpdateConfig>,
    deposit_cap: Option<u64>,
    paused: Option<bool>,
) -> Result<()> {
    let cfg = &mut ctx.accounts.vault_config;
    if let Some(cap) = deposit_cap {
        cfg.deposit_cap = cap;
    }
    if let Some(p) = paused {
        cfg.paused = p;
    }
    emit!(ConfigUpdated {
        vault: cfg.key(),
        deposit_cap: cfg.deposit_cap,
        paused: cfg.paused,
    });
    Ok(())
}
