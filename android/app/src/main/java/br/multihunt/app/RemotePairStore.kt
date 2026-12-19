package br.multihunt.app

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.webkit.JavascriptInterface
import org.json.JSONArray
import org.json.JSONObject
import java.security.KeyStore
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Códigos de celulares pareados, cifrados pelo Android Keystore e separados por conta. */
class RemotePairStore(private val context: Context) {
    private val alias = "multihunt-remote-pairs-v1"
    private val prefs = context.getSharedPreferences("remote_pairs", Context.MODE_PRIVATE)

    private fun accountKey(): String? {
        if (License.status != License.Status.IN) return null
        val email = License.email?.lowercase()?.trim()?.takeIf { it.isNotEmpty() } ?: return null
        return MessageDigest.getInstance("SHA-256").digest(email.toByteArray())
            .joinToString("") { "%02x".format(it.toInt() and 0xff) }
    }

    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(alias, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(KeyGenParameterSpec.Builder(alias,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256).build())
        return generator.generateKey()
    }

    private fun read(): JSONArray {
        val name = accountKey() ?: return JSONArray()
        val raw = prefs.getString(name, null) ?: return JSONArray()
        return try {
            val bytes = Base64.decode(raw, Base64.NO_WRAP)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes.copyOfRange(0, 12)))
            JSONArray(String(cipher.doFinal(bytes.copyOfRange(12, bytes.size)), Charsets.UTF_8))
        } catch (_: Exception) { JSONArray() }
    }

    private fun write(rows: JSONArray): Boolean {
        val name = accountKey() ?: return false
        return try {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, key())
            val bytes = cipher.iv + cipher.doFinal(rows.toString().toByteArray(Charsets.UTF_8))
            prefs.edit().putString(name, Base64.encodeToString(bytes, Base64.NO_WRAP)).commit()
        } catch (_: Exception) { false }
    }

    @JavascriptInterface fun list(): String = read().toString()

    @JavascriptInterface fun save(json: String): Boolean {
        if (json.length > 1000) return false
        val pair = try { JSONObject(json) } catch (_: Exception) { return false }
        val id = pair.optString("id")
        val peerId = pair.optString("peerId")
        val secret = pair.optString("secret")
        if (!Regex("[a-f0-9]{32}").matches(id) ||
            !Regex("multihunt-[a-f0-9]{32}").matches(peerId) ||
            !Regex("[a-f0-9]{48}").matches(secret)) return false
        val old = read()
        val rows = JSONArray()
        for (i in 0 until old.length()) {
            val item = old.optJSONObject(i) ?: continue
            if (item.optString("id") != id) rows.put(item)
        }
        if (rows.length() >= 12) return false
        rows.put(JSONObject().put("id", id).put("peerId", peerId).put("secret", secret)
            .put("name", pair.optString("name").take(60))
            .put("lastConnected", System.currentTimeMillis()))
        return write(rows)
    }

    @JavascriptInterface fun remove(id: String): Boolean {
        if (!Regex("[a-f0-9]{32}").matches(id)) return false
        val old = read()
        val rows = JSONArray()
        for (i in 0 until old.length()) {
            val item = old.optJSONObject(i) ?: continue
            if (item.optString("id") != id) rows.put(item)
        }
        return write(rows)
    }
}
