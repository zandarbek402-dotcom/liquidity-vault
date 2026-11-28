//! Share-токендерді есептеу (ERC-4626 стиліндегі пропорция).
//!
//! shares = amount * total_shares / total_assets
//! assets = shares * total_assets / total_shares
//!
//! Барлық есептеулер u128-де, қалдық әрқашан vault пайдасына дөңгелектенеді (төмен қарай).

use anchor_lang::prelude::*;

use crate::errors::VaultError;

/// Депозит үшін берілетін share саны.
/// Бірінші депозит (vault бос) — 1:1.
pub fn shares_for_deposit(amount: u64, total_assets: u64, total_shares: u64) -> Result<u64> {
    if total_shares == 0 || total_assets == 0 {
        return Ok(amount);
    }
    let shares = (amount as u128)
        .checked_mul(total_shares as u128)
        .ok_or(VaultError::MathOverflow)?
        .checked_div(total_assets as u128)
        .ok_or(VaultError::MathOverflow)?;
    u64::try_from(shares).map_err(|_| error!(VaultError::MathOverflow))
}

/// Share-токендерді жаққанда қайтарылатын токен саны.
pub fn assets_for_shares(shares: u64, total_assets: u64, total_shares: u64) -> Result<u64> {
    require!(total_shares > 0, VaultError::InsufficientShares);
    let assets = (shares as u128)
        .checked_mul(total_assets as u128)
        .ok_or(VaultError::MathOverflow)?
        .checked_div(total_shares as u128)
        .ok_or(VaultError::MathOverflow)?;
    u64::try_from(assets).map_err(|_| error!(VaultError::MathOverflow))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn first_deposit_is_one_to_one() {
        assert_eq!(shares_for_deposit(1_000, 0, 0).unwrap(), 1_000);
    }

    #[test]
    fn proportional_deposit() {
        // vault: 1000 актив, 500 share → 1 share = 2 токен
        assert_eq!(shares_for_deposit(200, 1_000, 500).unwrap(), 100);
    }

    #[test]
    fn rounds_down() {
        assert_eq!(shares_for_deposit(1, 3, 1).unwrap(), 0);
    }

    #[test]
    fn withdraw_proportional() {
        // vault: 1800 актив, 1500 share → 500 share = 600 токен
        assert_eq!(assets_for_shares(500, 1_800, 1_500).unwrap(), 600);
    }

    #[test]
    fn withdraw_all_returns_everything() {
        assert_eq!(assets_for_shares(1_500, 1_800, 1_500).unwrap(), 1_800);
    }

    #[test]
    fn withdraw_from_empty_fails() {
        assert!(assets_for_shares(1, 0, 0).is_err());
    }

    #[test]
    fn roundtrip_never_profits() {
        let (assets, supply) = (1_000_003u64, 999_999u64);
        let s = shares_for_deposit(777, assets, supply).unwrap();
        let back = assets_for_shares(s, assets + 777, supply + s).unwrap();
        assert!(back <= 777);
    }

    #[test]
    fn no_overflow_on_large_values() {
        assert_eq!(shares_for_deposit(u64::MAX, u64::MAX, u64::MAX).unwrap(), u64::MAX);
    }
}
