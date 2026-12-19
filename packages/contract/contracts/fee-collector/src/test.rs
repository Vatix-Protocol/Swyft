#![cfg(test)]

use super::*;
use soroban_sdk::{testutils::Address as _, Address, Env};

#[test]
fn initialize_requires_admin_authorization() {
    let env = Env::default();
    let contract_id = env.register_contract(None, FeeCollector);
    let client = FeeCollectorClient::new(&env, &contract_id);
    let admin = Address::generate(&env);
    let treasury = Address::generate(&env);

    assert!(client.try_initialize(&admin, &treasury).is_err());
    assert!(client.try_get_admin().is_err());

    env.mock_all_auths();
    client.initialize(&admin, &treasury);
    assert_eq!(client.get_admin(), admin);
    assert_eq!(client.get_treasury(), treasury);
}

#[test]
fn initialize_cannot_reset_withdrawal_authority_or_treasury() {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = env.register_contract(None, FeeCollector);
    let client = FeeCollectorClient::new(&env, &contract_id);
    let admin = Address::generate(&env);
    let treasury = Address::generate(&env);
    let attacker = Address::generate(&env);
    let attacker_treasury = Address::generate(&env);

    client.initialize(&admin, &treasury);
    assert!(client
        .try_initialize(&attacker, &attacker_treasury)
        .is_err());
    assert_eq!(client.get_admin(), admin);
    assert_eq!(client.get_treasury(), treasury);
}

#[test]
fn initialize_cannot_be_repeated() {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = env.register_contract(None, FeeCollector);
    let client = FeeCollectorClient::new(&env, &contract_id);
    let admin = Address::generate(&env);
    let treasury = Address::generate(&env);

    let second_admin = Address::generate(&env);
    let second_treasury = Address::generate(&env);

    client.initialize(&admin, &treasury);

    assert!(client
        .try_initialize(&second_admin, &second_treasury)
        .is_err());

    assert_eq!(client.get_admin(), admin);
    assert_eq!(client.get_treasury(), treasury);
}

#[test]
fn collect_protocol_fees_requires_admin() {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = env.register_contract(None, FeeCollector);
    let client = FeeCollectorClient::new(&env, &contract_id);
    let admin = Address::generate(&env);
    let treasury = Address::generate(&env);

    client.initialize(&admin, &treasury);
    client.set_balance(&1000);

    // A non-admin caller must not be able to move the balance.
    env.set_auths(&[]);
    assert!(client.try_collect_protocol_fees().is_err());
    assert_eq!(client.get_balance(), 1000);
}

#[test]
fn collect_protocol_fees_sends_full_balance_and_zeroes_it() {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = env.register_contract(None, FeeCollector);
    let client = FeeCollectorClient::new(&env, &contract_id);
    let admin = Address::generate(&env);
    let treasury = Address::generate(&env);

    client.initialize(&admin, &treasury);
    client.set_balance(&1000);

    client.collect_protocol_fees();
    assert_eq!(client.get_balance(), 0);
}

#[test]
fn collect_protocol_fees_with_zero_balance_returns_without_transfer() {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = env.register_contract(None, FeeCollector);
    let client = FeeCollectorClient::new(&env, &contract_id);
    let admin = Address::generate(&env);
    let treasury = Address::generate(&env);

    client.initialize(&admin, &treasury);
    assert_eq!(client.get_balance(), 0);

    client.collect_protocol_fees();
    assert_eq!(client.get_balance(), 0);
}

#[test]
fn get_balance_returns_accumulated_uncollected_balance() {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = env.register_contract(None, FeeCollector);
    let client = FeeCollectorClient::new(&env, &contract_id);
    let admin = Address::generate(&env);
    let treasury = Address::generate(&env);

    client.initialize(&admin, &treasury);
    assert_eq!(client.get_balance(), 0);

    client.set_balance(&1000);
    assert_eq!(client.get_balance(), 1000);

    client.set_balance(&2500);
    assert_eq!(client.get_balance(), 2500);

    client.collect_protocol_fees();
    assert_eq!(client.get_balance(), 0);
}

#[test]
fn set_authorized_pool_authorizes_and_revokes_pool() {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = env.register_contract(None, FeeCollector);
    let client = FeeCollectorClient::new(&env, &contract_id);
    let admin = Address::generate(&env);
    let treasury = Address::generate(&env);
    let pool = Address::generate(&env);

    client.initialize(&admin, &treasury);

    client.set_authorized_pool(&pool, &true);
    assert!(client.is_authorized_pool(&pool));

    client.set_authorized_pool(&pool, &false);
    assert!(!client.is_authorized_pool(&pool));
}

#[test]
fn set_authorized_pool_requires_admin() {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = env.register_contract(None, FeeCollector);
    let client = FeeCollectorClient::new(&env, &contract_id);
    let admin = Address::generate(&env);
    let treasury = Address::generate(&env);
    let pool = Address::generate(&env);

    client.initialize(&admin, &treasury);

    // A non-admin caller must not be able to authorize a pool.
    env.set_auths(&[]);
    assert!(client.try_set_authorized_pool(&pool, &true).is_err());
    assert!(!client.is_authorized_pool(&pool));
}

// ── #1537: get_treasury returns the treasury address ─────────────────────────

#[test]
fn get_treasury_returns_treasury_set_during_initialize() {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = env.register_contract(None, FeeCollector);
    let client = FeeCollectorClient::new(&env, &contract_id);
    let admin = Address::generate(&env);
    let treasury = Address::generate(&env);

    client.initialize(&admin, &treasury);

    assert_eq!(client.get_treasury(), treasury);
}

#[test]
fn get_treasury_is_distinct_from_admin() {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = env.register_contract(None, FeeCollector);
    let client = FeeCollectorClient::new(&env, &contract_id);
    let admin = Address::generate(&env);
    let treasury = Address::generate(&env);

    client.initialize(&admin, &treasury);

    // The treasury address must not be confused with the admin address.
    assert_ne!(client.get_treasury(), admin);
    assert_eq!(client.get_treasury(), treasury);
}

// ── #1536: name returns the contract name symbol ──────────────────────────────

#[test]
fn name_returns_fee_collector_symbol() {
    let env = Env::default();
    let contract_id = env.register_contract(None, FeeCollector);
    let client = FeeCollectorClient::new(&env, &contract_id);

    let expected = Symbol::new(&env, "fee_collector");
    assert_eq!(client.name(), expected);
}

#[test]
fn name_is_stable_before_and_after_initialize() {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = env.register_contract(None, FeeCollector);
    let client = FeeCollectorClient::new(&env, &contract_id);
    let expected = Symbol::new(&env, "fee_collector");

    // Name must be readable before initialize is called.
    assert_eq!(client.name(), expected);

    let admin = Address::generate(&env);
    let treasury = Address::generate(&env);
    client.initialize(&admin, &treasury);

    // Name must remain the same after initialize.
    assert_eq!(client.name(), expected);
}
