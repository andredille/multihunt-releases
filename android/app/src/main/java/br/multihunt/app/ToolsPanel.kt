package br.multihunt.app

import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.core.app.NotificationCompat
import androidx.core.content.FileProvider
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject
import java.io.File

/**
 * Os painéis do app do Windows (Contas, Caçada, Leilão, Alertas, Telegram), rodando num WebView
 * com o mesmo código. Este arquivo liga esses painéis ao app: lê os jogos, fala com o servidor,
 * mostra notificações e guarda os dados dos painéis.
 */
class ToolsPanel(private val ctx: Context, private val host: Host) {

    interface Host {
        fun gameWeb(id: String): WebView?
        fun hunteraPopup(id: String): WebView?
        fun stateJson(): String
        fun activateAccount(id: String)
        fun setHead(id: String, text: String)
        fun setBadge(n: Int)
        fun upsell(what: String)
        fun upsellGold()
        fun panelChanged(open: Boolean)
        fun reloadAccount(id: String)
        fun navigateAccount(id: String, url: String)
        fun autoHuntActive(active: Boolean)
        fun openAutoHuntPrompt()
        fun setAwake(id: String, hunting: Boolean)
    }

    private val main = Handler(Looper.getMainLooper())
    private val file = File(ctx.filesDir, "tools.json")
    val web: WebView = GameWebView(ctx) // os alertas continuam com o app em segundo plano
    private var ready = false
    private var pendingOpen: String? = null
    private var heartbeatStarted = false
    private val heartbeat = object : Runnable {
        override fun run() {
            if (ready) web.evaluateJavascript("window.__mhTick && __mhTick()", null)
            main.postDelayed(this, 5000)
        }
    }

    init { setup() }

    @SuppressLint("SetJavaScriptEnabled", "JavascriptInterface")
    private fun setup() {
        val loader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(ctx))
            .build()
        web.setBackgroundColor(0xFF1C1F27.toInt())
        with(web.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mediaPlaybackRequiresUserGesture = true
        }
        web.addJavascriptInterface(Bridge(), "MHNative")
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                loader.shouldInterceptRequest(request.url)

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (request.url.host == "appassets.androidplatform.net") return false
                runCatching { ctx.startActivity(Intent(Intent.ACTION_VIEW, request.url).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                return true
            }

            override fun onPageFinished(view: WebView, url: String?) {
                ready = true
                pushState()
                pendingOpen?.let { which -> pendingOpen = null; open(which) }
                if (!heartbeatStarted) { heartbeatStarted = true; main.postDelayed(heartbeat, 5000) }
            }
        }
        web.loadUrl("https://appassets.androidplatform.net/assets/tools/index.html")
    }

    // ---------------------------------------------------------------- chamadas do app para os painéis
    private fun js(code: String) = main.post { runCatching { web.evaluateJavascript(code, null) } }

    fun pushState() { if (ready) js("window.__mhSetState && __mhSetState(${JSONObject.quote(host.stateJson())})") }
    fun open(which: String?) {
        if (!ready) { pendingOpen = which ?: "accounts"; return }
        js("window.__mhOpen && __mhOpen(${if (which == null) "null" else JSONObject.quote(which)})")
    }
    fun background(bg: Boolean) = js("window.__mhBackground && __mhBackground($bg)")

    /** Botão voltar: fecha primeiro a janelinha aberta dentro do painel. */
    fun back(done: (Boolean) -> Unit) {
        web.evaluateJavascript("window.__mhBack ? __mhBack() : false") { r -> done(r == "true") }
    }

    fun destroy() {
        main.removeCallbacks(heartbeat)
        host.autoHuntActive(false)
        runCatching { (web.parent as? android.view.ViewGroup)?.removeView(web); web.destroy() }
    }

    private fun reply(id: Int, ok: Boolean, raw: String?) {
        val v = if (raw == null) "null" else JSONObject.quote(raw)
        js("__mhReply($id,$ok,$v)")
    }

    // ---------------------------------------------------------------- leitura dos jogos
    private fun exec(id: Int, accId: String, stmts: String, expr: String) {
        val base = host.gameWeb(accId) ?: return reply(id, false, "conta fechada")
        val rewardCommand = expr.contains("\"type\":\"daily-reward\"")
        val popup = if (rewardCommand) host.hunteraPopup(accId) else null
        val wv = popup ?: base
        val url = Uri.parse(wv.url ?: "")
        if (url.scheme != "https" || url.host != "huntera.com.br") return reply(id, false, "conta fora do Huntera")
        val script = ASYNC_HELPER + "\n" + stmts + "\n;window.__mhAsync((" + expr + "))"
        runCatching { wv.evaluateJavascript(script) { r ->
            if (popup != null && !runCatching { JSONObject(r).optBoolean("present", false) }.getOrDefault(false)) {
                runCatching { base.evaluateJavascript(script) { baseResult -> reply(id, true, baseResult) } }
                    .onFailure { reply(id, false, it.message ?: "erro") }
            } else reply(id, true, r)
        } }
            .onFailure { reply(id, false, it.message ?: "erro") }
    }

    private fun take(id: Int, accId: String, token: String) {
        val wv = host.gameWeb(accId) ?: return reply(id, false, "conta fechada")
        val t = JSONObject.quote(token)
        wv.evaluateJavascript(
            "(function(){var m=window.__mhRes||{},r=m[$t];if(!r)return {__pending:$t};delete m[$t];return r})()"
        ) { r -> reply(id, true, r) }
    }

    // ---------------------------------------------------------------- notificações e compartilhar
    private var nid = 200

    private fun notifyAlert(title: String, body: String, sound: Boolean, accId: String? = null) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        val ch = if (sound) "alerts_sound_v2" else "alerts_quiet"
        val audible = NotificationChannel("alerts_sound_v2", "Alertas com som", NotificationManager.IMPORTANCE_DEFAULT)
        audible.setSound(android.provider.Settings.System.DEFAULT_NOTIFICATION_URI,
            android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_NOTIFICATION).build())
        nm.createNotificationChannel(audible)
        nm.createNotificationChannel(NotificationChannel("alerts_quiet", "Alertas do jogo (sem som)", NotificationManager.IMPORTANCE_LOW))
        val id = nid
        nid = if (nid >= 260) 200 else nid + 1
        // alerta de uma conta: o toque abre o app direto nela; os outros abrem a central de alertas
        val target = Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
        if (accId != null) target.putExtra("account", accId) else target.putExtra("panel", "alerts")
        val open = PendingIntent.getActivity(ctx, id, target, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val n = NotificationCompat.Builder(ctx, ch)
            .setSmallIcon(R.drawable.ic_stat_multihunt)
            .setContentTitle(title).setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setContentIntent(open).setAutoCancel(true).setGroup("alerts")
            .build()
        runCatching { nm.notify(id, n) }
    }

    private fun share(name: String, mime: String, text: String) {
        val dir = File(ctx.cacheDir, "exports").apply { mkdirs() }
        val safe = name.replace(Regex("[^\\w.\\-]+"), "_").take(80).ifEmpty { "multihunt.txt" }
        val f = File(dir, safe)
        f.writeText(text)
        val uri: Uri = FileProvider.getUriForFile(ctx, "${ctx.packageName}.files", f)
        val send = Intent(Intent.ACTION_SEND).setType(mime.ifEmpty { "text/plain" })
            .putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        runCatching { ctx.startActivity(Intent.createChooser(send, "Salvar ou enviar").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }

    // ---------------------------------------------------------------- interface com o JavaScript dos painéis
    inner class Bridge {
        @JavascriptInterface
        fun ask(id: Int, kind: String, a: String, b: String, c: String) {
            main.post {
                when (kind) {
                    "exec" -> exec(id, a, b, c)
                    "take" -> take(id, a, b)
                    "premium" -> License.premium { code -> reply(id, true, if (code == null) "null" else JSONObject.quote(code)) }
                    "api" -> api(id, a, b, c.toIntOrNull() ?: 15000)
                    else -> reply(id, false, "desconhecido")
                }
            }
        }

        @JavascriptInterface fun state(): String = host.stateJson()
        @JavascriptInterface fun version(): String = BuildConfig.VERSION_NAME
        @JavascriptInterface fun loggedIn(): Boolean = License.status == License.Status.IN && License.token() != null
        @JavascriptInterface fun device(): String = License.device().toString()
        @JavascriptInterface fun loadTools(): String = runCatching { if (file.exists()) file.readText() else "{}" }.getOrDefault("{}")
        @JavascriptInterface fun saveTools(json: String) {
            if (json.length > 8_000_000) return
            runCatching { val tmp = File(file.path + ".tmp"); tmp.writeText(json); tmp.renameTo(file) }
        }
        @JavascriptInterface fun activate(id: String) { main.post { host.activateAccount(id) } }
        @JavascriptInterface fun head(id: String, text: String) { main.post { host.setHead(id, text.take(120)) } }
        @JavascriptInterface fun badge(n: Int) { main.post { host.setBadge(n) } }
        @JavascriptInterface fun upsell(what: String) { main.post { host.upsell(what.take(200)) } }
        @JavascriptInterface fun upsellGold() { main.post { host.upsellGold() } }
        @JavascriptInterface fun panel(open: Boolean) { main.post { host.panelChanged(open) } }
        @JavascriptInterface fun reload(id: String) { main.post { host.reloadAccount(id) } }
        @JavascriptInterface fun navigate(id: String, url: String) {
            if (url != "https://huntera.com.br/characters") return
            main.post { host.navigateAccount(id, url) }
        }
        @JavascriptInterface fun autoHuntActive(active: Boolean) { main.post { host.autoHuntActive(active) } }
        @JavascriptInterface fun openAutoHuntPrompt() { main.post { host.openAutoHuntPrompt() } }
        @JavascriptInterface fun awake(id: String, hunting: Boolean) { main.post { host.setAwake(id, hunting) } }
        @JavascriptInterface fun notify(title: String, body: String, sound: Boolean) { main.post { notifyAlert(title.take(80), body.take(1500), sound) } }
        @JavascriptInterface fun notifyAcc(title: String, body: String, sound: Boolean, accId: String) { main.post { notifyAlert(title.take(80), body.take(1500), sound, accId.take(64)) } }
        @JavascriptInterface fun share(name: String, mime: String, text: String) { main.post { this@ToolsPanel.share(name, mime, text) } }
        @JavascriptInterface fun open(url: String) {
            if (!url.startsWith("https://")) return
            main.post { runCatching { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } }
        }
        @JavascriptInterface fun log(s: String) { android.util.Log.w("MultiHunt", s.take(600)) }
    }

    /** Chamada ao servidor com a licença da sessão (como o license.js do Windows). */
    private fun api(id: Int, path: String, body: String, timeout: Int) {
        if (!Regex("^/api/app/[a-z-]+$").matches(path)) return reply(id, false, "rota")
        val lic = License.token() ?: return reply(id, true, JSONObject().put("status", 401).put("data", JSONObject()).toString())
        val b = runCatching { JSONObject(body) }.getOrDefault(JSONObject()).put("license", lic)
        Net.async({ Net.call(path, b, timeout) }) { r ->
            if (r == null) { reply(id, false, "sem conexão"); return@async }
            if (r.status == 409) License.refresh()
            reply(id, true, JSONObject().put("status", r.status).put("data", r.data).toString())
        }
    }

    companion object {
        /** Guarda o resultado de uma Promise para ser buscado depois (o evaluateJavascript não espera Promises). */
        private const val ASYNC_HELPER = "(function(){if(window.__mhAsync)return;window.__mhRes={};var n=0;" +
            "window.__mhAsync=function(v){if(v&&typeof v.then==='function'){var k='p'+(++n);" +
            "v.then(function(r){window.__mhRes[k]={v:r}},function(e){window.__mhRes[k]={__err:String(e&&e.message||e)}});" +
            "return {__pending:k}}return v}})();"
    }
}
