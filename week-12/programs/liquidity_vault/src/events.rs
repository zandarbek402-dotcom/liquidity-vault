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

#[event]
pub struct DepositEvent {
    pub vault: Pubkey,
    pub user: Pubkey,
    pub amount: u64,
    pub shares: u64,
    pub total_assets: u64,
}

#[event]
pub struct WithdrawEvent {
    pub vault: Pubkey,
    pub user: Pubkey,
    pub shares: u64,
    pub amount: u64,
    pub total_assets: u64,
}

#[event]
pub struct StrategyInitialized {
    pub vault: Pubkey,
    pub pool_state: Pubkey,
    pub mint_b: Pubkey,
}

#[event]
pub struct StrategyFundsMoved {
    pub vault: Pubkey,
    /// true = vault → стратегия, false = стратегия → vault
    pub to_strategy: bool,
    pub amount: u64,
    pub allocated: u64,
}

#[event]
pub struct StrategySwap {
    pub vault: Pubkey,
    pub a_to_b: bool,
    pub amount_in: u64,
    pub amount_out: u64,
    pub minimum_amount_out: u64,
}
