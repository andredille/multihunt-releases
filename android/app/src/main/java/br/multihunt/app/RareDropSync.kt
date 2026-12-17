package br.multihunt.app

import android.os.Handler
import android.os.Looper
import android.webkit.WebView
import org.json.JSONArray
import org.json.JSONObject

/** Lê só os avisos mundiais já visíveis no jogo e envia em segundo plano. */
class RareDropSync(private val views: () -> List<WebView>) {
    private val main = Handler(Looper.getMainLooper())
    private val busy = HashSet<WebView>()
    private var running = false
    private var blocked = false
    private var retryAt = 0L
    private val tick = object : Runnable {
        override fun run() {
            if (!running) return
            main.postDelayed(this, 5_000)
            if (License.status != License.Status.IN || License.token() == null) {
                blocked = false
                return
            }
            if (blocked || System.currentTimeMillis() < retryAt) return
            views().forEach { web -> read(web) }
        }
    }

    fun start() {
        if (running) return
        running = true
        main.postDelayed(tick, 5_000)
    }

    fun stop() {
        running = false
        main.removeCallbacks(tick)
    }

    private fun read(web: WebView) {
        if (!busy.add(web)) return
        runCatching {
            web.evaluateJavascript("JSON.stringify(window.__mhRareDropPeek?.() || [])") { encoded ->
                val text = runCatching { JSONArray("[$encoded]").optString(0) }.getOrNull()
                val rows = runCatching { JSONArray(text ?: "[]") }.getOrNull()
                if (rows == null || rows.length() == 0) { busy.remove(web); return@evaluateJavascript }
                val payload = JSONArray()
                var lastId = 0
                for (index in 0 until minOf(rows.length(), 20)) {
                    val row = rows.optJSONObject(index) ?: continue
                    val player = row.optString("player").take(100)
                    val item = row.optString("item").take(160)
                    val boss = row.optString("boss").take(120)
                    if (player.isBlank() || item.isBlank() || boss.isBlank()) continue
                    lastId = maxOf(lastId, row.optInt("id"))
                    payload.put(JSONObject().put("player", player).put("item", item)
                        .put("boss", boss).put("quantity", row.optInt("quantity", 1)))
                }
                if (payload.length() == 0) { busy.remove(web); return@evaluateJavascript }
                val ackId = lastId
                val token = License.token()
                if (token == null) { busy.remove(web); return@evaluateJavascript }
                val body = JSONObject().put("license", token).put("drops", payload)
                Net.async({ Net.call("/api/app/rare-drops", body) }) { response ->
                    when (response?.status) {
                        200 -> runCatching { web.evaluateJavascript("window.__mhRareDropAck?.($ackId)", null) }
                        401 -> blocked = true
                        429 -> retryAt = System.currentTimeMillis() + 300_000
                        else -> retryAt = System.currentTimeMillis() + 30_000
                    }
                    busy.remove(web)
                }
            }
        }.onFailure { busy.remove(web) }
    }
}
