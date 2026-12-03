package br.multihunt.app

import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.bouncycastle.crypto.params.Ed25519PublicKeyParameters
import org.bouncycastle.crypto.signers.Ed25519Signer
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.security.KeyStore
import java.util.UUID
import java.util.concurrent.Executors
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

const val API = "https://multihunt.lovable.app"

/** Chamadas ao servidor do MultiHunt (sempre fora da thread principal). */
object Net {
    val io = Executors.newFixedThreadPool(2)
    private val main = Handler(Looper.getMainLooper())

    class Res(val status: Int, val data: JSONObject)

    // Dois endereços do mesmo servidor: se um redirecionar (domínio principal trocado) ou não
    // responder, tenta o outro e passa a usar o que funcionou.
    private val apis = listOf(API, "https://multihunt.crmdaqui.com.br")
    @Volatile private var apiIdx = 0

    fun call(path: String, body: JSONObject?, timeoutMs: Int = 15000): Res {
        var last: Exception? = null
        for (k in apis.indices) {
            val i = (apiIdx + k) % apis.size
            val c = URL(apis[i] + path).openConnection() as HttpURLConnection
            try {
                c.instanceFollowRedirects = false
                c.connectTimeout = timeoutMs
                c.readTimeout = timeoutMs
                c.setRequestProperty("content-type", "application/json")
                if (body != null) {
                    c.requestMethod = "POST"
                    c.doOutput = true
                    c.outputStream.use { it.write(body.toString().toByteArray()) }
                }
                val code = c.responseCode
                if (code in 300..399) { last = java.io.IOException("redirect $code"); continue }
                val txt = (if (code < 400) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
                val json = runCatching { JSONObject(txt) }.getOrDefault(JSONObject())
                apiIdx = i
                return Res(code, json)
            } catch (e: java.io.IOException) {
                last = e
            } finally {
                c.disconnect()
            }
        }
        throw last ?: java.io.IOException("sem conexão")
    }

    /** Roda [work] em segundo plano e entrega o resultado na thread principal. */
    fun <T> async(work: () -> T, done: (T?) -> Unit) {
        io.execute {
            val r = runCatching(work).getOrNull()
            main.post { done(r) }
        }
    }
}

data class Plan(
    val plan: String = "free",
    val planName: String = "Gratuito",
    val maxAccounts: Int = 2,
    val features: Set<String> = setOf("tabs"),
    val until: Long? = null,
    val trial: Boolean = false
) {
    val pro get() = plan != "free"
    fun can(f: String) = features.contains(f)
}

/**
 * Conta MultiHunt e licença, igual ao app do Windows:
 * - o refresh token fica cifrado com uma chave do Android Keystore (não sai do aparelho);
 * - a licença vem assinada (Ed25519) e é conferida com a chave pública embutida;
 * - renova a cada 5 min; se a conta abrir em outro aparelho, esta sessão é encerrada.
 */
object License {
    private const val PUBLIC_KEY_SPKI = "MCowBQYDK2VwAyEAvpArWoyDAHZmSP2GPTmW7pXu0yeet4mBRuVOTyO3w10="
    private const val REFRESH_MS = 5 * 60 * 1000L
    private const val PREFS = "mh_auth"
    private const val KEY_ALIAS = "multihunt_auth"

    enum class Status { OUT, IN, SUPERSEDED }

    var status = Status.OUT; private set
    var email: String? = null; private set
    var plan = Plan(); private set
    var message: String? = null
    private var refreshToken: String? = null
    private var sessionId: String? = null
    private var license: String? = null
    private var premiumCode: String? = null

    private lateinit var app: Context
    private val handler = Handler(Looper.getMainLooper())
    private val listeners = mutableListOf<() -> Unit>()
    private val refreshTask = Runnable { refresh() }

    fun init(ctx: Context) {
        if (::app.isInitialized) return
        app = ctx.applicationContext
        load()
    }

    fun onChange(fn: () -> Unit) { listeners.add(fn) }
    fun offChange(fn: () -> Unit) { listeners.remove(fn) }
    private fun emit() = listeners.toList().forEach { runCatching { it() } }

    val hasSession get() = refreshToken != null
    fun token(): String? = license

    // ------------------------------------------------------------ aparelho
    fun deviceId(): String {
        val p = app.getSharedPreferences("mh_device", Context.MODE_PRIVATE)
        p.getString("id", null)?.let { return it }
        val id = UUID.randomUUID().toString()
        p.edit().putString("id", id).apply()
        return id
    }

    fun device(): JSONObject = JSONObject()
        .put("id", deviceId())
        .put("name", "${Build.MANUFACTURER} ${Build.MODEL}".trim().take(60))
        .put("platform", "android")
        .put("version", BuildConfig.VERSION_NAME)

    // ------------------------------------------------------------ cofre (Android Keystore)
    private fun secretKey(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
        val g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        g.init(
            KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build()
        )
        return g.generateKey()
    }

    private fun save() {
        val p = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (refreshToken == null) { p.edit().clear().apply(); return }
        runCatching {
            val o = JSONObject().put("refreshToken", refreshToken).put("sessionId", sessionId)
                .put("license", license).put("email", email)
            val c = Cipher.getInstance("AES/GCM/NoPadding")
            c.init(Cipher.ENCRYPT_MODE, secretKey())
            val enc = c.doFinal(o.toString().toByteArray())
            p.edit().putString("iv", b64(c.iv)).putString("data", b64(enc)).apply()
        }
    }

    private fun load() {
        val p = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val iv = p.getString("iv", null) ?: return
        val data = p.getString("data", null) ?: return
        runCatching {
            val c = Cipher.getInstance("AES/GCM/NoPadding")
            c.init(Cipher.DECRYPT_MODE, secretKey(), GCMParameterSpec(128, unb64(iv)))
            val o = JSONObject(String(c.doFinal(unb64(data))))
            refreshToken = o.optString("refreshToken").ifEmpty { null }
            sessionId = o.optString("sessionId").ifEmpty { null }
            license = o.optString("license").ifEmpty { null }
            email = o.optString("email").ifEmpty { null }
        }.onFailure { p.edit().clear().apply() }
        val lp = verify(license)
        if (refreshToken != null) {
            status = Status.IN
            plan = planFrom(lp)
        }
    }

    private fun b64(b: ByteArray) = Base64.encodeToString(b, Base64.NO_WRAP)
    private fun unb64(s: String) = Base64.decode(s, Base64.NO_WRAP)

    // ------------------------------------------------------------ licença
    private fun verify(lic: String?): JSONObject? = runCatching {
        val parts = (lic ?: return null).split(".")
        if (parts.size != 2) return null
        val body = parts[0].toByteArray()
        val sig = Base64.decode(parts[1], Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
        val spki = Base64.decode(PUBLIC_KEY_SPKI, Base64.NO_WRAP)
        val pub = Ed25519PublicKeyParameters(spki, spki.size - 32)
        val s = Ed25519Signer().apply { init(false, pub); update(body, 0, body.size) }
        if (!s.verifySignature(sig)) return null
        val p = JSONObject(String(Base64.decode(parts[0], Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)))
        if (p.optString("did") != deviceId()) return null
        p
    }.getOrNull()

    private fun planFrom(p: JSONObject?): Plan {
        if (p == null || p.optLong("exp") < System.currentTimeMillis()) return Plan()
        val f = mutableSetOf<String>()
        p.optJSONArray("features")?.let { a -> for (i in 0 until a.length()) f.add(a.optString(i)) }
        if (f.isEmpty()) f.add("tabs")
        return Plan(
            plan = p.optString("plan", "free"),
            planName = p.optString("planName", "Gratuito"),
            maxAccounts = p.optInt("maxAccounts", 2).coerceAtLeast(1),
            features = f,
            until = parseUntil(p.opt("until")),
            trial = p.optBoolean("trial")
        )
    }

    /** O site manda a data como texto ISO ("2026-12-28T22:43:49.679+00:00"); aceita também número (ms). */
    private fun parseUntil(v: Any?): Long? {
        if (v == null || v == JSONObject.NULL) return null
        if (v is Number) return v.toLong().takeIf { it > 0 }
        val s = v.toString().trim()
        if (s.isEmpty()) return null
        s.toLongOrNull()?.let { return it.takeIf { n -> n > 0 } }
        return runCatching { java.time.OffsetDateTime.parse(s).toInstant().toEpochMilli() }.getOrNull()
            ?: runCatching { java.time.Instant.parse(s).toEpochMilli() }.getOrNull()
            ?: runCatching { java.time.OffsetDateTime.parse(s.replace(' ', 'T')).toInstant().toEpochMilli() }.getOrNull()
    }

    private fun accept(d: JSONObject) {
        val p = verify(d.optString("license")) ?: throw IllegalStateException("Licença inválida recebida do servidor.")
        refreshToken = d.optString("refreshToken")
        sessionId = d.optString("sessionId")
        license = d.optString("license")
        email = d.optJSONObject("user")?.optString("email")?.ifEmpty { null } ?: p.optString("email")
        val before = plan
        plan = planFrom(p)
        if (!plan.pro || before.plan != plan.plan) premiumCode = if (plan.pro) premiumCode else null
        status = Status.IN
        message = null
        save()
        schedule(REFRESH_MS)
    }

    private fun schedule(ms: Long) {
        handler.removeCallbacks(refreshTask)
        handler.postDelayed(refreshTask, ms)
    }

    private fun signOutLocal(st: Status, msg: String?) {
        refreshToken = null; sessionId = null; license = null; premiumCode = null
        handler.removeCallbacks(refreshTask)
        save()
        status = st; plan = Plan(); message = msg
    }

    fun start() {
        if (refreshToken != null) refresh()
    }

    fun refresh(done: (() -> Unit)? = null) {
        val rt = refreshToken ?: run { status = Status.OUT; emit(); done?.invoke(); return }
        val body = JSONObject().put("refreshToken", rt).put("sessionId", sessionId).put("device", device())
        Net.async({ Net.call("/api/app/refresh", body) }) { r ->
            when (r?.status) {
                200 -> runCatching { accept(r.data) }.onFailure { offline() }
                409 -> {
                    val o = r.data.optJSONObject("other")
                    val dn = o?.optString("deviceName")?.ifEmpty { null }
                    signOutLocal(Status.SUPERSEDED, "Sua conta foi aberta em outro aparelho${if (dn != null) " ($dn)" else ""}. Entre de novo para usar aqui.")
                }
                401 -> signOutLocal(Status.OUT, "Sua sessão expirou. Entre novamente.")
                else -> offline()
            }
            emit(); done?.invoke()
        }
    }

    /** Sem conexão: segue com a última licença até ela vencer; tenta de novo em 1 min. */
    private fun offline() {
        status = Status.IN
        plan = planFrom(verify(license))
        schedule(60_000)
    }

    class LoginResult(val ok: Boolean = false, val conflict: String? = null, val error: String? = null)

    fun login(email: String, password: String, takeover: Boolean, done: (LoginResult) -> Unit) {
        val body = JSONObject().put("email", email).put("password", password).put("takeover", takeover).put("device", device())
        Net.async({ Net.call("/api/app/login", body) }) { r ->
            val res = when (r?.status) {
                null -> LoginResult(error = "Sem conexão com o servidor do MultiHunt. Verifique a internet.")
                200 -> runCatching { accept(r.data); LoginResult(ok = true) }.getOrElse { LoginResult(error = it.message) }
                409 -> {
                    val o = r.data.optJSONObject("other")
                    LoginResult(conflict = o?.optString("deviceName")?.ifEmpty { null } ?: "outro aparelho")
                }
                else -> LoginResult(error = r.data.optString("message").ifEmpty { "Não foi possível entrar." })
            }
            if (res.ok) emit()
            done(res)
        }
    }

    fun signup(name: String, email: String, password: String, done: (String?, Boolean) -> Unit) {
        val body = JSONObject().put("name", name).put("email", email).put("password", password)
        Net.async({ Net.call("/api/app/signup", body) }) { r ->
            when (r?.status) {
                null -> done("Sem conexão com o servidor do MultiHunt.", false)
                200 -> done(null, r.data.optBoolean("needsConfirm"))
                else -> done(r.data.optString("message").ifEmpty { "Não foi possível criar a conta." }, false)
            }
        }
    }

    fun logout() {
        val lic = license
        if (lic != null) Net.io.execute { runCatching { Net.call("/api/app/logout", JSONObject().put("license", lic), 5000) } }
        signOutLocal(Status.OUT, null)
        emit()
    }

    /** Código da ponte de leitura do jogo (só plano pago). Fica só na memória. */
    fun premium(done: (String?) -> Unit) {
        premiumCode?.let { done(it); return }
        val lic = license
        if (lic == null || !plan.pro) { done(null); return }
        Net.async({ Net.call("/api/app/premium", JSONObject().put("license", lic)) }) { r ->
            val code = r?.data?.optString("code")?.ifEmpty { null }
            if (r?.status == 200 && code != null) premiumCode = code
            if (r?.status == 409) refresh()
            done(premiumCode)
        }
    }

    /** Avisos pelo Telegram (status, link, test, notify, unlink). */
    fun telegram(action: String, extra: JSONObject? = null, done: ((JSONObject) -> Unit)? = null) {
        val lic = license ?: run { done?.invoke(JSONObject().put("error", "Entre na sua conta.")); return }
        val body = JSONObject(extra?.toString() ?: "{}").put("license", lic).put("action", action)
        Net.async({ Net.call("/api/app/telegram", body) }) { r ->
            val d = when {
                r == null -> JSONObject().put("error", "Sem conexão com o servidor.")
                r.status == 200 -> r.data
                else -> JSONObject().put("error", r.data.optString("message").ifEmpty { r.data.optString("error", "Falha (${r.status})") }).put("status", r.status)
            }
            done?.invoke(d)
        }
    }

    /** Convite: link do usuário, mensagem pronta para o WhatsApp e os indicados. */
    fun referrals(done: (JSONObject) -> Unit) {
        val lic = license ?: run { done(JSONObject().put("error", "Entre na sua conta.")); return }
        Net.async({ Net.call("/api/app/referrals", JSONObject().put("license", lic)) }) { r ->
            done(when {
                r == null -> JSONObject().put("error", "Sem conexão com o servidor.")
                r.status == 200 -> r.data
                else -> JSONObject().put("error", r.data.optString("message").ifEmpty { r.data.optString("error", "Falha (${r.status})") })
            })
        }
    }

    fun errorReport(text: String) {
        val body = JSONObject()
            .put("license", license ?: JSONObject.NULL)
            .put("reports", JSONArray().put(JSONObject().put("kind", "android").put("message", text.take(800)).put("at", System.currentTimeMillis())))
            .put("version", BuildConfig.VERSION_NAME)
            .put("shell", BuildConfig.VERSION_NAME)
            .put("os", "Android ${Build.VERSION.RELEASE} (${Build.MODEL})".take(60))
        Net.io.execute { runCatching { Net.call("/api/app/error-report", body, 10000) } }
    }
}
