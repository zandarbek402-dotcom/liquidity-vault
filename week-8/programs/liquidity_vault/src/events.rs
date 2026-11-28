use anchor_lang::prelude::*;

#[event]
pub struct VaultInitialized {
    pub vault: Pubkey,
    pub authority: Pubkey,
    pub token_mint: Pubkey,
    pub share_mint: Pubkey,
    pub deposit_cap: u64,
}

#[event]
pub struct UserInitialized {
    pub vault: Pubkey,
    pub owner: Pubkey,
}

#[event]
pub struct ConfigUpdated {
    pub vault: Pubkey,
    pub deposit_cap: u64,
    pub paused: bool,
}
