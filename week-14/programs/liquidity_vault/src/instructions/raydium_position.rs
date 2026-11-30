//! Vault атынан Raydium CLMM позициясын басқару (13-апта).
//!
//! Позиция NFT-сінің иесі — `vault_authority` PDA. Сондықтан позицияны
//! тек біздің бағдарлама (әкімшінің бұйрығымен) басқара алады.

use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::VaultError;
use crate::events::{LiquidityDecreased, PositionClosed, PositionOpened};
use crate::instructions::strategy_op::StrategyOp;
use crate::raydium::{
    expect_key, invoke_clmm, IX_CLOSE_POSITION, IX_DECREASE_LIQUIDITY_V2, IX_OPEN_POSITION_V2,
};

/// open_position_v2: 22 аккаунт + bitmap extension
const OPEN_ACCOUNTS: usize = 22;
/// decrease_liquidity_v2: 16 аккаунт + bitmap extension
const DECREASE_ACCOUNTS: usize = 16;
/// close_position: 6 аккаунт
const CLOSE_ACCOUNTS: usize = 6;

/// Стратегияның екі токен аккаунтының бірі ме?
fn is_strategy_token(ctx: &StrategyOp, key: &Pubkey) -> bool {
    *key == ctx.token_a.key() || *key == ctx.token_b.key()
}

fn signer_seeds_parts(ctx: &StrategyOp) -> (Pubkey, [u8; 1]) {
    (ctx.vault_config.key(), [ctx.strategy.authority_bump])
}

/// Таңдалған баға диапазонында позиция ашу.
///
/// remaining_accounts (Raydium `open_position_v2` ретімен):
///  0 payer (= vault_authority)        1 position_nft_owner (= vault_authority)
///  2 position_nft_mint (жаңа keypair, signer)
///  3 position_nft_account             4 metadata_account     5 pool_state
///  6 protocol_position                7 tick_array_lower     8 tick_array_upper
///  9 personal_position               10 token_account_0     11 token_account_1
/// 12 token_vault_0                   13 token_vault_1       14 rent
/// 15 system_program                  16 token_program       17 associated_token_program
/// 18 metadata_program                19 token_program_2022  20 vault_0_mint
/// 21 vault_1_mint                    22 tick_array_bitmap_extension
#[allow(clippy::too_many_arguments)]
pub fn open_handler<'info>(
    ctx: Context<'_, '_, 'info, 'info, StrategyOp<'info>>,
    tick_lower: i32,
    tick_upper: i32,
    tick_array_lower_start: i32,
    tick_array_upper_start: i32,
    liquidity: u128,
    amount_0_max: u64,
    amount_1_max: u64,
) -> Result<()> {
    require!(
        ctx.accounts.strategy.position_nft_mint == Pubkey::default(),
        VaultError::PositionAlreadyOpen
    );
    require!(tick_lower < tick_upper, VaultError::InvalidTickRange);
    require!(liquidity > 0, VaultError::ZeroAmount);

    let rem = ctx.remaining_accounts;
    require!(rem.len() > OPEN_ACCOUNTS, VaultError::InvalidRaydiumAccount);
    let authority_key = ctx.accounts.vault_authority.key();
    expect_key(rem, 0, &authority_key)?;
    expect_key(rem, 1, &authority_key)?;
    expect_key(rem, 5, &ctx.accounts.strategy.pool_state)?;
    require!(
        is_strategy_token(&ctx.accounts, rem[10].key)
            && is_strategy_token(&ctx.accounts, rem[11].key)
            && rem[10].key != rem[11].key,
        VaultError::InvalidRaydiumAccount
    );
    let nft_mint = *rem[2].key;

    let mut data = IX_OPEN_POSITION_V2.to_vec();
    data.extend_from_slice(&tick_lower.to_le_bytes());
    data.extend_from_slice(&tick_upper.to_le_bytes());
    data.extend_from_slice(&tick_array_lower_start.to_le_bytes());
    data.extend_from_slice(&tick_array_upper_start.to_le_bytes());
    data.extend_from_slice(&liquidity.to_le_bytes());
    data.extend_from_slice(&amount_0_max.to_le_bytes());
    data.extend_from_slice(&amount_1_max.to_le_bytes());
    data.push(0); // with_metadata = false
    data.push(0); // base_flag = None (liquidity бойынша)

    let (cfg_key, bump) = signer_seeds_parts(&ctx.accounts);
    let seeds: &[&[&[u8]]] = &[&[VAULT_AUTHORITY_SEED, cfg_key.as_ref(), &bump]];
    invoke_clmm(
        &ctx.accounts.clmm_program.to_account_info(),
        rem,
        &authority_key,
        data,
        seeds,
    )?;

    let s = &mut ctx.accounts.strategy;
    s.position_nft_mint = nft_mint;
    s.tick_lower = tick_lower;
    s.tick_upper = tick_upper;

    emit!(PositionOpened {
        vault: cfg_key,
        nft_mint,
        tick_lower,
        tick_upper,
        liquidity,
    });
    Ok(())
}

/// Ликвидтілікті азайту. `liquidity = 0` — тек жиналған комиссияларды алу.
///
/// remaining_accounts (Raydium `decrease_liquidity_v2` ретімен):
///  0 nft_owner (= vault_authority)   1 nft_account          2 personal_position
///  3 pool_state                      4 protocol_position    5 token_vault_0
///  6 token_vault_1                   7 tick_array_lower     8 tick_array_upper
///  9 recipient_token_account_0      10 recipient_token_account_1
/// 11 token_program                  12 token_program_2022  13 memo_program
/// 14 vault_0_mint                   15 vault_1_mint        16 tick_array_bitmap_extension
pub fn decrease_handler<'info>(
    ctx: Context<'_, '_, 'info, 'info, StrategyOp<'info>>,
    liquidity: u128,
    amount_0_min: u64,
    amount_1_min: u64,
) -> Result<()> {
    let nft_mint = ctx.accounts.strategy.position_nft_mint;
    require!(nft_mint != Pubkey::default(), VaultError::NoOpenPosition);

    let rem = ctx.remaining_accounts;
    require!(rem.len() > DECREASE_ACCOUNTS, VaultError::InvalidRaydiumAccount);
    let authority_key = ctx.accounts.vault_authority.key();
    expect_key(rem, 0, &authority_key)?;
    expect_key(rem, 3, &ctx.accounts.strategy.pool_state)?;
    require!(
        is_strategy_token(&ctx.accounts, rem[9].key)
            && is_strategy_token(&ctx.accounts, rem[10].key)
            && rem[9].key != rem[10].key,
        VaultError::InvalidRaydiumAccount
    );

    let (before_a, before_b) = (ctx.accounts.token_a.amount, ctx.accounts.token_b.amount);

    let mut data = IX_DECREASE_LIQUIDITY_V2.to_vec();
    data.extend_from_slice(&liquidity.to_le_bytes());
    data.extend_from_slice(&amount_0_min.to_le_bytes());
    data.extend_from_slice(&amount_1_min.to_le_bytes());

    let (cfg_key, bump) = signer_seeds_parts(&ctx.accounts);
    let seeds: &[&[&[u8]]] = &[&[VAULT_AUTHORITY_SEED, cfg_key.as_ref(), &bump]];
    invoke_clmm(
        &ctx.accounts.clmm_program.to_account_info(),
        rem,
        &authority_key,
        data,
        seeds,
    )?;

    ctx.accounts.token_a.reload()?;
    ctx.accounts.token_b.reload()?;
    let received_a = ctx.accounts.token_a.amount.saturating_sub(before_a);
    let received_b = ctx.accounts.token_b.amount.saturating_sub(before_b);

    msg!(
        "Decreased liquidity {}: received {} A, {} B",
        liquidity,
        received_a,
        received_b
    );
    emit!(LiquidityDecreased {
        vault: cfg_key,
        nft_mint,
        liquidity,
        received_a,
        received_b,
    });
    Ok(())
}

/// Бос позицияны жабу (NFT жағылады, rent vault_authority-ға қайтады).
/// Алдымен `decrease_liquidity` арқылы барлық ликвидтілікті алу керек.
///
/// remaining_accounts (Raydium `close_position` ретімен):
///  0 nft_owner (= vault_authority)  1 position_nft_mint  2 position_nft_account
///  3 personal_position              4 system_program     5 token_program
pub fn close_handler<'info>(ctx: Context<'_, '_, 'info, 'info, StrategyOp<'info>>) -> Result<()> {
    let nft_mint = ctx.accounts.strategy.position_nft_mint;
    require!(nft_mint != Pubkey::default(), VaultError::NoOpenPosition);

    let rem = ctx.remaining_accounts;
    require!(rem.len() >= CLOSE_ACCOUNTS, VaultError::InvalidRaydiumAccount);
    let authority_key = ctx.accounts.vault_authority.key();
    expect_key(rem, 0, &authority_key)?;
    expect_key(rem, 1, &nft_mint)?;

    let (cfg_key, bump) = signer_seeds_parts(&ctx.accounts);
    let seeds: &[&[&[u8]]] = &[&[VAULT_AUTHORITY_SEED, cfg_key.as_ref(), &bump]];
    invoke_clmm(
        &ctx.accounts.clmm_program.to_account_info(),
        &rem[..CLOSE_ACCOUNTS],
        &authority_key,
        IX_CLOSE_POSITION.to_vec(),
        seeds,
    )?;

    let s = &mut ctx.accounts.strategy;
    s.position_nft_mint = Pubkey::default();
    s.tick_lower = 0;
    s.tick_upper = 0;

    emit!(PositionClosed {
        vault: cfg_key,
        nft_mint,
    });
    Ok(())
}
