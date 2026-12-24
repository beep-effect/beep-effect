# Effect module index: crypto

Generated from effect 4.2.2 by `bun run beep effect-idioms index --write`. Do not edit by hand.

| Module | Summary | Repo home |
| --- | --- | --- |
| `@effect/platform-browser` | Platform specific implementations for the browser |  |
| `@effect/platform-bun` | Platform specific implementations for the Bun runtime |  |
| `@effect/platform-node` | Platform specific implementations for the Node.js runtime |  |
| `@effect/platform-node-shared` | Unified interfaces for common platform-specific services |  |
| `effect/crypto/Aead` | Authenticated encryption: AES-GCM, ChaCha20-Poly1305, and XChaCha20-Poly1305. |  |
| `effect/crypto/Cipher` | Unauthenticated encryption with no integrity: compose with `Mac`. |  |
| `effect/crypto/CryptoError` | The `CryptoError` returned by the `effect/crypto` modules, and the reasons it carries. |  |
| `effect/crypto/Digest` | Message digests: MD5, SHA-1, SHA-256, SHA-384, and SHA-512. |  |
| `effect/crypto/Kdf` | Key derivation: HKDF, PBKDF2, and Argon2id. |  |
| `effect/crypto/KeyAgreement` | Key agreement: X25519, and ECDH on P-256, P-384 and P-521. |  |
| `effect/crypto/KeyFormat` | Key formats: SPKI, PKCS#8, JWK, and PEM, with import-only PKCS#1 and SEC1. |  |
| `effect/crypto/KeyWrap` | Key wrapping: AES-KW (RFC 3394) and RSA-OAEP (RFC 8017). |  |
| `effect/crypto/Mac` | Message authentication codes: HMAC with SHA-1, SHA-256, SHA-384, or SHA-512. |  |
| `effect/crypto/Password` | Password storage: hash passwords into self-describing PHC strings and verify them later. |  |
| `effect/crypto/SecureRandom` | Cryptographically secure randomness: random bytes, hexadecimal strings, uniform integers, shuffles, UUIDv4, UUIDv7, and ULIDs. |  |
| `effect/crypto/Signature` | Digital signatures: Ed25519, ECDSA on P-256, P-384 and P-521, RSA-PSS, RSASSA-PKCS1-v1_5, and ML-DSA-44, ML-DSA-65 and ML-DSA-87. |  |
| `effect/crypto/WebCrypto` | The WebCrypto `Crypto` object that the `effect/crypto` modules run on. |  |
| `effect/eventlog/EventLogEncryption` | Cryptographic service for encrypted event-log replication. |  |
| `effect/eventlog/EventLogServerEncrypted` | Serves encrypted event-log replication. |  |
| `effect/eventlog/EventLogSessionAuth` | Signs and verifies event-log session authentication payloads. |  |
| `effect/jose/JoseError` | The `JoseError` returned by the `effect/jose` modules, and the reasons it carries. |  |
| `effect/jose/Jwe` | Compact JSON Web Encryption with a shared key: `dir` key management and A256GCM content encryption. |  |
| `effect/jose/Jwk` | JSON Web Keys and the algorithm-bound keys the other `effect/jose` modules use. |  |
| `effect/jose/Jwks` | JSON Web Key Sets and the `Jwks` service that resolves verification keys from them. |  |
| `effect/jose/Jws` | Compact JSON Web Signatures. |  |
| `effect/jose/Jwt` | Signed or encrypted compact JSON Web Tokens whose claims are encoded and decoded with a `Schema`. |  |
