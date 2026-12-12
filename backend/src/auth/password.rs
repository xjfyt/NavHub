use argon2::{
    password_hash::{phc::PasswordHash, PasswordHasher, PasswordVerifier},
    Argon2,
};

pub fn hash_password(password: &str) -> anyhow::Result<String> {
    let argon2 = Argon2::default();
    let hash = argon2
        .hash_password(password.as_bytes())
        .map_err(|e| anyhow::anyhow!("hash failed: {e}"))?
        .to_string();
    Ok(hash)
}

pub fn verify_password(password: &str, hash: &str) -> bool {
    let parsed = match PasswordHash::new(hash) {
        Ok(p) => p,
        Err(_) => return false,
    };
    Argon2::default()
        .verify_password(password.as_bytes(), &parsed)
        .is_ok()
}

/// Timing-equalization hash for unknown / passwordless accounts. Generated once
/// per process from a constant that is never a valid login secret.
pub fn dummy_password_hash() -> &'static str {
    static HASH: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    HASH.get_or_init(|| {
        hash_password("navhub-timing-dummy-not-a-real-password").unwrap_or_else(|_| {
            "$argon2id$v=19$m=19456,t=2,p=1$Y2Fubm90bG9naW5kdW1teQ$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA".into()
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn existing_argon2id_hashes_remain_valid() {
        // Test fixture generated with the 0.5.3 hasher used by NavHub v0.2.5.
        let hash = "$argon2id$v=19$m=19456,t=2,p=1$Zml4dHVyZS1zYWx0LTAyNQ$rz0/Fi9l2TJRxUOLnaZP1lP5TLqZdjC4szBxrC4dtWU";
        assert!(verify_password("navhub-v025-fixture", hash));
        assert!(!verify_password("not-the-fixture", hash));
    }

    #[test]
    fn generated_hashes_have_unique_salts_and_round_trip() {
        let hash = hash_password("example").unwrap();
        assert_ne!(hash, hash_password("example").unwrap());
        assert!(verify_password("example", &hash));
    }
}
