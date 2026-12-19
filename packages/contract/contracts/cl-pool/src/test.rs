#![cfg(test)]
//! cl-pool ↔ oracle-adapter integration tests.
//!
//! The production contract must record an observation with the oracle adapter
//! after every swap — otherwise `get_twap` has no history to answer from and
//! quotes / indexers / wallets get no (or stale) prices.

use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token, Address, Env,
};

use crate::{ClPool, ClPoolClient, PoolError, Q96};
use oracle_adapter::{OracleAdapter, OracleAdapterClient};
use position_nft::{PositionNft, PositionNftClient};

/// Deploys cl-pool together with a real position-NFT contract, real token
/// contracts, and an oracle-adapter instance registered for the cl-pool.
fn setup_with_oracle() -> (Env, Address, Address, Address, Address, Address) {
    let env = Env::default();
    env.mock_all_auths();

    let cl_pool_id = env.register(ClPool, ());
    let oracle_id = env.register(OracleAdapter, ());
    let nft_id = env.register(PositionNft, ());

    let admin = Address::generate(&env);
    let token_0 = env.register_stellar_asset_contract(admin.clone());
    let token_1 = env.register_stellar_asset_contract(admin.clone());
    let trader = Address::generate(&env);

    // Fund the trader so token transfers in add_liquidity / swap succeed.
    let token_0_admin = token::StellarAssetClient::new(&env, &token_0);
    let token_1_admin = token::StellarAssetClient::new(&env, &token_1);
    token_0_admin.mint(&trader, &1_000_000_000_000_000i128);
    token_1_admin.mint(&trader, &1_000_000_000_000_000i128);

    // position-nft: cl-pool is the authorised minter.
    PositionNftClient::new(&env, &nft_id).initialize(&admin, &cl_pool_id);

    // oracle-adapter: cl-pool is the registered pool allowed to write.
    OracleAdapterClient::new(&env, &oracle_id).initialize(&cl_pool_id);

    let client = ClPoolClient::new(&env, &cl_pool_id);
    client.initialize(&admin, &token_0, &token_1, &3_000u32, &Q96, &nft_id);
    client.set_oracle(&oracle_id);

    // In-range liquidity so swaps actually move the price. Kept small enough
    // that cl-pool's `liquidity * Q96` math cannot overflow u128.
    client.add_liquidity(&trader, &-600, &600, &1_000_000u128);

    (env, cl_pool_id, oracle_id, token_0, token_1, trader)
}

#[test]
fn test_setup_with_oracle_deploys_real_contracts_and_registers_oracle() {
    let (env, cl_pool_id, oracle_id, token_0, token_1, trader) = setup_with_oracle();
    let client = ClPoolClient::new(&env, &cl_pool_id);

    // Real token contracts: each address hosts a Stellar asset contract.
    let token_0_client = token::Client::new(&env, &token_0);
    let token_1_client = token::Client::new(&env, &token_1);
    assert_eq!(token_0_client.decimals(), 7);
    assert_eq!(token_1_client.decimals(), 7);

    // Real position-NFT contract: the pool was initialized against it, so the
    // pool's stored NFT address is the deployed position-nft contract.
    let nft_id = client.get_position_nft();
    assert_ne!(nft_id, cl_pool_id);
    assert_ne!(nft_id, oracle_id);
    assert_ne!(nft_id, token_0);
    assert_ne!(nft_id, token_1);

    // Oracle-adapter instance is registered for the cl-pool.
    assert_eq!(client.get_oracle(), oracle_id);

    // The oracle-adapter itself was initialized with the cl-pool as its pool.
    let oracle = OracleAdapterClient::new(&env, &oracle_id);
    assert_eq!(oracle.get_pool(), cl_pool_id);

    // The trader was funded and liquidity was added, so the pool is live.
    assert!(token_0_client.balance(&trader) > 0);
    assert!(token_1_client.balance(&trader) > 0);
    assert!(client.get_liquidity() > 0);
}

#[test]
fn test_swap_records_oracle_observation() {
    let (env, cl_pool_id, oracle_id, token_0, _token_1, trader) = setup_with_oracle();
    let client = ClPoolClient::new(&env, &cl_pool_id);
    let oracle = OracleAdapterClient::new(&env, &oracle_id);

    client.swap(&trader, &true, &1_000u128, &0u128);

    assert_eq!(
        oracle.get_observation_count(),
        1,
        "cl-pool swap must record exactly one observation with the oracle adapter"
    );
}

#[test]
fn test_swap_records_twap_observation() {
    let (env, cl_pool_id, oracle_id, token_0, _token_1, trader) = setup_with_oracle();
    let client = ClPoolClient::new(&env, &cl_pool_id);
    let oracle = OracleAdapterClient::new(&env, &oracle_id);

    env.ledger().with_mut(|l| l.timestamp = 1_000);
    client.swap(&trader, &true, &1_000u128, &0u128);

    env.ledger().with_mut(|l| l.timestamp = 2_000);
    client.swap(&trader, &true, &1_000u128, &0u128);

    let twap = oracle.get_twap(&100);
    assert!(
        twap > 0,
        "TWAP must reflect the post-swap price, got {twap}"
    );
}

#[test]
fn test_swap_without_oracle_wiring_still_succeeds() {
    // No oracle registered: the swap must still work (loud failure only when
    // someone actually asks for a TWAP that was never recorded).
    let env = Env::default();
    env.mock_all_auths();

    let cl_pool_id = env.register(ClPool, ());
    let nft_id = env.register(PositionNft, ());

    let admin = Address::generate(&env);
    let token_0 = env.register_stellar_asset_contract(admin.clone());
    let token_1 = env.register_stellar_asset_contract(admin.clone());
    let trader = Address::generate(&env);

    let token_0_admin = token::StellarAssetClient::new(&env, &token_0);
    let token_1_admin = token::StellarAssetClient::new(&env, &token_1);
    token_0_admin.mint(&trader, &1_000_000_000_000_000i128);
    token_1_admin.mint(&trader, &1_000_000_000_000_000i128);

    PositionNftClient::new(&env, &nft_id).initialize(&admin, &cl_pool_id);

    let client = ClPoolClient::new(&env, &cl_pool_id);
    client.initialize(&admin, &token_0, &token_1, &3_000u32, &Q96, &nft_id);
    client.add_liquidity(&trader, &-600, &600, &1_000_000u128);

    let (amount_0_delta, amount_1_delta) = client.swap(&trader, &true, &1_000u128, &0u128);
    assert!(amount_0_delta > 0);
    assert!(amount_1_delta < 0);
}

/// Deploys a cl-pool with real tokens and an admin, without wiring an oracle.
fn setup_unwired() -> (Env, Address, Address, Address, Address) {
    let env = Env::default();
    env.mock_all_auths();

    let cl_pool_id = env.register(ClPool, ());
    let nft_id = env.register(PositionNft, ());

    let admin = Address::generate(&env);
    let token_0 = env.register_stellar_asset_contract(admin.clone());
    let token_1 = env.register_stellar_asset_contract(admin.clone());

    PositionNftClient::new(&env, &nft_id).initialize(&admin, &cl_pool_id);

    let client = ClPoolClient::new(&env, &cl_pool_id);
    client.initialize(&admin, &token_0, &token_1, &3_000u32, &Q96, &nft_id);

    (env, cl_pool_id, admin, token_0, token_1)
}

#[test]
fn test_setup_unwired_deploys_pool_with_real_tokens_and_admin_without_oracle() {
    let (env, cl_pool_id, admin, token_0, token_1) = setup_unwired();
    let client = ClPoolClient::new(&env, &cl_pool_id);

    // Real token contracts: each address hosts a Stellar asset contract.
    let token_0_client = token::Client::new(&env, &token_0);
    let token_1_client = token::Client::new(&env, &token_1);
    assert_eq!(token_0_client.decimals(), 7);
    assert_eq!(token_1_client.decimals(), 7);

    // Admin is wired: an admin-gated call succeeds under mocked auths.
    let oracle_id = env.register(OracleAdapter, ());
    client.set_oracle(&oracle_id);
    assert_eq!(client.get_oracle(), oracle_id);

    // No oracle was wired by setup_unwired itself: a fresh pool reports none.
    let (env2, cl_pool_id2, _admin2, _token_0_2, _token_1_2) = setup_unwired();
    let client2 = ClPoolClient::new(&env2, &cl_pool_id2);
    assert_eq!(client2.try_get_oracle(), Err(Ok(PoolError::NoOracle)));

    // The admin address is distinct from the pool and token addresses.
    assert_ne!(admin, cl_pool_id);
    assert_ne!(admin, token_0);
    assert_ne!(admin, token_1);
}

#[test]
fn test_get_oracle_returns_wired_oracle_adapter_address() {
    let (env, cl_pool_id, oracle_id, _token_0, _token_1, _trader) = setup_with_oracle();
    let client = ClPoolClient::new(&env, &cl_pool_id);

    assert_eq!(
        client.get_oracle(),
        oracle_id,
        "get_oracle must return the oracle-adapter address the pool writes observations to"
    );
}

#[test]
fn test_get_oracle_returns_none_when_no_oracle_wired() {
    let (env, cl_pool_id, _admin, _token_0, _token_1) = setup_unwired();
    let client = ClPoolClient::new(&env, &cl_pool_id);

    assert_eq!(
        client.try_get_oracle(),
        Err(Ok(PoolError::NoOracle)),
        "get_oracle must report no oracle when none has been wired yet"
    );
}

#[test]
fn test_set_oracle_rejects_pool_address() {
    let (env, cl_pool_id, _admin, _token_0, _token_1) = setup_unwired();
    let client = ClPoolClient::new(&env, &cl_pool_id);

    let result = client.try_set_oracle(&cl_pool_id);
    assert_eq!(result, Err(Ok(PoolError::InvalidOracle)));
}

#[test]
fn test_set_oracle_rejects_token_addresses() {
    let (env, cl_pool_id, _admin, token_0, token_1) = setup_unwired();
    let client = ClPoolClient::new(&env, &cl_pool_id);

    assert_eq!(
        client.try_set_oracle(&token_0),
        Err(Ok(PoolError::InvalidOracle))
    );
    assert_eq!(
        client.try_set_oracle(&token_1),
        Err(Ok(PoolError::InvalidOracle))
    );
}

#[test]
fn test_set_oracle_requires_admin_auth() {
    let env = Env::default();
    // No mocked auths: the admin's require_auth must fail.
    let cl_pool_id = env.register(ClPool, ());
    let nft_id = env.register(PositionNft, ());

    let admin = Address::generate(&env);
    let token_0 = env.register_stellar_asset_contract(admin.clone());
    let token_1 = env.register_stellar_asset_contract(admin.clone());

    env.mock_all_auths();
    PositionNftClient::new(&env, &nft_id).initialize(&admin, &cl_pool_id);
    let client = ClPoolClient::new(&env, &cl_pool_id);
    client.initialize(&admin, &token_0, &token_1, &3_000u32, &Q96, &nft_id);

    // Drop the blanket auth mock so the missing admin signature is observable.
    env.set_auths(&[]);
    let oracle_id = env.register(OracleAdapter, ());
    assert!(client.try_set_oracle(&oracle_id).is_err());
}
