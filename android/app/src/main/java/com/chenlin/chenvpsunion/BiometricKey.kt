package com.chenlin.chenvpsunion

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.MessageDigest
import java.security.PrivateKey
import java.security.Signature
import java.security.spec.ECGenParameterSpec

internal object BiometricKey {
    private const val STORE_NAME = "AndroidKeyStore"

    fun aliasFor(email: String): String {
        val norm = email.trim().lowercase()
        val digest = MessageDigest.getInstance("SHA-256").digest(norm.toByteArray(Charsets.UTF_8))
        val hex = digest.take(8).joinToString("") { "%02x".format(it) }
        return "cvu.bio.$hex"
    }

    private fun store(): KeyStore = KeyStore.getInstance(STORE_NAME).apply { load(null) }

    fun hasKey(email: String): Boolean {
        val ks = store()
        return ks.containsAlias(aliasFor(email))
    }

    fun deleteKey(email: String) {
        val ks = store()
        val alias = aliasFor(email)
        if (ks.containsAlias(alias)) ks.deleteEntry(alias)
    }

    private fun ensureKeyPair(email: String): KeyStore.PrivateKeyEntry {
        val alias = aliasFor(email)
        val ks = store()
        val existing = ks.getEntry(alias, null) as? KeyStore.PrivateKeyEntry
        if (existing != null) return existing

        val generator = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, STORE_NAME)
        val spec = KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_SIGN or KeyProperties.PURPOSE_VERIFY)
            .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
            .setDigests(KeyProperties.DIGEST_SHA256)
            .build()
        generator.initialize(spec)
        generator.generateKeyPair()
        return ks.getEntry(alias, null) as KeyStore.PrivateKeyEntry
    }

    fun publicKeySpkiBase64(email: String): String {
        val entry = ensureKeyPair(email)
        return Base64.encodeToString(entry.certificate.publicKey.encoded, Base64.NO_WRAP)
    }

    fun sign(email: String, challenge: ByteArray): String {
        val entry = ensureKeyPair(email)
        val priv: PrivateKey = entry.privateKey
        val sig = Signature.getInstance("SHA256withECDSA")
        sig.initSign(priv)
        sig.update(challenge)
        return Base64.encodeToString(sig.sign(), Base64.NO_WRAP)
    }

    fun keyId(email: String): String = aliasFor(email)
}
