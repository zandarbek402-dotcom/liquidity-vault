use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::VaultError;
use crate::events::StrategySwap;
use crate::instructions::strategy_op::StrategyOp;
use crate::raydium::{expect_key, invoke_clmm, IX_SWAP_V2};

/// Raydium `swap_v2` аккаунттарының саны (bitmap extension + tick arrays-сыз)
const SWAP_ACCOUNTS: usize = 13;

/// Vault стратегиясындағы токендерді Raydium CLMM пулы арқылы айырбастау.
///
/// remaining_accounts (Raydium ретімен):
///  0 payer (= vault_authority)   1 amm_config        2 pool_state
///  3 input_token_account         4 output_token_account
///  5 input_vault                 6 output_vault      7 observation_state
///  8 token_program               9 token_program_2022 10 memo_program
/// 11 input_vault_mint           12 output_vault_mint
/// 13.. tick_array_bitmap_extension, tick arrays
pub fn handler<'info>(
    ctx: Context<'_, '_, 'info, 'info, StrategyOp<'info>>,
    amount_in: u64,
    minimum_amount_out: u64,
    a_to_b: bool,
) -> Result<()> {
    require!(amount_in > 0, VaultError::ZeroAmount);
    // Тапсырма талабы: алынатын ең аз сома міндетті түрде көрсетілуі керек
    require!(minimum_amount_out > 0, VaultError::SlippageNotSet);

    let (input_key, input_amount, output_key, output_before) = if a_to_b {
        (
            ctx.accounts.token_a.key(),
            ctx.accounts.token_a.amount,
            ctx.accounts.token_b.key(),
            ctx.accounts.token_b.amount,
        )
    } else {
        (
            ctx.accounts.token_b.key(),
            ctx.accounts.token_b.amount,
            ctx.accounts.token_a.key(),
            ctx.accounts.token_a.amount,
        )
    };
    require!(
        input_amount >= amount_in,
        VaultError::InsufficientStrategyBalance
    );

    let rem = ctx.remaining_accounts;
    require!(rem.len() > SWAP_ACCOUNTS, VaultError::InvalidRaydiumAccount);
    let authority_key = ctx.accounts.vault_authority.key();
    expect_key(rem, 0, &authority_key)?;
    expect_key(rem, 2, &ctx.accounts.strategy.pool_state)?;
    expect_key(rem, 3, &input_key)?;
    expect_key(rem, 4, &output_key)?;

    // swap_v2(amount, other_amount_threshold, sqrt_price_limit_x64, is_base_input)
    let mut data = IX_SWAP_V2.to_vec();
    data.extend_from_slice(&amount_in.to_le_bytes());
    data.extend_from_slice(&minimum_amount_out.to_le_bytes());
    data.extend_from_slice(&0u128.to_le_bytes()); // 0 = баға шегі жоқ
    data.push(1); // is_base_input = true

    let cfg_key = ctx.accounts.vault_config.key();
    let bump = [ctx.accounts.strategy.authority_bump];
    let seeds: &[&[&[u8]]] = &[&[VAULT_AUTHORITY_SEED, cfg_key.as_ref(), &bump]];
    invoke_clmm(
        &ctx.accounts.clmm_program.to_account_info(),
        rem,
        &authority_key,
        data,
        seeds,
    )?;

    // Екінші қорғаныс деңгейі: нақты алынған соманы өзіміз тексереміз
    let output_after = if a_to_b {
        ctx.accounts.token_b.reload()?;
        ctx.accounts.token_b.amount
    } else {
        ctx.accounts.token_a.reload()?;
        ctx.accounts.token_a.amount
    };
    let amount_out = output_after
        .checked_sub(output_before)
        .ok_or(VaultError::MathOverflow)?;
    require!(
        amount_out >= minimum_amount_out,
        VaultError::SlippageExceeded
    );

    msg!("Swapped {} -> {} (min {})", amount_in, amount_out, minimum_amount_out);
    emit!(StrategySwap {
        vault: cfg_key,
        a_to_b,
        amount_in,
        amount_out,
        minimum_amount_out,
    });
    Ok(())
}
