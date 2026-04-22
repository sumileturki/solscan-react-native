use anchor_lang::prelude::*;
use anchor_lang::system_program::{transfer, Transfer};

declare_id!("5ZMDhXcxiBHFKMh1n7CGU7eZ74VJwiLBqjCy7Fpw25bq");

#[program]
pub mod anchor_p2p {
    use super::*;

    pub fn initialize_order(
        ctx: Context<InitializeOrder>,
        order_id: u64,
        sol_amount: u64,
        price_per_sol: u64,
        maker_upi: String,
    ) -> Result<()> {
        let order = &mut ctx.accounts.order_account;
        order.maker = ctx.accounts.maker.key();
        order.order_id = order_id;
        order.sol_amount = sol_amount;
        order.price_per_sol = price_per_sol;
        order.maker_upi = maker_upi;
        order.status = OrderStatus::Open;
        order.buyer = None;
        order.buyer_utr = None;

        // Transfer SOL from Maker to Escrow Vault PDA
        let cpi_context = CpiContext::new(
            ctx.accounts.system_program.to_account_info(),
            Transfer {
                from: ctx.accounts.maker.to_account_info(),
                to: ctx.accounts.escrow_vault.to_account_info(),
            },
        );
        transfer(cpi_context, sol_amount)?;

        Ok(())
    }

    pub fn lock_order(ctx: Context<LockOrder>) -> Result<()> {
        let order = &mut ctx.accounts.order_account;
        require!(order.status == OrderStatus::Open, ErrorCode::OrderNotOpen);
        
        order.status = OrderStatus::Locked;
        order.buyer = Some(ctx.accounts.buyer.key());

        Ok(())
    }

    pub fn mark_paid(ctx: Context<MarkPaid>, utr: String) -> Result<()> {
        let order = &mut ctx.accounts.order_account;
        require!(order.status == OrderStatus::Locked, ErrorCode::OrderNotLocked);
        require!(order.buyer == Some(ctx.accounts.buyer.key()), ErrorCode::UnauthorizedBuyer);

        order.status = OrderStatus::Paid;
        order.buyer_utr = Some(utr);

        Ok(())
    }

    pub fn release_funds(ctx: Context<ReleaseFunds>) -> Result<()> {
        let order = &mut ctx.accounts.order_account;
        require!(order.status == OrderStatus::Paid || order.status == OrderStatus::Locked, ErrorCode::CannotRelease);
        require!(order.maker == ctx.accounts.maker.key(), ErrorCode::UnauthorizedMaker);
        require!(order.buyer.is_some(), ErrorCode::NoBuyer);

        order.status = OrderStatus::Completed;

        // Transfer SOL from Vault PDA to Buyer
        let maker_key = order.maker;
        let order_id_bytes = order.order_id.to_le_bytes();
        let bump = ctx.bumps.escrow_vault; // Use the bump calculated by anchor
        let seeds = &[
            b"vault",
            maker_key.as_ref(),
            order_id_bytes.as_ref(),
            &[bump],
        ];
        let signer = &[&seeds[..]];

        let cpi_context = CpiContext::new_with_signer(
            ctx.accounts.system_program.to_account_info(),
            Transfer {
                from: ctx.accounts.escrow_vault.to_account_info(),
                to: ctx.accounts.buyer.to_account_info(),
            },
            signer,
        );
        transfer(cpi_context, order.sol_amount)?;

        Ok(())
    }

    pub fn cancel_order(ctx: Context<CancelOrder>) -> Result<()> {
        let order = &mut ctx.accounts.order_account;
        require!(order.maker == ctx.accounts.maker.key(), ErrorCode::UnauthorizedMaker);
        require!(
            order.status == OrderStatus::Open || order.status == OrderStatus::Locked || order.status == OrderStatus::Paid, 
            ErrorCode::CannotCancel
        );

        order.status = OrderStatus::Cancelled;

        // Refund SOL from Vault PDA to Maker
        let maker_key = order.maker;
        let order_id_bytes = order.order_id.to_le_bytes();
        let bump = ctx.bumps.escrow_vault;
        let seeds = &[
            b"vault",
            maker_key.as_ref(),
            order_id_bytes.as_ref(),
            &[bump],
        ];
        let signer = &[&seeds[..]];

        let cpi_context = CpiContext::new_with_signer(
            ctx.accounts.system_program.to_account_info(),
            Transfer {
                from: ctx.accounts.escrow_vault.to_account_info(),
                to: ctx.accounts.maker.to_account_info(),
            },
            signer,
        );
        transfer(cpi_context, order.sol_amount)?;

        Ok(())
    }
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, PartialEq, Eq)]
pub enum OrderStatus {
    Open,
    Locked,
    Paid,
    Completed,
    Cancelled,
}

#[account]
pub struct P2POrder {
    pub maker: Pubkey,         // 32
    pub order_id: u64,         // 8
    pub sol_amount: u64,       // 8
    pub price_per_sol: u64,    // 8
    pub maker_upi: String,     // 4 + 50
    pub status: OrderStatus,   // 1
    pub buyer: Option<Pubkey>, // 1 + 32
    pub buyer_utr: Option<String>, // 1 + 4 + 50
}
// Total size = 8 (disc) + 32 + 8 + 8 + 8 + 54 + 1 + 33 + 55 = 207 bytes
// Let's allocate 250 bytes to be safe

#[derive(Accounts)]
#[instruction(order_id: u64)]
pub struct InitializeOrder<'info> {
    #[account(mut)]
    pub maker: Signer<'info>,

    #[account(
        init,
        payer = maker,
        space = 250,
        seeds = [b"order", maker.key().as_ref(), order_id.to_le_bytes().as_ref()],
        bump
    )]
    pub order_account: Account<'info, P2POrder>,

    /// CHECK: This is just a PDA vault holding SOL, no data
    #[account(
        mut,
        seeds = [b"vault", maker.key().as_ref(), order_id.to_le_bytes().as_ref()],
        bump
    )]
    pub escrow_vault: SystemAccount<'info>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct LockOrder<'info> {
    #[account(mut)]
    pub buyer: Signer<'info>,

    #[account(mut)]
    pub order_account: Account<'info, P2POrder>,
}

#[derive(Accounts)]
pub struct MarkPaid<'info> {
    #[account(mut)]
    pub buyer: Signer<'info>,

    #[account(mut)]
    pub order_account: Account<'info, P2POrder>,
}

#[derive(Accounts)]
pub struct ReleaseFunds<'info> {
    #[account(mut)]
    pub maker: Signer<'info>,

    #[account(mut, has_one = maker)]
    pub order_account: Account<'info, P2POrder>,

    /// CHECK: Must match the buyer in the order account
    #[account(mut, address = order_account.buyer.unwrap_or(Pubkey::default()))]
    pub buyer: SystemAccount<'info>,

    /// CHECK: PDA vault holding the SOL
    #[account(
        mut,
        seeds = [b"vault", maker.key().as_ref(), order_account.order_id.to_le_bytes().as_ref()],
        bump
    )]
    pub escrow_vault: SystemAccount<'info>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct CancelOrder<'info> {
    #[account(mut)]
    pub maker: Signer<'info>,

    #[account(mut, has_one = maker)]
    pub order_account: Account<'info, P2POrder>,

    /// CHECK: PDA vault holding the SOL
    #[account(
        mut,
        seeds = [b"vault", maker.key().as_ref(), order_account.order_id.to_le_bytes().as_ref()],
        bump
    )]
    pub escrow_vault: SystemAccount<'info>,

    pub system_program: Program<'info, System>,
}

#[error_code]
pub enum ErrorCode {
    #[msg("Order is not open")]
    OrderNotOpen,
    #[msg("Order is not locked")]
    OrderNotLocked,
    #[msg("Unauthorized buyer")]
    UnauthorizedBuyer,
    #[msg("Unauthorized maker")]
    UnauthorizedMaker,
    #[msg("Cannot release funds at this status")]
    CannotRelease,
    #[msg("Cannot cancel order at this status")]
    CannotCancel,
    #[msg("No buyer found on order")]
    NoBuyer,
}
