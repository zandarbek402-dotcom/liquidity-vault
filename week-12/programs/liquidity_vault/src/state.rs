use anchor_lang::prelude::*;

/// Vault-тың баптау аккаунты (аккаунт настроек).
/// Бір underlying-токенге бір vault: seeds = ["vault_config", token_mint].
#[account]
#[derive(InitSpace)]
pub struct VaultConfig {
    /// Vault әкімшісі (pause / cap өзгерте алады)
    pub authority: Pubkey,
    /// Vault қабылдайтын негізгі токен (мысалы USDC)
    pub token_mint: Pubkey,
    /// Vault шығаратын share-токен минті (PDA, mint authority = VaultConfig)
    pub share_mint: Pubkey,
    /// Пулдағы токендер сақталатын аккаунт (PDA, owner = VaultConfig)
    pub vault_token_account: Pubkey,
    /// Vault-тағы жалпы активтер (бухгалтерлік есеп; donation-шабуылдан қорғайды)
    pub total_assets: u64,
    /// Депозит лимиті (0 = шектеусіз)
    pub deposit_cap: u64,
    /// Апаттық тоқтату (тек депозитке әсер етеді)
    pub paused: bool,
    pub bump: u8,
    pub share_mint_bump: u8,
    pub vault_token_bump: u8,
}

/// Пайдаланушының vault-тағы позициясы.
/// seeds = ["user_position", vault_config, owner]
#[account]
#[derive(InitSpace)]
pub struct UserPosition {
    pub owner: Pubkey,
    pub vault: Pubkey,
    /// Пайдаланушы барлығы салған токендер (статистика үшін)
    pub deposited: u64,
    /// Пайдаланушы алған share-токендер (статистика үшін)
    pub shares: u64,
    /// Соңғы өзгеріс уақыты (unix timestamp)
    pub last_update: i64,
    pub bump: u8,
}

/// Vault-тың Raydium CLMM стратегиясы (бір пул).
/// seeds = ["strategy", vault_config]
#[account]
#[derive(InitSpace)]
pub struct Strategy {
    pub vault: Pubkey,
    /// Raydium CLMM пулы (PoolState)
    pub pool_state: Pubkey,
    /// Vault-тың негізгі токені
    pub mint_a: Pubkey,
    /// Пулдағы екінші токен
    pub mint_b: Pubkey,
    /// vault_authority PDA-ға тиесілі токен аккаунттары
    pub token_a: Pubkey,
    pub token_b: Pubkey,
    /// Ашық позицияның NFT минті (Pubkey::default() = позиция жоқ)
    pub position_nft_mint: Pubkey,
    pub tick_lower: i32,
    pub tick_upper: i32,
    /// Vault-тан стратегияға бөлінген токендер
    pub allocated: u64,
    pub authority_bump: u8,
    pub bump: u8,
}
