use anchor_lang::prelude::*;

#[error_code]
pub enum VaultError {
    #[msg("Amount must be greater than zero")]
    ZeroAmount,
    #[msg("Vault is paused")]
    VaultPaused,
    #[msg("Deposit cap exceeded")]
    DepositCapExceeded,
    #[msg("Math overflow")]
    MathOverflow,
    #[msg("Calculated share amount is zero")]
    ZeroShares,
    #[msg("Insufficient share balance")]
    InsufficientShares,
    #[msg("Signer is not the vault authority")]
    Unauthorized,
}
