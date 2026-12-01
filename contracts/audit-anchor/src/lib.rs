//! Accountable Agent Gateway — audit anchor contract (spike version).
//!
//! Stores a hash-chained audit log head on Concordium testnet: every call to
//! `anchor` commits the SHA-256 hash of the next audit record (which itself
//! commits to the previous head), increments the record counter, and logs an
//! event. Anyone can read `view` to verify the gateway's audit chain head
//! against the off-chain log. This is the on-chain half of the EU AI Act
//! Art. 12 record-keeping story for the gateway.
#![no_std]
use concordium_std::*;

#[derive(Serial, Deserial, SchemaType, Clone, PartialEq, Debug)]
pub struct State {
    /// Number of audit records anchored so far.
    pub count: u64,
    /// Hash of the latest anchored audit record (32 bytes, hex-friendly).
    pub last_hash: [u8; 32],
    /// Account that deployed the contract; only it may anchor records.
    pub owner: AccountAddress,
}

#[derive(Serial, Deserial, SchemaType)]
pub struct AnchorParam {
    pub record_hash: [u8; 32],
}

#[derive(Serial, Deserial, SchemaType)]
pub struct ViewResult {
    pub count: u64,
    pub last_hash: [u8; 32],
}

#[derive(Serial, Deserial, SchemaType)]
pub enum Event {
    Anchored { count: u64, record_hash: [u8; 32] },
}

#[derive(Debug, PartialEq, Eq, Reject, Serial, Deserial, SchemaType)]
pub enum Error {
    #[from(ParseError)]
    ParseError,
    NotOwner,
    LogFull,
}

#[init(contract = "audit-anchor", event = "Event")]
fn init(ctx: &InitContext, _state_builder: &mut StateBuilder) -> InitResult<State> {
    Ok(State { count: 0, last_hash: [0u8; 32], owner: ctx.init_origin() })
}

#[receive(contract = "audit-anchor", name = "anchor", mutable, parameter = "AnchorParam", error = "Error", enable_logger)]
fn anchor(ctx: &ReceiveContext, host: &mut Host<State>, logger: &mut Logger) -> ReceiveResult<()> {
    let sender = match ctx.sender() {
        Address::Account(a) => a,
        _ => return Err(Error::NotOwner.into()),
    };
    if sender != host.state().owner {
        return Err(Error::NotOwner.into());
    }
    let param: AnchorParam = ctx.parameter_cursor().get()?;
    let state = host.state_mut();
    state.count = state.count.checked_add(1).ok_or(Error::LogFull)?;
    state.last_hash = param.record_hash;
    logger.log(&Event::Anchored { count: state.count, record_hash: param.record_hash })?;
    Ok(())
}

#[receive(contract = "audit-anchor", name = "view", return_value = "ViewResult")]
fn view(_ctx: &ReceiveContext, host: &Host<State>) -> ReceiveResult<ViewResult> {
    Ok(ViewResult { count: host.state().count, last_hash: host.state().last_hash })
}
