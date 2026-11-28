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
    #[msg("Account does not match the Raydium CLMM pool / strategy")]
    InvalidRaydiumAccount,
    #[msg("Pool mints do not match the vault mints")]
    PoolMintMismatch,
    #[msg("Not enough tokens in the strategy account")]
    InsufficientStrategyBalance,
    #[msg("Minimum amount out must be set (slippage protection)")]
    SlippageNotSet,
    #[msg("Received less than the minimum amount out")]
    SlippageExceeded,
    #[msg("Strategy already has an open position")]
    PositionAlreadyOpen,
    #[msg("Strategy has no open position")]
    NoOpenPosition,
    #[msg("Invalid tick range")]
    InvalidTickRange,
}
