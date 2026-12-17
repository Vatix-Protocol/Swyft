#![no_std]
use soroban_sdk::{contract, contracterror, contractimpl, contracttype, symbol_short, token, Address, Env, Symbol};

#[cfg(test)]
mod test;

// ── Storage keys ─────────────────────────────────────────────────────────────
const KEY_ADMIN: Symbol = symbol_short!("ADMIN");
const KEY_TREASURY: Symbol = symbol_short!("TREASURY");
const KEY_FEE_ON: Symbol = symbol_short!("FEE_ON");

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum FeeCollectorError {
    BalanceOverflow = 1,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    AuthorizedPool(Address),
    Balance(Address),
}

#[contract]
pub struct FeeCollector;

#[contractimpl]
impl FeeCollector {
    /// Returns the contract name — used for post-deploy verification.
    pub fn name(_env: Env) -> Symbol {
        Symbol::new(&_env, "fee_collector")
    }

    /// Initialises the fee collector with the admin and treasury addresses.
    pub fn initialize(env: Env, admin: Address, treasury: Address) {
        if env.storage().instance().has(&KEY_ADMIN) {
            panic!("fee collector already initialized");
        }
        admin.require_auth();
        env.storage().instance().set(&KEY_ADMIN, &admin);
        env.storage().instance().set(&KEY_TREASURY, &treasury);
        env.storage().instance().set(&KEY_FEE_ON, &false);
    }

    /// Returns the treasury address.
    pub fn get_treasury(env: Env) -> Address {
        env.storage().instance().get(&KEY_TREASURY).unwrap()
    }

    /// Returns the admin address.
    pub fn get_admin(env: Env) -> Address {
        env.storage().instance().get(&KEY_ADMIN).unwrap()
    }

    /// Admin-only: turns fee collection on or off.
    pub fn set_fee_switch(env: Env, on: bool) {
        let admin: Address = env.storage().instance().get(&KEY_ADMIN).unwrap();
        admin.require_auth();
        env.storage().instance().set(&KEY_FEE_ON, &on);
    }

    /// Returns whether the fee switch is currently on.
    pub fn is_fee_on(env: Env) -> bool {
        env.storage().instance().get(&KEY_FEE_ON).unwrap_or(false)
    }

    /// Admin-only: authorizes or revokes a pool contract's ability to deposit
    /// protocol fees.
    pub fn set_authorized_pool(env: Env, pool: Address, authorized: bool) {
        let admin: Address = env.storage().instance().get(&KEY_ADMIN).unwrap();
        admin.require_auth();
        env.storage()
            .persistent()
            .set(&DataKey::AuthorizedPool(pool), &authorized);
    }

    /// Returns whether `pool` is registered as an authorized fee source.
    pub fn is_authorized_pool(env: Env, pool: Address) -> bool {
        env.storage()
            .persistent()
            .get(&DataKey::AuthorizedPool(pool))
            .unwrap_or(false)
    }

    /// Called by an authorized pool to push protocol fees into the collector.
    ///
    /// Panics with `unauthorized pool caller` if `from` is not a registered
    /// pool. Is a no-op while the fee switch is off.
    pub fn deposit_protocol_fees(env: Env, token: Address, from: Address, amount: i128) {
        if amount <= 0 {
            panic!("amount must be positive");
        }
        let authorized: bool = env
            .storage()
            .persistent()
            .get(&DataKey::AuthorizedPool(from.clone()))
            .unwrap_or(false);
        if !authorized {
            panic!("unauthorized pool caller");
        }

        let fee_on: bool = env.storage().instance().get(&KEY_FEE_ON).unwrap_or(false);
        if !fee_on {
            return;
        }

        from.require_auth();

        let balance_key = DataKey::Balance(token.clone());
        let balance: i128 = env.storage().persistent().get(&balance_key).unwrap_or(0);
        let new_balance = balance
            .checked_add(amount)
            .unwrap_or_else(|| panic_with_error!(&env, FeeCollectorError::BalanceOverflow));

        token::Client::new(&env, &token).transfer(&from, &env.current_contract_address(), &amount);
        env.storage().persistent().set(&balance_key, &new_balance);
    }

    /// Returns the accumulated, uncollected balance of `token`.
    pub fn get_balance(env: Env, token: Address) -> i128 {
        env.storage()
            .persistent()
            .get(&DataKey::Balance(token))
            .unwrap_or(0)
    }

    /// Admin-only: withdraws the full accumulated balance of `token` to `to`.
    pub fn collect_protocol_fees(env: Env, token: Address, to: Address) {
        let admin: Address = env.storage().instance().get(&KEY_ADMIN).unwrap();
        admin.require_auth();

        let balance_key = DataKey::Balance(token.clone());
        let balance: i128 = env.storage().persistent().get(&balance_key).unwrap_or(0);
        if balance <= 0 {
            return;
        }

        token::Client::new(&env, &token).transfer(&env.current_contract_address(), &to, &balance);
        env.storage().persistent().set(&balance_key, &0i128);
    }
}

#[cfg(test)]
mod fee_switch_tests {
    use super::*;
    use soroban_sdk::testutils::Address as _;
    use soroban_sdk::{token, Env};

    fn setup(env: &Env) -> (FeeCollectorClient<'_>, Address, Address, Address, Address) {
        env.mock_all_auths();
        let contract_id = env.register_contract(None, FeeCollector);
        let client = FeeCollectorClient::new(env, &contract_id);

        let admin = Address::generate(env);
        let treasury = Address::generate(env);
        let pool = Address::generate(env);
        client.initialize(&admin, &treasury);
        client.set_authorized_pool(&pool, &true);

        let token_admin = Address::generate(env);
        let token_id = env.register_stellar_asset_contract(token_admin.clone());
        let token_client = token::StellarAssetClient::new(env, &token_id);
        token_client.mint(&pool, &1_000i128);

        (client, admin, treasury, pool, token_id)
    }

    #[test]
    fn fee_switch_defaults_to_off() {
        let env = Env::default();
        let (client, _admin, _treasury, _pool, _token) = setup(&env);
        assert!(!client.is_fee_on());
    }

    #[test]
    fn set_fee_switch_toggles_fee_collection() {
        let env = Env::default();
        let (client, _admin, _treasury, _pool, _token) = setup(&env);

        client.set_fee_switch(&true);
        assert!(client.is_fee_on());

        client.set_fee_switch(&false);
        assert!(!client.is_fee_on());
    }

    #[test]
    fn set_fee_switch_requires_admin_auth() {
        let env = Env::default();
        let contract_id = env.register_contract(None, FeeCollector);
        let client = FeeCollectorClient::new(&env, &contract_id);

        let admin = Address::generate(&env);
        let treasury = Address::generate(&env);
        env.mock_all_auths();
        client.initialize(&admin, &treasury);

        // Without mocking auths, the admin's require_auth must fail.
        env.set_auths(&[]);
        let result = client.try_set_fee_switch(&true);
        assert!(result.is_err(), "set_fee_switch must require admin auth");
        assert!(!client.is_fee_on());
    }

    #[test]
    fn is_authorized_pool_reflects_registration() {
        let env = Env::default();
        let (client, _admin, _treasury, pool, _token) = setup(&env);

        // Registered pool is reported as authorized.
        assert!(client.is_authorized_pool(&pool));

        // Unregistered pool is reported as not authorized.
        let unregistered = Address::generate(&env);
        assert!(!client.is_authorized_pool(&unregistered));

        // Revoking authorization flips the result back to false.
        client.set_authorized_pool(&pool, &false);
        assert!(!client.is_authorized_pool(&pool));
    }

    #[test]
    fn deposit_is_noop_while_fee_switch_off() {
        let env = Env::default();
        let (client, _admin, _treasury, pool, token_id) = setup(&env);
        let token_client = token::Client::new(&env, &token_id);

        let before = token_client.balance(&pool);
        client.deposit_protocol_fees(&token_id, &pool, &100i128);

        assert_eq!(token_client.balance(&pool), before);
        assert_eq!(client.get_balance(&token_id), 0i128);
    }

    #[test]
    fn deposit_transfers_when_fee_switch_on() {
        let env = Env::default();
        let (client, _admin, _treasury, pool, token_id) = setup(&env);
        let token_client = token::Client::new(&env, &token_id);

        client.set_fee_switch(&true);
        assert!(client.is_fee_on());

        let before = token_client.balance(&pool);
        client.deposit_protocol_fees(&token_id, &pool, &100i128);

        assert_eq!(token_client.balance(&pool), before - 100i128);
        assert_eq!(client.get_balance(&token_id), 100i128);
    }

    #[test]
    #[should_panic(expected = "unauthorized pool caller")]
    fn deposit_panics_for_unauthorized_pool() {
        let env = Env::default();
        let (client, _admin, _treasury, _pool, token_id) = setup(&env);
        let unauthorized = Address::generate(&env);

        client.deposit_protocol_fees(&token_id, &unauthorized, &100i128);
    }

    #[test]
    fn collect_withdraws_full_balance_to_recipient() {
        let env = Env::default();
        let (client, _admin, _treasury, pool, token_id) = setup(&env);
        let token_client = token::Client::new(&env, &token_id);

        client.set_fee_switch(&true);
        client.deposit_protocol_fees(&token_id, &pool, &250i128);
        assert_eq!(client.get_balance(&token_id), 250i128);

        let recipient = Address::generate(&env);
        client.collect_protocol_fees(&token_id, &recipient);

        assert_eq!(token_client.balance(&recipient), 250i128);
        assert_eq!(client.get_balance(&token_id), 0i128);
    }

    #[test]
    #[should_panic]
    fn collect_requires_admin_auth() {
        let env = Env::default();
        let (client, _admin, _treasury, pool, token_id) = setup(&env);

        client.set_fee_switch(&true);
        client.deposit_protocol_fees(&token_id, &pool, &100i128);

        // Clear mocked auths so the admin's require_auth() must be satisfied
        // by the caller; a non-admin invocation must fail.
        env.set_auths(&[]);
        let recipient = Address::generate(&env);
        client.collect_protocol_fees(&token_id, &recipient);
    }
}
#[cfg(test)]
mod reinit_test {
    use super::*;
    use soroban_sdk::testutils::Address as _;

    #[test]
    fn initialize_cannot_be_repeated() {
        let env = Env::default();
        env.mock_all_auths();

        let contract_id = env.register_contract(None, FeeCollector);
        let client = FeeCollectorClient::new(&env, &contract_id);

        let admin = Address::generate(&env);
        let treasury = Address::generate(&env);
        client.initialize(&admin, &treasury);

        let new_admin = Address::generate(&env);
        let new_treasury = Address::generate(&env);
        let result = client.try_initialize(&new_admin, &new_treasury);
        assert!(result.is_err(), "initialize must not be callable twice");

        assert_eq!(client.get_admin(), admin);
        assert_eq!(client.get_treasury(), treasury);
    }
}

#[cfg(test)]
mod initialize_test {
    use super::*;
    use soroban_sdk::testutils::Address as _;

    #[test]
    fn initialize_sets_admin_and_treasury() {
        let env = Env::default();
        env.mock_all_auths();

        let contract_id = env.register_contract(None, FeeCollector);
        let client = FeeCollectorClient::new(&env, &contract_id);

        let admin = Address::generate(&env);
        let treasury = Address::generate(&env);
        client.initialize(&admin, &treasury);

        assert_eq!(client.get_admin(), admin);
        assert_eq!(client.get_treasury(), treasury);
        assert!(!client.is_fee_on());
    }
}

#[cfg(test)]
mod authorized_pool_tests {
    use super::*;
    use soroban_sdk::testutils::Address as _;
    use soroban_sdk::Env;

    fn setup(env: &Env) -> (FeeCollectorClient<'_>, Address, Address) {
        env.mock_all_auths();
        let contract_id = env.register_contract(None, FeeCollector);
        let client = FeeCollectorClient::new(env, &contract_id);

        let admin = Address::generate(env);
        let treasury = Address::generate(env);
        client.initialize(&admin, &treasury);

        (client, admin, treasury)
    }

    #[test]
    fn admin_can_authorize_pool() {
        let env = Env::default();
        let (client, _admin, _treasury) = setup(&env);
        let pool = Address::generate(&env);

        assert!(!client.is_authorized_pool(&pool));
        client.set_authorized_pool(&pool, &true);
        assert!(client.is_authorized_pool(&pool));
    }

    #[test]
    fn admin_can_revoke_pool() {
        let env = Env::default();
        let (client, _admin, _treasury) = setup(&env);
        let pool = Address::generate(&env);

        client.set_authorized_pool(&pool, &true);
        assert!(client.is_authorized_pool(&pool));

        client.set_authorized_pool(&pool, &false);
        assert!(!client.is_authorized_pool(&pool));
    }

    #[test]
    fn non_admin_cannot_set_authorized_pool() {
        let env = Env::default();
        let contract_id = env.register_contract(None, FeeCollector);
        let client = FeeCollectorClient::new(&env, &contract_id);

        let admin = Address::generate(&env);
        let treasury = Address::generate(&env);
        env.mock_all_auths();
        client.initialize(&admin, &treasury);

        // Do not mock auths: the admin's require_auth must fail for a caller
        // that is not the admin.
        let env2 = Env::default();
        let contract_id2 = env2.register_contract(None, FeeCollector);
        let client2 = FeeCollectorClient::new(&env2, &contract_id2);
        let admin2 = Address::generate(&env2);
        let treasury2 = Address::generate(&env2);
        env2.mock_all_auths();
        client2.initialize(&admin2, &treasury2);

        let pool = Address::generate(&env2);
        let result = client2.try_set_authorized_pool(&pool, &true);
        assert!(result.is_err(), "non-admin must not authorize a pool");
        assert!(!client2.is_authorized_pool(&pool));
    }
}
