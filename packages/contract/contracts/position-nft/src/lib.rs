#![no_std]
use soroban_sdk::{contract, contractimpl, contracttype, contracterror, symbol_short, Address, Env, Symbol, Vec};

// ── Errors ────────────────────────────────────────────────────────────────────

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum PositionNftError {
    NotMinter = 1,
    Overflow = 2,
    NotFound = 3,
    ZeroLiquidity = 4,
    InvalidTickRange = 5,
}

// ── Storage keys ──────────────────────────────────────────────────────────────

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Minter,
    NextId,
    Position(u64),
}

// ── Types ─────────────────────────────────────────────────────────────────────

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct PositionMetadata {
    pub owner: Address,
    pub pool: Address,
    pub tick_lower: i32,
    pub tick_upper: i32,
    pub liquidity: u128,
    pub created_at: u64,
}

// ── Contract ──────────────────────────────────────────────────────────────────

#[contract]
pub struct PositionNft;

#[contractimpl]
impl PositionNft {
    /// One-time initialization. The admin authorizes the pool minter link.
    ///
    /// # Parameters
    /// - `env`: Soroban execution environment.
    /// - `admin`: Account authorizing the NFT-to-pool configuration.
    /// - `minter`: Address of the pool contract that is authorised to mint and
    ///   burn position NFTs.  All subsequent `mint` and `burn` calls must be
    ///   authorised by this address.
    ///
    /// # Panics
    /// Panics with `"already initialized"` if called more than once.
    pub fn initialize(env: Env, admin: Address, minter: Address) {
        if env.storage().instance().has(&DataKey::Minter) {
            panic!("already initialized");
        }
        admin.require_auth();
        env.storage().instance().set(&DataKey::Minter, &minter);
        env.storage().instance().set(&DataKey::NextId, &0u64);
    }

    /// Returns the pool contract authorized to mint, update, and burn positions.
    pub fn get_minter(env: Env) -> Address {
        env.storage()
            .instance()
            .get(&DataKey::Minter)
            .expect("not initialized")
    }

    /// Mint a new position NFT. Only callable by the minter (pool contract).
    ///
    /// Creates a [`PositionMetadata`] record keyed by the new token ID and
    /// emits a `Transfer(None → owner, token_id)` event.
    ///
    /// # Parameters
    /// - `env`: Soroban execution environment.
    /// - `owner`: Address that will own the newly minted position.
    /// - `pool`: Address of the pool contract this position belongs to.
    /// - `tick_lower`: Lower tick boundary of the concentrated-liquidity range.
    /// - `tick_upper`: Upper tick boundary of the concentrated-liquidity range.
    /// - `liquidity`: Initial liquidity amount deposited into the position.
    ///
    /// # Returns
    /// The newly assigned token ID (`u64`).  Token IDs are monotonically
    /// increasing and are never reused after a burn.
    ///
    /// # Panics
    /// Panics if the caller is not the authorised minter, if `liquidity` is
    /// zero (`ZeroLiquidity`), if `tick_lower >= tick_upper`
    /// (`InvalidTickRange`), or if the token ID counter would overflow
    /// `u64::MAX` (`Overflow`).
    pub fn mint(
        env: Env,
        owner: Address,
        pool: Address,
        tick_lower: i32,
        tick_upper: i32,
        liquidity: u128,
    ) -> u64 {
        require_minter(&env);

        if liquidity == 0 {
            env.panic_with_error(soroban_sdk::Error::from_contract_error(
                PositionNftError::ZeroLiquidity as u32,
            ));
        }

        if tick_lower >= tick_upper {
            env.panic_with_error(soroban_sdk::Error::from_contract_error(
                PositionNftError::InvalidTickRange as u32,
            ));
        }

        let id: u64 = env
            .storage()
            .instance()
            .get(&DataKey::NextId)
            .unwrap_or(0u64);

        // Compute the next id with checked arithmetic so a `u64::MAX` counter
        // fails the mint with a typed error instead of panicking or wrapping.
        // `NextId` is only written after this succeeds, so it stays unchanged
        // on overflow and existing ids are never reused.
        let next_id = match id.checked_add(1) {
            Some(next) => next,
            None => env.panic_with_error(soroban_sdk::Error::from_contract_error(
                PositionNftError::Overflow as u32,
            )),
        };

        let created_at = env.ledger().timestamp();

        let meta = PositionMetadata {
            owner: owner.clone(),
            pool,
            tick_lower,
            tick_upper,
            liquidity,
            created_at: env.ledger().timestamp(),
        };

        env.storage().persistent().set(&DataKey::Position(id), &meta);
        env.storage().instance().set(&DataKey::NextId, &next_id);

        // Transfer event: zero address → owner
        emit_transfer(&env, None, Some(owner), id);

        id
    }

    /// Burn a position NFT. Only callable by the minter (pool contract).
    ///
    /// Removes the [`PositionMetadata`] record for `token_id` from persistent
    /// storage and emits a `Transfer(owner → None, token_id)` event.
    ///
    /// # Parameters
    /// - `env`: Soroban execution environment.
    /// - `token_id`: ID of the token to burn.  Must exist in storage.
    ///
    /// # Returns
    /// `()` — no return value.
    ///
    /// # Panics
    /// Panics if the caller is not the authorised minter, or if `token_id`
    /// does not exist (`"token not found"`).
    pub fn burn(env: Env, token_id: u64) {
        require_minter(&env);

        let meta: PositionMetadata = env
            .storage()
            .persistent()
            .get(&DataKey::Position(token_id))
            .expect("token not found");

        env.storage().persistent().remove(&DataKey::Position(token_id));

        // Transfer event: owner → zero address
        emit_transfer(&env, Some(meta.owner), None, token_id);
    }

    /// Update liquidity metadata for an existing position. Only the minter
    /// may update it, so a partial pool withdrawal preserves the same NFT.
    pub fn update_liquidity(env: Env, token_id: u64, liquidity: u128) {
        require_minter(&env);
        if liquidity == 0 {
            env.panic_with_error(soroban_sdk::Error::from_contract_error(
                PositionNftError::ZeroLiquidity as u32,
            ));
        }

        let mut meta: PositionMetadata = env
            .storage()
            .persistent()
            .get(&DataKey::Position(token_id))
            .expect("token not found");
        meta.liquidity = liquidity;
        env.storage()
            .persistent()
            .set(&DataKey::Position(token_id), &meta);
    }

    /// Transfer a position NFT between addresses. Callable by the current owner.
    ///
    /// Updates the `owner` field of the [`PositionMetadata`] record and emits
    /// a `Transfer(from → to, token_id)` event.
    ///
    /// # Parameters
    /// - `env`: Soroban execution environment.
    /// - `from`: Current owner of the token.  Must authorise this call.
    /// - `to`: Recipient address that will become the new owner.
    /// - `token_id`: ID of the token to transfer.  Must exist in storage.
    ///
    /// # Returns
    /// `()` — no return value.
    ///
    /// # Panics
    /// Panics if `from` does not authorise the call, if `token_id` does not
    /// exist (`"token not found"`), or if `from` is not the current owner
    /// (`"not owner"`).
    pub fn transfer(env: Env, from: Address, to: Address, token_id: u64) {
        from.require_auth();

        let mut meta: PositionMetadata = env
            .storage()
            .persistent()
            .get(&DataKey::Position(token_id))
            .expect("token not found");

        if meta.owner != from {
            panic!("not owner");
        }

        meta.owner = to.clone();
        env.storage()
            .persistent()
            .set(&DataKey::Position(token_id), &meta);

        emit_transfer(&env, Some(from), Some(to), token_id);
    }

    /// Returns the [`PositionMetadata`] for `token_id`, if it exists.
    pub fn get_position(env: Env, token_id: u64) -> Option<PositionMetadata> {
        env.storage().persistent().get(&DataKey::Position(token_id))
    }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

fn require_minter(env: &Env) {
    let minter: Address = env
        .storage()
        .instance()
        .get(&DataKey::Minter)
        .expect("not initialized");
    minter.require_auth();
}

fn emit_transfer(env: &Env, from: Option<Address>, to: Option<Address>, token_id: u64) {
    let topics = (symbol_short!("transfer"), from, to);
    env.events().publish(topics, token_id);
}

#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Events as _};
    use soroban_sdk::{vec, IntoVal, Symbol};

    fn setup() -> (Env, PositionNftClient<'static>, Address, Address) {
        let env = Env::default();
        env.mock_all_auths();
        let contract_id = env.register_contract(None, PositionNft);
        let client = PositionNftClient::new(&env, &contract_id);
        let admin = Address::generate(&env);
        let minter = Address::generate(&env);
        client.initialize(&admin, &minter);
        (env, client, admin, minter)
    }

    #[test]
    fn burn_removes_position_and_emits_transfer_event() {
        let (env, client, _admin, _minter) = setup();
        let owner = Address::generate(&env);
        let pool = Address::generate(&env);

        let token_id = client.mint(&owner, &pool, &-100, &100, &1_000u128);
        assert!(client.get_position(&token_id).is_some());

        client.burn(&token_id);

        // PositionMetadata record is removed from persistent storage.
        assert!(client.get_position(&token_id).is_none());

        // Transfer(owner → None, token_id) event is emitted.
        let events = env.events().all();
        let last = events.last().unwrap();
        let expected_topics = (
            Symbol::new(&env, "transfer"),
            Some(owner.clone()),
            Option::<Address>::None,
        );
        assert_eq!(
            last,
            (
                client.address.clone(),
                expected_topics.into_val(&env),
                token_id.into_val(&env),
            )
        );
    }

    #[test]
    #[should_panic(expected = "token not found")]
    fn burn_panics_when_token_does_not_exist() {
        let (_env, client, _admin, _minter) = setup();
        client.burn(&42u64);
    }

    #[test]
    #[should_panic]
    fn burn_requires_minter_authorization() {
        let env = Env::default();
        let contract_id = env.register_contract(None, PositionNft);
        let client = PositionNftClient::new(&env, &contract_id);
        let admin = Address::generate(&env);
        let minter = Address::generate(&env);
        client.initialize(&admin, &minter);

        let owner = Address::generate(&env);
        let pool = Address::generate(&env);
        let token_id = client.mint(&owner, &pool, &-100, &100, &1_000u128);

        // No auth mocked: the minter has not authorised this burn call.
        client.burn(&token_id);
    }
}
