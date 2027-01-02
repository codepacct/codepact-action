use soroban_sdk::contracterror;

/// Warning-only fixture for the `strict` input.
///
/// Nothing in this workspace collides, duplicates a discriminant, or violates a
/// configured range, so the run reports `errors: 0`. It still produces
/// warnings: `AlreadyInitialized` has no explicit discriminant, and
/// `TokenError`/`RouterError` claim overlapping numeric ranges. Without
/// `strict` the action must exit 0; with `strict: true` those warnings must
/// fail the build.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum TokenError {
    NotInitialized = 100,
    InsufficientBalance = 102,
    AlreadyInitialized,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum RouterError {
    Unknown = 101,
}
