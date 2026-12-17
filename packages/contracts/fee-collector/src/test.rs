#![cfg(test)]

use super::*;
use soroban_sdk::{testutils::Address as _, token, Address, Env};

fn setup() -> (Env, FeeCollectorClient<'static>, Address, Address) {
    let env = Env::default();
    env.mock_all_auths();

    let contract_id = env.register_contract(None, FeeCollector);
    let client = FeeCollectorClient::new(&env, &contract_id);

    let admin = Address::generate(&env);
    client.initialize(&admin);

    let token_admin = Address::generate(&env);
    let token_id = env.register_stellar_asset_contract(token_admin);

    (env, client, admin, token_id)
}

#[test]
fn test_collect_protocol_fees_transfers_to_recipient() {
    let (env, client, _admin, token_id) = setup();

    let pool = Address::generate(&env);
    client.set_authorized_pool(&pool, &true);
    client.set_fee_switch(&true);

    let token_client = token::Client::new(&env, &token_id);
    let token_admin_client = token::StellarAssetClient::new(&env, &token_id);

    let deposit = 1_000i128;
    token_admin_client.mint(&pool, &deposit);
    client.deposit_protocol_fees(&token_id, &pool, &deposit);

    let to = Address::generate(&env);
    let collected = client.collect_protocol_fees(&token_id, &to);

    assert_eq!(collected, deposit);
    assert_eq!(token_client.balance(&to), deposit);
    assert_eq!(client.get_accumulated_fees(&token_id), 0);
}

#[test]
#[should_panic]
fn test_collect_protocol_fees_reverts_when_balance_drained() {
    let (env, client, _admin, token_id) = setup();

    let pool = Address::generate(&env);
    client.set_authorized_pool(&pool, &true);
    client.set_fee_switch(&true);

    let token_admin_client = token::StellarAssetClient::new(&env, &token_id);
    let deposit = 1_000i128;
    token_admin_client.mint(&pool, &deposit);
    client.deposit_protocol_fees(&token_id, &pool, &deposit);

    // Simulate an out-of-band transfer draining the contract's real balance.
    let contract_id = client.address.clone();
    let drain_to = Address::generate(&env);
    token_admin_client.mint(&contract_id, &0);
    let token_client = token::Client::new(&env, &token_id);
    token_client.transfer(&contract_id, &drain_to, &deposit);

    let to = Address::generate(&env);
    client.collect_protocol_fees(&token_id, &to);
}
