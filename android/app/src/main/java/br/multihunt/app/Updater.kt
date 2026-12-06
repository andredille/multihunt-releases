package br.multihunt.app

import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.appcompat.app.AlertDialog
import androidx.core.app.NotificationCompat
import androidx.core.content.FileProvider
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import org.json.JSONArray
import org.json.JSONObject

/**
 * Atualização automática: confere o site ao abrir e a cada 6 h, baixa o APK novo em segundo plano,
 * confere o SHA-256 e pede para instalar (o Android sempre pede um toque de confirmação).
 */
object Updater {
    private const val EVERY_MS = 6 * 60 * 60 * 1000L
    private const val NOTIF_ID = 7
    private val handler = Handler(Looper.getMainLooper())
    private var busy = false
    private var ready: Ready? = null
    private var asked: Int = 0
    private var askedAt = 0L
    private var lastCheck = 0L
    private const val NAG_MS = 30 * 60 * 1000L
    private const val RECHECK_MS = 60 * 60 * 1000L

    class Ready(val file: File, val version: String, val code: Int, val notes: String)

    private val tick = object : Runnable {
        override fun run() {
            check(null)
            handler.postDelayed(this, EVERY_MS)
        }
    }

    fun start(act: Activity) {
        handler.removeCallbacks(tick)
        handler.postDelayed(tick, 15_000)
        // APK antigo de uma atualização já instalada
        File(act.cacheDir, "updates").listFiles()?.forEach { f ->
            val code = f.name.substringAfterLast('-').removeSuffix(".apk").toIntOrNull() ?: 0
            if (code <= BuildConfig.VERSION_CODE) f.delete()
        }
    }

    fun afterLogin() {
        ready = null
        if (busy) handler.postDelayed({ check(null) }, 20_000)
        else check(null)
    }

    /** [act] != null quando a pessoa pediu para procurar (mostra o resultado). */
    fun check(act: Activity?) {
        val ctx = act?.applicationContext ?: appCtx ?: return
        ready?.let { r -> if (act != null) { offer(act, r); return } }
        if (busy) return
        busy = true
        lastCheck = System.currentTimeMillis()
        Net.async({ download(ctx) }) { r ->
            busy = false
            if (r == null) {
                if (act != null) toastDialog(act, "MultiHunt já está na versão mais recente (${BuildConfig.VERSION_NAME}).")
                return@async
            }
            ready = r
            notifyReady(ctx, r)
            val front = act ?: foreground
            if (front != null && (act != null || asked != r.code || System.currentTimeMillis() - askedAt > NAG_MS)) offer(front, r)
        }
    }

    /** Ao voltar para o app: lembra da atualização pronta (no máx. a cada 30 min) e confere o site se faz mais de 1 h. */
    fun onForeground(act: Activity) {
        val now = System.currentTimeMillis()
        val r = ready
        if (r != null) {
            if (now - askedAt > NAG_MS) handler.postDelayed({ if (foreground === act) offer(act, r) }, 1500)
        } else if (now - lastCheck > RECHECK_MS) check(null)
    }

    var appCtx: Context? = null
    var foreground: Activity? = null

    private fun download(ctx: Context): Ready? {
        val d = accountManifest() ?: return null
        val code = d.optInt("versionCode", 0)
        val version = d.optString("version")
        val url = d.optString("apkUrl")
        val sha = d.optString("apkSha256").lowercase()
        if (code <= BuildConfig.VERSION_CODE || !url.startsWith("https://") || sha.length != 64) return null
        val dir = File(ctx.cacheDir, "updates").apply { mkdirs() }
        val out = File(dir, "MultiHunt-$code.apk")
        if (out.exists() && sha256(out) == sha) return Ready(out, version, code, d.optString("notes"))
        val tmp = File(dir, "download.tmp")
        var link = url
        var conn: HttpURLConnection
        var hops = 0
        while (true) { // o GitHub redireciona para outro endereço
            conn = URL(link).openConnection() as HttpURLConnection
            conn.instanceFollowRedirects = false
            conn.connectTimeout = 20000; conn.readTimeout = 60000
            val c = conn.responseCode
            if (c in 300..399 && hops++ < 5) { link = conn.getHeaderField("Location") ?: return null; conn.disconnect(); continue }
            if (c != 200) { conn.disconnect(); return null }
            break
        }
        conn.inputStream.use { inp -> tmp.outputStream().use { inp.copyTo(it, 64 * 1024) } }
        conn.disconnect()
        if (sha256(tmp) != sha) { tmp.delete(); return null }
        out.delete(); tmp.renameTo(out)
        return Ready(out, version, code, d.optString("notes"))
    }

    private fun accountManifest(): JSONObject? {
        val token = License.token()
        if (token != null) {
            val result = runCatching {
                Net.call("/api/app/version?platform=android", JSONObject().put("license", token), 10000)
            }.getOrNull()
            if (result?.status == 200) return result.data
        }
        return runCatching { readJson("https://multihunt.lovable.app/api/app/version?platform=android") as? JSONObject }.getOrNull()
            ?: runCatching { readJson("https://multihunt.crmdaqui.com.br/api/app/version?platform=android") as? JSONObject }.getOrNull()
    }

    private fun readJson(url: String): Any? {
        val conn = URL(url).openConnection() as HttpURLConnection
        conn.connectTimeout = 10000
        conn.readTimeout = 20000
        conn.setRequestProperty("Accept", "application/vnd.github+json")
        return try {
            if (conn.responseCode != 200) null else {
                val body = conn.inputStream.bufferedReader().use { it.readText() }
                if (body.trimStart().startsWith("[")) JSONArray(body) else JSONObject(body)
            }
        } finally { conn.disconnect() }
    }

    private fun sha256(f: File): String {
        val md = MessageDigest.getInstance("SHA-256")
        f.inputStream().use { s ->
            val buf = ByteArray(64 * 1024)
            while (true) { val n = s.read(buf); if (n <= 0) break; md.update(buf, 0, n) }
        }
        return md.digest().joinToString("") { "%02x".format(it) }
    }

    private fun installIntent(ctx: Context, r: Ready): Intent {
        val uri: Uri = FileProvider.getUriForFile(ctx, "${ctx.packageName}.files", r.file)
        return Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
    }

    private fun notifyReady(ctx: Context, r: Ready) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel("update", "Atualizações", NotificationManager.IMPORTANCE_DEFAULT))
        val pi = PendingIntent.getActivity(ctx, 3, installIntent(ctx, r), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        nm.notify(NOTIF_ID, NotificationCompat.Builder(ctx, "update")
            .setSmallIcon(R.drawable.ic_stat_multihunt)
            .setContentTitle("MultiHunt ${r.version} pronto para instalar")
            .setContentText("Toque para atualizar.")
            .setContentIntent(pi).setAutoCancel(true).build())
    }

    fun offer(act: Activity, r: Ready) {
        if (act.isFinishing) return
        asked = r.code; askedAt = System.currentTimeMillis()
        val notes = r.notes.trim().take(600)
        AlertDialog.Builder(act)
            .setTitle("Atualização ${r.version} disponível")
            .setMessage((if (notes.isNotEmpty()) "$notes\n\n" else "") + "Já foi baixada. Suas contas e logins continuam salvos.\n\nVocê está na ${BuildConfig.VERSION_NAME}; versões antigas podem travar ou perder recursos.")
            .setNegativeButton("Lembrar depois", null)
            .setCancelable(false)
            .setPositiveButton("Instalar") { _, _ -> install(act, r) }
            .show()
    }

    private fun install(act: Activity, r: Ready) {
        if (Build.VERSION.SDK_INT >= 26 && !act.packageManager.canRequestPackageInstalls()) {
            AlertDialog.Builder(act)
                .setTitle("Permitir atualizações")
                .setMessage("Para o MultiHunt se atualizar, ative \"Permitir desta fonte\" na próxima tela e volte aqui.")
                .setPositiveButton("Abrir") { _, _ ->
                    runCatching { act.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${act.packageName}"))) }
                }
                .setNegativeButton("Cancelar", null)
                .show()
            return
        }
        runCatching { act.startActivity(installIntent(act, r)) }
    }

    private fun toastDialog(act: Activity, msg: String) {
        if (!act.isFinishing) AlertDialog.Builder(act).setMessage(msg).setPositiveButton("OK", null).show()
    }
}
