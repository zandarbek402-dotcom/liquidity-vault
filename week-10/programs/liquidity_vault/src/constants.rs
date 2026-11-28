//! PDA seed-тер. Барлық адрестер осы тұрақтылардан детерминирленген түрде шығады.

/// VaultConfig PDA: ["vault_config", token_mint]
pub const VAULT_CONFIG_SEED: &[u8] = b"vault_config";
/// Share-токен минті PDA: ["share_mint", vault_config]
pub const SHARE_MINT_SEED: &[u8] = b"share_mint";
/// Vault-тың токен аккаунты PDA: ["vault_token", vault_config]
pub const VAULT_TOKEN_SEED: &[u8] = b"vault_token";
/// Пайдаланушы позициясы PDA: ["user_position", vault_config, owner]
pub const USER_POSITION_SEED: &[u8] = b"user_position";
