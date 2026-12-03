package br.multihunt.app

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

const val DEFAULT_URL = "https://huntera.com.br"

val COLORS = listOf(
    "#F0A63A", "#E25555", "#4CC38A", "#4AA3F0",
    "#A67CF0", "#F06FB4", "#3FD0D0", "#C9D14A"
)

const val DESKTOP_UA =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

fun newId(): String = UUID.randomUUID().toString().replace("-", "").take(12)

class Group(
    val id: String,
    var name: String,
    var color: String,
    var collapsed: Boolean = false
)

class Account(
    val id: String,
    var name: String,
    var url: String,
    var groupId: String,
    var color: String,
    var suspended: Boolean = false,
    var desktopMode: Boolean = false,
    var autoReloadMin: Int = 0
) {
    /** Nome do perfil de WebView: cookies e armazenamento ficam isolados por perfil. */
    val profileName: String get() = "acc_$id"
}

class AppState {
    val groups = mutableListOf<Group>()
    val accounts = mutableListOf<Account>()
    var activeId: String? = null
    var gridMode = false
    var gridAll = false
    var gridCols = 0
    var cleanGrid = false // tela limpa (só o jogo) nas contas da grade
    var gridPick = mutableListOf<String>() // contas escolhidas para a grade (vazio = grupo/todas)
    var keepAlive = true
    var batteryAsked = false
    var gridZoom = 70 // % do tamanho do jogo quando há mais de uma tela
    var autoReconnect = true
    var fps = 30
    var keepScreenOn = false
    var saveBattery = false

    fun account(id: String?): Account? = accounts.firstOrNull { it.id == id }
    fun group(id: String?): Group? = groups.firstOrNull { it.id == id }
    val active: Account? get() = account(activeId)

    /** Garante que existe ao menos um grupo e que toda conta aponta para um grupo válido. */
    fun normalize() {
        if (groups.isEmpty()) groups.add(Group(newId(), "Geral", COLORS[0]))
        val ids = groups.map { it.id }.toSet()
        accounts.forEach { if (it.groupId !in ids) it.groupId = groups[0].id }
        // mantém as contas ordenadas pela ordem dos grupos
        val ordered = groups.flatMap { g -> accounts.filter { it.groupId == g.id } }
        accounts.clear(); accounts.addAll(ordered)
        if (account(activeId) == null) activeId = accounts.firstOrNull()?.id
    }

    fun toJson(): JSONObject = JSONObject().apply {
        put("version", 1)
        put("groups", JSONArray().apply {
            groups.forEach { g ->
                put(JSONObject().put("id", g.id).put("name", g.name).put("color", g.color).put("collapsed", g.collapsed))
            }
        })
        put("accounts", JSONArray().apply {
            accounts.forEach { a ->
                put(
                    JSONObject().put("id", a.id).put("name", a.name).put("url", a.url)
                        .put("groupId", a.groupId).put("color", a.color).put("suspended", a.suspended)
                        .put("desktopMode", a.desktopMode).put("autoReloadMin", a.autoReloadMin)
                )
            }
        })
        put("ui", JSONObject().put("activeId", activeId ?: JSONObject.NULL).put("gridMode", gridMode)
            .put("gridAll", gridAll).put("gridCols", gridCols).put("keepAlive", keepAlive)
            .put("keepScreenOn", keepScreenOn).put("saveBattery", saveBattery).put("batteryAsked", batteryAsked).put("gridZoom", gridZoom).put("autoReconnect", autoReconnect).put("fps", fps).put("cleanGrid", cleanGrid).put("gridPick", JSONArray(gridPick)))
    }

    companion object {
        fun fromJson(o: JSONObject): AppState {
            val s = AppState()
            val gs = o.optJSONArray("groups") ?: JSONArray()
            for (i in 0 until gs.length()) {
                val g = gs.getJSONObject(i)
                s.groups.add(Group(g.getString("id"), g.optString("name", "Grupo"), g.optString("color", COLORS[0]), g.optBoolean("collapsed")))
            }
            val accs = o.optJSONArray("accounts") ?: JSONArray()
            for (i in 0 until accs.length()) {
                val a = accs.getJSONObject(i)
                val url = a.optString("url", DEFAULT_URL)
                if (!url.startsWith("http://") && !url.startsWith("https://")) continue
                s.accounts.add(
                    Account(
                        a.getString("id"), a.optString("name", "Conta"), url, a.optString("groupId"),
                        a.optString("color", COLORS[0]), a.optBoolean("suspended"),
                        a.optBoolean("desktopMode"), a.optInt("autoReloadMin", 0)
                    )
                )
            }
            o.optJSONObject("ui")?.let { u ->
                s.activeId = if (u.isNull("activeId")) null else u.optString("activeId")
                s.gridMode = u.optBoolean("gridMode")
                s.gridAll = u.optBoolean("gridAll")
                s.gridCols = u.optInt("gridCols", 0)
                s.keepAlive = u.optBoolean("keepAlive", true)
                s.batteryAsked = u.optBoolean("batteryAsked")
                s.gridZoom = u.optInt("gridZoom", 70).coerceIn(40, 100)
                s.autoReconnect = u.optBoolean("autoReconnect", true)
                s.fps = u.optInt("fps", 30).coerceIn(10, 60)
                s.cleanGrid = u.optBoolean("cleanGrid")
                u.optJSONArray("gridPick")?.let { arr -> for (i in 0 until arr.length()) s.gridPick.add(arr.optString(i)) }
                s.keepScreenOn = u.optBoolean("keepScreenOn")
                s.saveBattery = u.optBoolean("saveBattery")
            }
            s.normalize()
            return s
        }
    }
}

object Store {
    private const val PREFS = "multihunt"
    private const val KEY = "state"

    fun load(ctx: Context): AppState {
        val raw = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null)
        return try {
            if (raw == null) AppState().also { it.normalize() } else AppState.fromJson(JSONObject(raw))
        } catch (e: Exception) {
            AppState().also { it.normalize() }
        }
    }

    fun save(ctx: Context, s: AppState) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString(KEY, s.toJson().toString()).apply()
    }
}
