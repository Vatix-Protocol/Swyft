use super::*;
use soroban_sdk::{testutils::Address as _, token, Address, Env};

fn setup(env: &Env) -> (FeeCollectorClient<'_>, Address, Address) {
    let contract_id = env.register_contract(None, FeeCollector);
    let client = FeeCollectorClient::new(env, &contract_id);
    let admin = Address::generate(env);
    client.initialize(&admin);
    (client, admin, contract_id)
}

fn create_token<'a>(env: &'a Env, admin: &Address) -> (Address, token::Client<'a>, token::StellarAssetClient<'a>) {
    let token_id = env.register_stellar_asset_contract_v2(admin.clone()).address();
    let token_client = token::Client::new(env, &token_id);
    let token_admin = token::StellarAssetClient::new(env, &token_id);
    (token_id, token_client, token_admin)
}

#[test]
fn deposit_protocol_fees_is_noop_when_switch_disabled() {
    let env = Env::default();
    env.mock_all_auths();

    let (client, admin, contract_id) = setup(&env);
    let (token_id, token_client, token_admin) = create_token(&env, &admin);

    let pool = Address::generate(&env);
    client.set_authorized_pool(&pool, &true);

    // Seed an existing accumulated balance so we can assert it is unchanged.
    token_admin.mint(&pool, &1_000);
    client.set_fee_switch(&true);
    client.deposit_protocol_fees(&token_id, &pool, &100);
    let pre_balance = client.get_accumulated_fees(&token_id);
    assert_eq!(pre_balance, 100);

    // Disable the fee switch: deposit must be a no-op.
    client.set_fee_switch(&false);
    let pool_balance_before = token_client.balance(&pool);
    let contract_balance_before = token_client.balance(&contract_id);

    let returned = client.deposit_protocol_fees(&token_id, &pool, &50);

    assert_eq!(returned, pre_balance);
    assert_eq!(client.get_accumulated_fees(&token_id), pre_balance);
    assert_eq!(token_client.balance(&pool), pool_balance_before);
    assert_eq!(token_client.balance(&contract_id), contract_balance_before);
}

#[test]
#[should_panic(expected = "unauthorized pool caller")]
fn deposit_protocol_fees_rejects_unauthorized_pool() {
    let env = Env::default();
    env.mock_all_auths();

    let (client, admin, _contract_id) = setup(&env);
    let (token_id, _token_client, token_admin) = create_token(&env, &admin);

    let unauthorized = Address::generate(&env);
    token_admin.mint(&unauthorized, &1_000);

    client.set_fee_switch(&true);
    client.deposit_protocol_fees(&token_id, &unauthorized, &100);
}
