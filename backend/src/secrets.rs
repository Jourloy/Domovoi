//! Keys of other services that the API has to use later, so a hash is not enough: they are kept encrypted
//! with `SECRETS_KEY` (AES-256-GCM) and never go back to anyone.

use anyhow::Context;
use base64::{Engine, engine::general_purpose::STANDARD};
use ring::aead::{AES_256_GCM, Aad, LessSafeKey, NONCE_LEN, Nonce, UnboundKey};
use uuid::Uuid;

pub struct Secrets(LessSafeKey);

impl Secrets {
    /// The key is 32 bytes in base64: `openssl rand -base64 32`.
    pub fn new(key: &str) -> anyhow::Result<Self> {
        let key = STANDARD
            .decode(key)
            .ok()
            .and_then(|bytes| UnboundKey::new(&AES_256_GCM, &bytes).ok())
            .context("SECRETS_KEY must be 32 bytes in base64")?;
        Ok(Secrets(LessSafeKey::new(key)))
    }

    /// The nonce, then the encrypted text. It opens only for the same owner.
    pub fn seal(&self, owner: Uuid, text: &str) -> Vec<u8> {
        let nonce: [u8; NONCE_LEN] = rand::random();
        let mut data = text.as_bytes().to_vec();
        self.0
            .seal_in_place_append_tag(
                Nonce::assume_unique_for_key(nonce),
                Aad::from(owner.as_bytes()),
                &mut data,
            )
            .expect("a short text is always encrypted");
        [&nonce[..], &data].concat()
    }

    pub fn open(&self, owner: Uuid, sealed: &[u8]) -> Option<String> {
        let (nonce, data) = sealed.split_at_checked(NONCE_LEN)?;
        let mut data = data.to_vec();
        let text = self
            .0
            .open_in_place(
                Nonce::try_assume_unique_for_key(nonce).ok()?,
                Aad::from(owner.as_bytes()),
                &mut data,
            )
            .ok()?;
        String::from_utf8(text.to_vec()).ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opens_only_with_the_same_key_and_owner() {
        let secrets = Secrets::new(&STANDARD.encode([7; 32])).unwrap();
        let owner = Uuid::new_v4();
        let sealed = secrets.seal(owner, "steam-key");
        assert_eq!(secrets.open(owner, &sealed).as_deref(), Some("steam-key"));
        assert_ne!(sealed, secrets.seal(owner, "steam-key"));
        assert_eq!(secrets.open(Uuid::new_v4(), &sealed), None);
        let other = Secrets::new(&STANDARD.encode([8; 32])).unwrap();
        assert_eq!(other.open(owner, &sealed), None);
        assert_eq!(secrets.open(owner, &sealed[..5]), None);
        assert!(Secrets::new("c2hvcnQ=").is_err());
    }
}
