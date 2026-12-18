#![no_std]
use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, Address, Env, Symbol,
};

/// Circular buffer capacity — matches Uniswap v3.
const BUFFER_SIZE: u32 = 65535;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum OracleError {
    NotInitialized = 1,
    AlreadyInitialized = 2,
    Unauthorized = 3,
    WindowTooLarge = 4,
    InsufficientHistory = 5,
    /// The newest observation is older than the current ledger time, so the
    /// requested TWAP window extends beyond the available data.
    StaleObservation = 6,
    /// The current ledger timestamp is earlier than the newest observation's.
    NonMonotonicTimestamp = 7,
}

/// A single price observation stored in the circular buffer.
#[contracttype]
#[derive(Clone)]
pub struct Observation {
    /// Ledger timestamp when this observation was recorded.
    pub timestamp: u64,
    /// Cumulative sum of sqrt_price_x96 * elapsed_seconds up to this point.
    pub cumulative_sqrt_price: u128,
    /// Cumulative sum of liquidity * elapsed_seconds up to this point.
    pub cumulative_liquidity: u128,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Initialized,
    /// The pool contract authorised to write observations.
    Pool,
    /// Index of the next slot to write (wraps at BUFFER_SIZE).
    WriteIndex,
    /// Total number of observations ever written (capped at BUFFER_SIZE).
    ObservationCount,
    /// Individual observation slot.
    Obs(u32),
}

#[contract]
pub struct OracleAdapter;

#[contractimpl]
impl OracleAdapter {
    pub fn name(_env: Env) -> Symbol {
        Symbol::new(&_env, "oracle_adapter")
    }

    /// Initialises the adapter.  Only the registered `pool` may write observations.
    pub fn initialize(env: Env, pool: Address) {
        if env
            .storage()
            .instance()
            .get::<DataKey, bool>(&DataKey::Initialized)
            .unwrap_or(false)
        {
            panic_oracle_error(&env, OracleError::AlreadyInitialized);
        }
        env.storage().instance().set(&DataKey::Initialized, &true);
        env.storage().instance().set(&DataKey::Pool, &pool);
        env.storage().instance().set(&DataKey::WriteIndex, &0u32);
        env.storage()
            .instance()
            .set(&DataKey::ObservationCount, &0u32);
    }

    /// Called by the pool on every swap to record a new observation.
    ///
    /// `sqrt_price_x96` — current pool sqrt price after the swap.
    /// `liquidity`      — current active liquidity after the swap.
    ///
    /// Timestamp rules, relative to the newest stored observation:
    /// - `now > prev.timestamp`: a new observation is appended.
    /// - `now == prev.timestamp`: no-op. A same-ledger write would add zero
    ///   elapsed time, so its cumulative values would equal the previous
    ///   observation's; skipping it (as Uniswap v3 does) avoids spending a
    ///   buffer slot and keeps timestamps strictly increasing. It must not
    ///   panic, since the pool writes on every swap and multiple swaps can land
    ///   in one ledger.
    /// - `now < prev.timestamp`: panics with `NonMonotonicTimestamp`.
    pub fn write_observation(env: Env, sqrt_price_x96: u128, liquidity: u128) {
        ensure_initialized(&env);

        // Only the registered pool may write.
        let pool: Address = env.storage().instance().get(&DataKey::Pool).unwrap();
        pool.require_auth();

        let now = env.ledger().timestamp();
        let write_idx: u32 = env
            .storage()
            .instance()
            .get(&DataKey::WriteIndex)
            .unwrap_or(0);
        let count: u32 = env
            .storage()
            .instance()
            .get(&DataKey::ObservationCount)
            .unwrap_or(0);

        // Derive cumulative values from the previous observation (if any).
        let (cum_sqrt, cum_liq) = if count == 0 {
            (0u128, 0u128)
        } else {
            let prev_idx = if write_idx == 0 {
                BUFFER_SIZE - 1
            } else {
                write_idx - 1
            };
            let prev: Observation = env
                .storage()
                .persistent()
                .get(&DataKey::Obs(prev_idx))
                .unwrap();
            if now < prev.timestamp {
                panic_oracle_error(&env, OracleError::NonMonotonicTimestamp);
            }
            if now == prev.timestamp {
                return;
            }
            let elapsed = (now - prev.timestamp) as u128;
            (
                prev.cumulative_sqrt_price
                    .saturating_add(sqrt_price_x96.saturating_mul(elapsed)),
                prev.cumulative_liquidity
                    .saturating_add(liquidity.saturating_mul(elapsed)),
            )
        };

        let obs = Observation {
            timestamp: now,
            cumulative_sqrt_price: cum_sqrt,
            cumulative_liquidity: cum_liq,
        };

        env.storage()
            .persistent()
            .set(&DataKey::Obs(write_idx), &obs);

        let next_idx = (write_idx + 1) % BUFFER_SIZE;
        env.storage()
            .instance()
            .set(&DataKey::WriteIndex, &next_idx);
        env.storage()
            .instance()
            .set(&DataKey::ObservationCount, &count.saturating_add(1).min(BUFFER_SIZE));

        env.events().publish(
            (Symbol::new(&env, "Observation"),),
            (now, sqrt_price_x96, liquidity),
        );
    }

    /// Returns the time-weighted average sqrt price over the last `window_secs` seconds.
    ///
    /// Reverts with `InsufficientHistory` if the buffer does not cover the full window.
    pub fn get_twap(env: Env, window_secs: u64) -> u128 {
        ensure_initialized(&env);

        let count: u32 = env
            .storage()
            .instance()
            .get(&DataKey::ObservationCount)
            .unwrap_or(0);

        if count < 2 {
            panic_oracle_error(&env, OracleError::InsufficientHistory);
        }

        let write_idx: u32 = env
            .storage()
            .instance()
            .get(&DataKey::WriteIndex)
            .unwrap_or(0);

        // Most-recent observation is at (write_idx - 1) mod BUFFER_SIZE.
        let latest_idx = if write_idx == 0 {
            BUFFER_SIZE - 1
        } else {
            write_idx - 1
        };
        let latest: Observation = env
            .storage()
            .persistent()
            .get(&DataKey::Obs(latest_idx))
            .unwrap();

        // Reject when the newest observation is older than the current ledger
        // time: the requested window would extend beyond the available data,
        // so returning a TWAP would be based on a stale tail.
        let now = env.ledger().timestamp();
        if latest.timestamp < now {
            panic_oracle_error(&env, OracleError::StaleObservation);
        }

        let target_ts = latest.timestamp.saturating_sub(window_secs);

        // Oldest observation in the buffer.
        let oldest_idx = if count < BUFFER_SIZE {
            0u32
        } else {
            write_idx % BUFFER_SIZE
        };
        let oldest: Observation = env
            .storage()
            .persistent()
            .get(&DataKey::Obs(oldest_idx))
            .unwrap();

        if oldest.timestamp > target_ts {
            panic_oracle_error(&env, OracleError::WindowTooLarge);
        }

        // Binary-search for the observation at or just before target_ts.
        let start_obs = binary_search_observation(&env, count, write_idx, target_ts);

        let elapsed = (latest.timestamp - start_obs.timestamp) as u128;
        if elapsed == 0 {
            panic_oracle_error(&env, OracleError::InsufficientHistory);
        }

        let cum_delta = latest
            .cumulative_sqrt_price
            .saturating_sub(start_obs.cumulative_sqrt_price);

        cum_delta / elapsed
    }

    pub fn get_pool(env: Env) -> Address {
        ensure_initialized(&env);
        env.storage().instance().get(&DataKey::Pool).unwrap()
    }

    /// Returns the observation at a given buffer slot index (0-based, absolute).
    pub fn get_observation(env: Env, index: u32) -> Observation {
        ensure_initialized(&env);
        env.storage()
            .persistent()
            .get(&DataKey::Obs(index))
            .unwrap()
    }

    /// Returns the number of observations currently stored.
    pub fn observation_count(env: Env) -> u32 {
        ensure_initialized(&env);
        env.storage()
            .instance()
            .get(&DataKey::ObservationCount)
            .unwrap_or(0)
    }
}

fn ensure_initialized(env: &Env) {
    if !env
        .storage()
        .instance()
        .get::<DataKey, bool>(&DataKey::Initialized)
        .unwrap_or(false)
    {
        panic_oracle_error(env, OracleError::NotInitialized);
    }
}

fn panic_oracle_error(env: &Env, err: OracleError) -> ! {
    env.panic_with_error(err);
}

fn binary_search_observation(
    env: &Env,
    count: u32,
    write_idx: u32,
    target_ts: u64,
) -> Observation {
    let oldest_idx = if count < BUFFER_SIZE {
        0u32
    } else {
        write_idx % BUFFER_SIZE
    };

    let mut low: u32 = 0;
    let mut high: u32 = count - 1;

    while low < high {
        let mid = low + (high - low + 1) / 2;
        let idx = (oldest_idx + mid) % BUFFER_SIZE;
        let obs: Observation = env
            .storage()
            .persistent()
            .get(&DataKey::Obs(idx))
            .unwrap();
        if obs.timestamp <= target_ts {
            low = mid;
        } else {
            high = mid - 1;
        }
    }

    let idx = (oldest_idx + low) % BUFFER_SIZE;
    env.storage()
        .persistent()
        .get(&DataKey::Obs(idx))
        .unwrap()
}

#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Ledger};
    use soroban_sdk::Env;

    fn setup() -> (Env, OracleAdapterClient<'static>, Address) {
        let env = Env::default();
        env.mock_all_auths();
        let contract_id = env.register_contract(None, OracleAdapter);
        let client = OracleAdapterClient::new(&env, &contract_id);
        let pool = Address::generate(&env);
        client.initialize(&pool);
        (env, client, pool)
    }

    #[test]
    fn get_observation_returns_observation_at_absolute_slot_index() {
        let (env, client, _pool) = setup();

        env.ledger().set_timestamp(100);
        client.write_observation(&1_000u128, &10u128);

        env.ledger().set_timestamp(110);
        client.write_observation(&2_000u128, &20u128);

        // Slot 0 holds the first observation written.
        let obs0 = client.get_observation(&0u32);
        assert_eq!(obs0.timestamp, 100);
        assert_eq!(obs0.cumulative_sqrt_price, 0);
        assert_eq!(obs0.cumulative_liquidity, 0);

        // Slot 1 holds the second observation, with cumulative values derived
        // from the previous observation over the elapsed 10 seconds.
        let obs1 = client.get_observation(&1u32);
        assert_eq!(obs1.timestamp, 110);
        assert_eq!(obs1.cumulative_sqrt_price, 1_000u128 * 10);
        assert_eq!(obs1.cumulative_liquidity, 10u128 * 10);
    }

    #[test]
    #[should_panic]
    fn get_observation_panics_for_unwritten_slot() {
        let (env, client, _pool) = setup();

        env.ledger().set_timestamp(100);
        client.write_observation(&1_000u128, &10u128);

        // Slot 1 has never been written, so reading it must fail.
        client.get_observation(&1u32);
    }
}
