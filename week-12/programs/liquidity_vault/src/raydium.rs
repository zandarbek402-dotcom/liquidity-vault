//! Raydium CLMM-ге CPI көмекшілері.
//!
//! Raydium crate-ін тәуелділікке қоспаймыз: нұсқаулықтарды өзіміз жинаймыз
//! (Anchor discriminator + Borsh аргументтер), ал аккаунттарды клиент
//! `remaining_accounts` арқылы Raydium күтетін ретпен береді. Бағдарлама
//! маңызды аккаунттарды (пул, токен аккаунттар, қол қоюшы PDA) тексереді.

use anchor_lang::prelude::*;
use anchor_lang::solana_program::{
    instruction::{AccountMeta, Instruction},
    program::invoke_signed,
};

use crate::errors::VaultError;

/// Raydium CLMM (devnet)
pub const RAYDIUM_CLMM_PROGRAM_ID: Pubkey =
    anchor_lang::solana_program::pubkey!("devi51mZmdwUJGU9hjN27vEz64Gps7uUefqxg27EAtH");

/// sha256("global:<name>")[..8]
pub const IX_SWAP_V2: [u8; 8] = [43, 4, 237, 11, 26, 201, 30, 98];
pub const IX_OPEN_POSITION_V2: [u8; 8] = [77, 184, 74, 214, 112, 86, 241, 199];
pub const IX_DECREASE_LIQUIDITY_V2: [u8; 8] = [58, 127, 188, 62, 79, 82, 196, 96];
pub const IX_CLOSE_POSITION: [u8; 8] = [123, 134, 81, 0, 49, 68, 98, 98];

/// PoolState ішіндегі token_mint_0 / token_mint_1 офсеттері
/// (8 discriminator + 1 bump + 32 amm_config + 32 owner).
const POOL_MINT_0_OFFSET: usize = 73;
const POOL_MINT_1_OFFSET: usize = 105;

/// Пулдың екі минтін оқу.
pub fn read_pool_mints(pool: &AccountInfo) -> Result<(Pubkey, Pubkey)> {
    let data = pool.try_borrow_data()?;
    require!(
        data.len() >= POOL_MINT_1_OFFSET + 32,
        VaultError::InvalidRaydiumAccount
    );
    let m0 = Pubkey::try_from(&data[POOL_MINT_0_OFFSET..POOL_MINT_0_OFFSET + 32]).unwrap();
    let m1 = Pubkey::try_from(&data[POOL_MINT_1_OFFSET..POOL_MINT_1_OFFSET + 32]).unwrap();
    Ok((m0, m1))
}

/// Raydium CLMM-ді шақыру. `pda_signer` — vault_authority: оның мета-деректері
/// is_signer = true болып белгіленеді, ал қолтаңбаны `signer_seeds` береді.
pub fn invoke_clmm<'info>(
    clmm_program: &AccountInfo<'info>,
    accounts: &[AccountInfo<'info>],
    pda_signer: &Pubkey,
    data: Vec<u8>,
    signer_seeds: &[&[&[u8]]],
) -> Result<()> {
    require_keys_eq!(
        *clmm_program.key,
        RAYDIUM_CLMM_PROGRAM_ID,
        VaultError::InvalidRaydiumAccount
    );
    let metas = accounts
        .iter()
        .map(|a| AccountMeta {
            pubkey: *a.key,
            is_signer: a.is_signer || a.key == pda_signer,
            is_writable: a.is_writable,
        })
        .collect();
    let ix = Instruction {
        program_id: RAYDIUM_CLMM_PROGRAM_ID,
        accounts: metas,
        data,
    };
    let mut infos = accounts.to_vec();
    infos.push(clmm_program.clone());
    invoke_signed(&ix, &infos, signer_seeds)?;
    Ok(())
}

/// remaining_accounts[idx] күтілген адреске тең екенін тексеру.
pub fn expect_key(accounts: &[AccountInfo], idx: usize, expected: &Pubkey) -> Result<()> {
    let acc = accounts.get(idx).ok_or(VaultError::InvalidRaydiumAccount)?;
    require_keys_eq!(*acc.key, *expected, VaultError::InvalidRaydiumAccount);
    Ok(())
}
