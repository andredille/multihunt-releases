package br.multihunt.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.net.Uri
import android.provider.Settings
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.PopupMenu
import android.widget.Spinner
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.GravityCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.drawerlayout.widget.DrawerLayout
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import androidx.webkit.ProfileStore
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.sqrt
import java.util.concurrent.ConcurrentHashMap

class MainActivity : AppCompatActivity(), DrawerListener, ToolsPanel.Host {

    private lateinit var state: AppState
    private lateinit var drawer: DrawerLayout
    private lateinit var views: FrameLayout
    private lateinit var chips: LinearLayout
    private lateinit var titleView: TextView
    private lateinit var btnMode: Button
    private lateinit var emptyView: View
    private lateinit var adapter: DrawerAdapter

    private val handler = Handler(Looper.getMainLooper())
    private var profilesSupported = false
    private var started = false
    private var lastPlan: Plan? = null
    private var tools: ToolsPanel? = null
    private var autoHuntActive = false
    private var gameRenderingForeground = true
    private lateinit var toolsHost: FrameLayout
    private lateinit var btnTools: Button
    private val heads = HashMap<String, String>()
    private val licenseListener: () -> Unit = { onLicense() }
    private val rareDropSync = RareDropSync { panes.values.mapNotNull { it.web } }

    /** Um "painel" por conta: cabeçalho (visível na grade) + WebView. */
    private inner class Pane(val accountId: String) {
        val root = LinearLayout(this@MainActivity).apply { orientation = LinearLayout.VERTICAL }
        val header = TextView(this@MainActivity)
        val bar = LinearLayout(this@MainActivity).apply { orientation = LinearLayout.HORIZONTAL; visibility = View.GONE }
        val cmd = TextView(this@MainActivity) // botão da tela limpa: 2 toques mostram/escondem os comandos do jogo
        var lastCmdTap = 0L
        var web: WebView? = null
        var reloadTask: Runnable? = null
        var clean: Boolean? = null // tela limpa aplicada (null = ainda não aplicada nesta página)
    }

    private val panes = LinkedHashMap<String, Pane>()
    private val readyPages = ConcurrentHashMap<String, String>()
    private val hunteraPopups = mutableMapOf<String, WebView>()

    private val cText = Color.parseColor("#E6E8EE")
    private val cMuted = Color.parseColor("#8B91A1")
    private val cPanel = Color.parseColor("#1C1F27")
    private val cPanel2 = Color.parseColor("#252935")
    private val cLine = Color.parseColor("#2F3442")
    private val cAccent = Color.parseColor("#F0A63A")
    private val cBg = Color.parseColor("#14161C")

    // ------------------------------------------------------------------ ciclo de vida
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        drawer = findViewById(R.id.drawer)
        views = findViewById(R.id.views)
        chips = findViewById(R.id.chips)
        titleView = findViewById(R.id.title)
        btnMode = findViewById(R.id.btnMode)
        emptyView = findViewById(R.id.empty)
        titleView.maxLines = 1
        titleView.ellipsize = android.text.TextUtils.TruncateAt.END

        state = Store.load(this)
        profilesSupported = WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)

        val list = findViewById<RecyclerView>(R.id.list)
        list.layoutManager = LinearLayoutManager(this)
        adapter = DrawerAdapter(this, state, this)
        adapter.attach(list)

        findViewById<Button>(R.id.btnMenu).setOnClickListener { drawer.openDrawer(GravityCompat.START) }
        titleView.setOnClickListener { drawer.openDrawer(GravityCompat.START) }
        findViewById<Button>(R.id.btnReload).setOnClickListener { panes[state.activeId]?.web?.reload() }
        btnMode.setOnClickListener { setGrid(!state.gridMode) }
        findViewById<Button>(R.id.btnMore).setOnClickListener { showMoreMenu(it) }
        findViewById<Button>(R.id.btnAddAccount).setOnClickListener { accountDialog(null, null) }
        findViewById<Button>(R.id.btnEmptyAdd).setOnClickListener { accountDialog(null, null) }
        findViewById<Button>(R.id.btnAddGroup).setOnClickListener { groupDialog(null) }

        views.addOnLayoutChangeListener { _, l, t, r, b, oldL, oldT, oldR, oldB ->
            // só a altura mudou e o teclado está aberto: não mexe nos jogos (senão o campo de texto perde o foco)
            val imeOpen = ViewCompat.getRootWindowInsets(views)?.isVisible(WindowInsetsCompat.Type.ime()) == true
            if (r - l != oldR - oldL || (b - t != oldB - oldT && !imeOpen)) views.post { applyLayout() }
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val web = panes[state.activeId]?.web
                val t = tools
                if (t != null && toolsHost.visibility == View.VISIBLE) {
                    t.back { closedDialog -> if (!closedDialog) showTools(false) }
                    return
                }
                when {
                    drawer.isDrawerOpen(GravityCompat.START) -> drawer.closeDrawer(GravityCompat.START)
                    state.gridMode -> setGrid(false)
                    web != null && web.canGoBack() -> web.goBack()
                    else -> moveTaskToBack(true) // não fecha: os jogos continuam abertos
                }
            }
        })

        if (profilesSupported) cleanupOrphanProfiles()
        else AlertDialog.Builder(this)
            .setTitle("Atualize o Android System WebView")
            .setMessage(
                "Seu aparelho ainda não suporta perfis separados no WebView, então todas as contas " +
                    "dividiriam o mesmo login. Atualize \"Android System WebView\" (ou o Chrome) na Play Store " +
                    "e abra o app de novo."
            )
            .setPositiveButton("OK", null)
            .show()

        toolsHost = findViewById(R.id.toolsHost)
        btnTools = findViewById(R.id.btnTools)
        btnTools.setOnClickListener { showTools(toolsHost.visibility != View.VISIBLE) }

        License.init(this)
        License.onChange(licenseListener)
        Updater.appCtx = applicationContext
        Updater.start(this)
        Thread.setDefaultUncaughtExceptionHandler(crashHandler())

        if (License.status == License.Status.IN) startApp() else showGate(License.message)
        License.start()
        intent?.getStringExtra("account")?.let { handler.post { activate(it) } }
        intent?.getStringExtra("panel")?.let { p -> handler.postDelayed({ showTools(true, p) }, 1500) }
    }

    // ------------------------------------------------------------------ painéis (Contas, Caçada, Leilão, Alertas)
    private fun ensureTools(): ToolsPanel {
        tools?.let { return it }
        val t = ToolsPanel(this, this)
        toolsHost.addView(t.web, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        tools = t
        return t
    }

    private fun dropTools() {
        toolsHost.visibility = View.GONE
        tools?.destroy(); tools = null
        toolsHost.removeAllViews()
    }

    private fun showTools(show: Boolean, tab: String? = null) {
        if (!started) return
        if (show) {
            if (tab == "autohunt" && !License.plan.can("autohunt")) { upsellGold(); return }
            if (!License.plan.pro && tab != null && tab != "library") { upsellDialog("Os painéis de Contas, Caçada, Leilão e Alertas fazem parte dos planos Prata e Gold."); return }
            val t = ensureTools()
            val parent = toolsHost.parent as View
            toolsHost.layoutParams = (toolsHost.layoutParams as FrameLayout.LayoutParams).apply {
                height = (parent.height * 0.74).toInt().coerceAtLeast(dp(320))
            }
            toolsHost.visibility = View.VISIBLE
            t.open(if (License.plan.pro) tab else "library")
        } else {
            toolsHost.visibility = View.GONE
        }
        btnTools.setTextColor(if (show) cAccent else cText)
    }

    override fun gameWeb(id: String): WebView? = panes[id]?.web
    override fun hunteraPopup(id: String): WebView? = hunteraPopups[id]

    override fun stateJson(): String {
        val o = org.json.JSONObject()
        o.put("accounts", org.json.JSONArray().apply {
            state.accounts.forEach { a ->
                put(org.json.JSONObject().put("id", a.id).put("name", a.name).put("url", a.url).put("groupId", a.groupId)
                    .put("color", a.color).put("suspended", a.suspended || isLocked(a)))
            }
        })
        o.put("groups", org.json.JSONArray().apply {
            state.groups.forEach { g -> put(org.json.JSONObject().put("id", g.id).put("name", g.name).put("color", g.color)) }
        })
        o.put("activeId", state.activeId ?: org.json.JSONObject.NULL)
        o.put("grid", state.gridMode).put("gridAll", state.gridAll)
        o.put("open", org.json.JSONArray().apply { panes.values.filter { it.web != null }.forEach { put(it.accountId) } })
        o.put("pages", org.json.JSONObject().apply { readyPages.forEach { (id, url) -> put(id, url) } })
        val p = License.plan
        o.put("plan", org.json.JSONObject().put("plan", p.plan).put("planName", p.planName).put("maxAccounts", p.maxAccounts)
            .put("features", org.json.JSONArray().apply { p.features.forEach { put(it) } }))
        return o.toString()
    }

    override fun activateAccount(id: String) = activate(id)

    override fun setHead(id: String, full: String) {
        // no celular só cabe o essencial: nível e stamina
        val text = full.split(" · ").filter { it.startsWith("Lv") || it.startsWith("⏱") }.joinToString(" · ")
        if (heads[id] == text) return
        heads[id] = text
        state.account(id)?.let { updatePaneHeader(it) }
        if (id == state.activeId) updateTitle()
    }

    override fun setBadge(n: Int) { btnTools.text = if (n > 0) "🧰$n" else "🧰" }
    override fun upsell(what: String) = upsellDialog(what)
    override fun upsellGold() = upsellDialog("Auto Hunt", gold = true)
    override fun panelChanged(open: Boolean) { if (!open && toolsHost.visibility == View.VISIBLE) showTools(false) }
    override fun reloadAccount(id: String) { panes[id]?.web?.reload() }
    override fun navigateAccount(id: String, url: String) {
        if (url == "https://huntera.com.br/characters") panes[id]?.web?.loadUrl(url)
    }
    override fun autoHuntActive(active: Boolean) {
        if (autoHuntActive == active) return
        autoHuntActive = active
        applySystemFlags()
    }
    override fun openAutoHuntPrompt() { showTools(true, "autohunt") }

    // ------------------------------------------------------------------ desempenho e memória
    private val hunting = HashMap<String, Boolean>()

    /** A live pode estar ativa na cidade; contas abertas ficam acordadas salvo economia de bateria. */
    override fun setAwake(id: String, hunting: Boolean) {
        this.hunting[id] = hunting
        (panes[id]?.web as? GameWebView)?.setAwake(!state.saveBattery)
    }

    private var manyWarned = false
    private fun warnManyAccounts() {
        val open = state.accounts.count { !it.suspended && !isLocked(it) }
        if (open <= 4 || manyWarned) return
        manyWarned = true
        AlertDialog.Builder(this)
            .setTitle("Muitas contas abertas")
            .setMessage("Há $open contas abertas no celular. Cada uma é um jogo rodando: com mais de 4, o celular pode ficar lento e esquentar.\n\nDica: pause (menu da conta → Pausar) as que não estão caçando — elas não ocupam memória e voltam com um toque.")
            .setPositiveButton("Entendi", null)
            .show()
    }

    /** Contas que o app pôs para dormir porque o Android avisou que faltava memória. */
    private val memSleep = HashSet<String>()

    private var memWarnAt = 0L

    /**
     * Antes o app fechava as contas paradas quando o Android avisava falta de memória, mas isso
     * desconectava o personagem (e alguns aparelhos, como Xiaomi, avisam toda hora). Agora nunca
     * fecha nada sozinho: só avisa, no máximo a cada 30 min, e só quando a falta é grave.
     */
    override fun onTrimMemory(level: Int) {
        super.onTrimMemory(level)
        if (!started) return
        @Suppress("DEPRECATION")
        if (level != TRIM_MEMORY_RUNNING_CRITICAL) return
        val now = System.currentTimeMillis()
        if (now - memWarnAt < 30 * 60_000L) return
        memWarnAt = now
        val open = panes.values.count { it.web != null }
        if (open < 3) return
        Toast.makeText(this, "Memória RAM do celular quase cheia ($open contas abertas). Se travar, pause uma conta que não está caçando.", Toast.LENGTH_LONG).show()
    }

    private fun memoryDialog() {
        val am = getSystemService(android.app.ActivityManager::class.java)
        val mi = android.app.ActivityManager.MemoryInfo().also { am.getMemoryInfo(it) }
        val gb = { b: Long -> String.format(java.util.Locale("pt", "BR"), "%.1f GB", b / 1073741824.0) }
        val app = runCatching { am.getProcessMemoryInfo(intArrayOf(android.os.Process.myPid()))[0].totalPss / 1024 }.getOrDefault(0)
        val open = panes.values.count { it.web != null }
        val awakeN = panes.values.count { (it.web as? GameWebView)?.keepAwake == true }
        AlertDialog.Builder(this)
            .setTitle("Memória do celular")
            .setMessage("Livre: ${gb(mi.availMem)} de ${gb(mi.totalMem)}${if (mi.lowMemory) " (pouca!)" else ""}\n" +
                "MultiHunt (app): ~$app MB + os jogos\n" +
                "Contas abertas: $open · acordadas em 2º plano: $awakeN" +
                (if (memSleep.isNotEmpty()) "\nDormindo por falta de memória: ${memSleep.size}" else "") +
                "\n\nCada conta e live aberta consome memória. Pausar uma conta interrompe o jogo e a live nela.")
            .setPositiveButton("OK", null)
            .show()
    }


    /** Abre as contas (só depois do login: sem conta MultiHunt nenhum jogo é carregado). */
    private fun startApp() {
        if (started) return
        started = true
        lastPlan = License.plan
        state.accounts.forEach { createPane(it) }
        applySystemFlags()
        refreshAll()
        if (License.plan.pro) ensureTools()
        handler.removeCallbacks(watchdog)
        handler.postDelayed(watchdog, 30_000)
        rareDropSync.start()
        askBatteryOnce()
        handler.postDelayed({ warnManyAccounts() }, 4000)
        handler.postDelayed({ if (started && !isFinishing) showTutorialOnce() }, 6000)
    }

    private fun stopApp() {
        if (!started) return
        started = false
        rareDropSync.stop()
        dropTools()
        panes.keys.toList().forEach { destroyPane(it) }
        KeepAliveService.stop(this)
        refreshAll()
    }

    private fun onLicense() {
        when (License.status) {
            License.Status.IN -> {
                if (!started) { startApp(); Updater.afterLogin(); return }
                val before = lastPlan
                lastPlan = License.plan
                if (before != null && (before.maxAccounts != License.plan.maxAccounts || before.plan != License.plan.plan)) {
                    // mudou o plano: reabre só as contas que mudaram de bloqueada para liberada (ou o contrário)
                    state.accounts.forEachIndexed { i, a ->
                        if ((i >= before.maxAccounts) != (i >= License.plan.maxAccounts)) rebuildPane(a.id)
                    }
                    if (state.gridMode && !License.plan.can("grid")) state.gridMode = false
                    if (License.plan.pro) ensureTools() else dropTools()
                    refreshAll()
                }
            }
            else -> { stopApp(); showGate(License.message) }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        intent.getStringExtra("account")?.let { if (toolsHost.visibility == View.VISIBLE) showTools(false); activate(it) }
        intent.getStringExtra("panel")?.let { showTools(true, it) }
    }

    override fun onStart() {
        super.onStart()
        gameRenderingForeground = true
        panes.keys.forEach { applyZoom(it) }
        if (started) handler.postDelayed({ checkBattery() }, 2500)
        Updater.foreground = this
        Updater.onForeground(this)
        tools?.background(false)
    }

    override fun onStop() {
        gameRenderingForeground = false
        panes.keys.forEach { applyZoom(it) }
        if (Updater.foreground === this) Updater.foreground = null
        tools?.background(true)
        flushCookies()
        super.onStop()
    }

    private fun crashHandler(): Thread.UncaughtExceptionHandler {
        val prev = Thread.getDefaultUncaughtExceptionHandler()
        return Thread.UncaughtExceptionHandler { t, e ->
            runCatching {
                getSharedPreferences("mh_crash", MODE_PRIVATE).edit()
                    .putString("last", (e.toString() + "\n" + e.stackTrace.take(8).joinToString("\n")).take(800)).commit()
            }
            prev?.uncaughtException(t, e)
        }
    }

    private fun sendLastCrash() {
        val p = getSharedPreferences("mh_crash", MODE_PRIVATE)
        val last = p.getString("last", null) ?: return
        p.edit().remove("last").apply()
        License.errorReport(last)
    }

    /**
     * Confere de novo (no máximo 1x a cada 12 h) se o app continua liberado da otimização de bateria:
     * sem isso o Android corta a internet do app com a tela apagada e o jogo cai.
     */
    private fun checkBattery() {
        if (!state.keepAlive || isFinishing) return
        val pm = getSystemService(PowerManager::class.java)
        if (pm.isIgnoringBatteryOptimizations(packageName)) return
        val p = getSharedPreferences("mh_misc", MODE_PRIVATE)
        if (System.currentTimeMillis() - p.getLong("batteryAskAt", 0) < 12 * 3600_000L) return
        p.edit().putLong("batteryAskAt", System.currentTimeMillis()).apply()
        val oem = Build.MANUFACTURER.lowercase()
        val tip = when {
            "xiaomi" in oem || "redmi" in oem || "poco" in oem -> "\n\nNo Xiaomi também: Configurações → Apps → MultiHunt → Economia de bateria → Sem restrições, e ative \"Início automático\"."
            "samsung" in oem -> "\n\nNo Samsung também:\n• Apps → MultiHunt → Bateria → Sem restrições\n• Assistência do aparelho e bateria → Bateria → Limites de uso em segundo plano → Apps que nunca suspendem → adicione o MultiHunt\n• Desative \"Suspender apps não usados\"."
            "motorola" in oem -> "\n\nNo Motorola também: Configurações → Apps → MultiHunt → Bateria do app → Sem restrições."
            else -> "\n\nSe o celular tiver \"Bateria do app\", escolha \"Sem restrições\" para o MultiHunt."
        }
        AlertDialog.Builder(this)
            .setTitle("O jogo pode cair em segundo plano")
            .setMessage("O MultiHunt ainda está na otimização de bateria do Android. Com a tela apagada, o Android corta a internet do app: a conta sai da caçada e os alertas param.$tip")
            .setNegativeButton("Agora não", null)
            .setPositiveButton("Liberar") { _, _ ->
                runCatching {
                    @SuppressLint("BatteryLife")
                    val i = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName"))
                    startActivity(i)
                }.onFailure {
                    runCatching { startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))) }
                }
            }
            .show()
    }

    /** Fora da otimização de bateria o Android não congela o app em segundo plano. */
    private fun askBatteryOnce() {
        if (state.batteryAsked || !state.keepAlive) return
        val pm = getSystemService(PowerManager::class.java)
        if (pm.isIgnoringBatteryOptimizations(packageName)) return
        state.batteryAsked = true; save()
        AlertDialog.Builder(this)
            .setTitle("Rodar em segundo plano")
            .setMessage("Para os jogos continuarem rodando com a tela desligada, permita que o MultiHunt ignore a otimização de bateria.\n\nO consumo fica baixo: as contas que não estão na tela não desenham nada.")
            .setNegativeButton("Agora não", null)
            .setPositiveButton("Permitir") { _, _ ->
                runCatching {
                    @SuppressLint("BatteryLife")
                    val i = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName"))
                    startActivity(i)
                }
            }
            .show()
    }

    // ------------------------------------------------------------------ conta MultiHunt (login)
    private fun showGate(message: String?) {
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(20), dp(8), dp(20), 0) }
        if (message != null) box.addView(TextView(this).apply { text = message; setTextColor(cAccent); setPadding(0, dp(8), 0, dp(4)) })
        box.addView(TextView(this).apply {
            text = "Entre com a sua conta do MultiHunt (a mesma do app do Windows e do site)."
            setTextColor(cMuted); textSize = 13f
        })
        box.addView(label("E-mail"))
        val email = input(License.email ?: "", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS); box.addView(email)
        box.addView(label("Senha"))
        val pass = input("", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD); box.addView(pass)
        val d = AlertDialog.Builder(this)
            .setTitle("MultiHunt")
            .setView(box)
            .setCancelable(false)
            .setPositiveButton("Entrar", null)
            .setNeutralButton("Criar conta", null)
            .setNegativeButton("Fechar") { _, _ -> finish() }
            .create()
        d.setOnShowListener {
            val ok = d.getButton(AlertDialog.BUTTON_POSITIVE)
            ok.setOnClickListener {
                val e = email.text.toString().trim(); val pw = pass.text.toString()
                if (e.isEmpty() || pw.isEmpty()) { Toast.makeText(this, "Preencha e-mail e senha.", Toast.LENGTH_SHORT).show(); return@setOnClickListener }
                ok.isEnabled = false; ok.text = "Entrando…"
                doLogin(e, pw, false) { done -> if (done) d.dismiss() else { ok.isEnabled = true; ok.text = "Entrar" } }
            }
            d.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener { signupDialog() }
        }
        d.show()
    }

    private fun doLogin(e: String, pw: String, takeover: Boolean, done: (Boolean) -> Unit) {
        License.login(e, pw, takeover) { r ->
            when {
                r.ok -> { done(true); sendLastCrash() }
                r.conflict != null -> {
                    done(false)
                    AlertDialog.Builder(this)
                        .setTitle("Conta aberta em outro aparelho")
                        .setMessage("Sua conta está aberta em ${r.conflict}. A conta só pode ficar aberta em um aparelho por vez. Entrar aqui fecha a outra sessão.")
                        .setNegativeButton("Cancelar", null)
                        .setPositiveButton("Entrar aqui") { _, _ -> doLogin(e, pw, true, done) }
                        .show()
                }
                else -> { done(false); Toast.makeText(this, r.error ?: "Não foi possível entrar.", Toast.LENGTH_LONG).show() }
            }
        }
    }

    private fun signupDialog() {
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(20), dp(8), dp(20), 0) }
        box.addView(label("Nome")); val name = input(""); box.addView(name)
        box.addView(label("E-mail")); val email = input("", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS); box.addView(email)
        box.addView(label("Senha (mínimo 8 caracteres)")); val pass = input("", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD); box.addView(pass)
        box.addView(TextView(this).apply { text = "Toda conta nova ganha 3 dias do plano Prata."; setTextColor(cMuted); textSize = 12f; setPadding(0, dp(10), 0, 0) })
        val d = AlertDialog.Builder(this).setTitle("Criar conta").setView(box)
            .setNegativeButton("Voltar", null).setPositiveButton("Criar", null).create()
        d.setOnShowListener {
            val ok = d.getButton(AlertDialog.BUTTON_POSITIVE)
            ok.setOnClickListener {
                ok.isEnabled = false
                License.signup(name.text.toString().trim(), email.text.toString().trim(), pass.text.toString()) { err, confirm ->
                    ok.isEnabled = true
                    if (err != null) { Toast.makeText(this, err, Toast.LENGTH_LONG).show(); return@signup }
                    d.dismiss()
                    AlertDialog.Builder(this).setTitle("Conta criada")
                        .setMessage(if (confirm) "Confirme o e-mail pelo link que enviamos e depois entre aqui." else "Pronto! Agora é só entrar.")
                        .setPositiveButton("OK", null).show()
                }
            }
        }
        d.show()
    }

    private fun accountInfoDialog() {
        val p = License.plan
        val until = p.until?.let { java.text.SimpleDateFormat("dd/MM/yyyy", java.util.Locale("pt", "BR")).format(java.util.Date(it)) }
        val msg = "Conta: ${License.email ?: "—"}\nPlano: ${p.planName}${if (p.trial) " (teste grátis)" else ""}\n" +
            "Contas de jogo: até ${p.maxAccounts}\n" + (if (until != null) "Válido até: $until\n" else "") +
            "Versão do app: ${BuildConfig.VERSION_NAME}"
        AlertDialog.Builder(this)
            .setTitle("Minha conta")
            .setMessage(msg)
            .setPositiveButton("OK", null)
            .setNeutralButton(if (p.pro) "Gerenciar no site" else "Ver planos") { _, _ -> openSite() }
            .setNegativeButton("Sair") { _, _ ->
                AlertDialog.Builder(this).setTitle("Sair da conta MultiHunt")
                    .setMessage("Os jogos são fechados até você entrar de novo. Os logins das contas do jogo continuam salvos.")
                    .setNegativeButton("Cancelar", null)
                    .setPositiveButton("Sair") { _, _ -> License.logout() }
                    .show()
            }
            .show()
    }

    private fun openSite(path: String = "") = runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(API.trimEnd('/') + path))) }

    private fun upsellDialog(what: String, gold: Boolean = false) {
        AlertDialog.Builder(this)
            .setTitle(if (gold) "Auto Hunt disponível no Gold" else "Planos Prata e Gold")
            .setMessage(if (gold)
                "$what está disponível no Gold.\n\nR$ 19,90/mês ou R$ 199,00/ano."
                else "$what\n\nO Prata libera até 10 contas (no celular recomendamos até 4), grade, alertas e Telegram — R$ 9,90/mês ou R$ 99,00/ano.")
            .setNegativeButton("Agora não", null)
            .setPositiveButton("Ver planos") { _, _ -> openSite(if (gold) "/conta?assinar=gold" else "/conta?assinar=1") }
            .show()
    }

    /** Convite: copia a mensagem com o link (para colar no WhatsApp) ou abre o compartilhar do Android. */
    private fun inviteDialog() {
        val wait = Toast.makeText(this, "Buscando o seu convite…", Toast.LENGTH_SHORT).also { it.show() }
        License.referrals { r ->
            wait.cancel()
            if (isFinishing) return@referrals
            val err = r.optString("error")
            if (err.isNotEmpty()) { AlertDialog.Builder(this).setTitle("Convidar amigos").setMessage(err).setPositiveButton("OK", null).show(); return@referrals }
            val msg = r.optString("message")
            val link = r.optString("link")
            val list = r.optJSONArray("list")
            val sb = StringBuilder()
            sb.append("Para cada amigo que criar a conta pelo seu link e assinar, você ganha ${r.optInt("days")} dias do plano Prata. O amigo ganha ${r.optInt("trialDays")} dias grátis de Prata.\n\n")
            sb.append("Seu link: ").append(link)
            if (list != null && list.length() > 0) {
                sb.append("\n\nSeus convidados:")
                for (i in 0 until list.length()) {
                    val x = list.getJSONObject(i)
                    sb.append("\n• ").append(x.optString("email")).append(" — ")
                        .append(if (x.optBoolean("rewarded")) "+${x.optInt("days")} dias" else "ainda não assinou")
                }
            }
            val copy = { text: String, label: String ->
                val cm = getSystemService(android.content.ClipboardManager::class.java)
                cm.setPrimaryClip(android.content.ClipData.newPlainText(label, text))
                Toast.makeText(this, if (label == "convite") "Convite copiado. Abra a conversa no WhatsApp e cole." else "Link copiado.", Toast.LENGTH_LONG).show()
            }
            AlertDialog.Builder(this)
                .setTitle("🎁 Convidar amigos")
                .setMessage(sb.toString())
                .setPositiveButton("Copiar convite") { _, _ -> copy(msg, "convite") }
                .setNeutralButton("Compartilhar…") { _, _ ->
                    val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, msg)
                    runCatching { startActivity(Intent.createChooser(send, "Enviar convite")) }
                }
                .setNegativeButton("Copiar link") { _, _ -> copy(link, "link") }
                .show()
        }
    }

    private fun telegramDialog() {
        if (!License.plan.pro) { upsellDialog("Os avisos no Telegram fazem parte dos planos Prata e Gold."); return }
        showTools(true, "alerts") // o cartão do Telegram fica no topo da central de alertas
    }

    private fun isLocked(a: Account): Boolean = state.accounts.indexOf(a) >= License.plan.maxAccounts

    override fun onPause() {
        super.onPause()
        save()
        // De propósito NÃO chamamos web.onPause()/pauseTimers(): o jogo deve continuar rodando.
    }

    override fun onDestroy() {
        rareDropSync.stop()
        License.offChange(licenseListener)
        tools?.destroy(); tools = null
        if (isFinishing) {
            panes.keys.toList().forEach { destroyPane(it) }
        }
        super.onDestroy()
    }

    private fun save() = Store.save(this, state)

    // ------------------------------------------------------------------ perfis / WebView
    private fun cleanupOrphanProfiles() {
        try {
            val store = ProfileStore.getInstance()
            val valid = state.accounts.map { it.profileName }.toSet()
            store.allProfileNames.filter { it.startsWith("acc_") && it !in valid }
                .forEach { runCatching { store.deleteProfile(it) } }
        } catch (_: Exception) {
        }
    }

    private fun cookieManagerFor(a: Account): CookieManager =
        if (profilesSupported) ProfileStore.getInstance().getOrCreateProfile(a.profileName).cookieManager
        else CookieManager.getInstance()

    @SuppressLint("SetJavaScriptEnabled")
    private fun createWebView(a: Account): WebView {
        val wv = GameWebView(this)
        if (state.saveBattery) wv.setAwake(false)
        val startJs = gameStartJs()
        val docStart = WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)
        if (docStart) runCatching { WebViewCompat.addDocumentStartJavaScript(wv, startJs, setOf("https://huntera.com.br", "https://*.huntera.com.br")) }
        wv.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false)
        // O perfil precisa ser definido logo após criar o WebView, antes de qualquer uso.
        if (profilesSupported) {
            ProfileStore.getInstance().getOrCreateProfile(a.profileName)
            WebViewCompat.setProfile(wv, a.profileName)
        }
        wv.setBackgroundColor(cBg)
        with(wv.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            loadWithOverviewMode = true
            useWideViewPort = true
            builtInZoomControls = true
            displayZoomControls = false
            mediaPlaybackRequiresUserGesture = false
            javaScriptCanOpenWindowsAutomatically = true
            // pop-ups (ex.: "Entrar com Google") abrem numa janela por cima do jogo, ligada a ele;
            // sem isso o login do Google substituía o jogo e a tela ficava preta no fim
            setSupportMultipleWindows(true)
            if (a.desktopMode) userAgentString = DESKTOP_UA
        }
        cookieManagerFor(a).apply {
            setAcceptCookie(true)
            setAcceptThirdPartyCookies(wv, true)
        }
        wv.webChromeClient = object : WebChromeClient() {
            override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, resultMsg: android.os.Message): Boolean =
                openPopup(a, view, resultMsg)
        }
        wv.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                readyPages.remove(a.id)
                tools?.pushState()
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val scheme = request.url.scheme ?: return true
                if (scheme == "http" || scheme == "https") return false
                runCatching { startActivity(Intent(Intent.ACTION_VIEW, request.url)) }
                return true
            }

            override fun onPageFinished(view: WebView, url: String?) {
                if (url != null) readyPages[a.id] = url
                tools?.pushState()
                if (state.activeId == a.id) updateTitle()
                if (!docStart) runCatching { view.evaluateJavascript(startJs, null) }
                applyZoom(a.id)
                panes[a.id]?.let { p -> val was = p.clean; p.clean = null; if (was == true) applyClean(a.id, true) } // página recarregou
            }

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                // O motor do navegador caiu: recria a aba em vez de fechar o app.
                handler.post { if (panes[a.id]?.web === view) rebuildPane(a.id) }
                return true
            }
        }
        wv.loadUrl(a.url)
        return wv
    }

    // ------------------------------------------------------------------ janelas pop-up do jogo
    /**
     * Janela aberta pelo jogo (window.open). Login do Google e páginas do próprio Huntera abrem aqui,
     * no mesmo perfil da conta e ligadas ao jogo (o Google devolve o login para a janela que abriu).
     * Outros links (Discord, Twitch…) vão para o navegador do celular.
     */
    private fun openPopup(a: Account, opener: WebView, resultMsg: android.os.Message): Boolean {
        val popup = WebView(this)
        if (profilesSupported) runCatching { WebViewCompat.setProfile(popup, a.profileName) }
        with(popup.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            javaScriptCanOpenWindowsAutomatically = true
            setSupportMultipleWindows(false)
            userAgentString = opener.settings.userAgentString
        }
        runCatching { cookieManagerFor(a).setAcceptThirdPartyCookies(popup, true) }
        popup.setBackgroundColor(Color.WHITE)
        var dialog: android.app.Dialog? = null
        var decided = false
        fun close() {
            if (hunteraPopups[a.id] === popup) hunteraPopups.remove(a.id)
            runCatching { dialog?.dismiss() }
            dialog = null
            handler.postDelayed({ runCatching { popup.destroy() } }, 300)
        }
        fun decide(url: Uri) {
            if (decided) return
            val host = url.host ?: return
            if (url.scheme != "http" && url.scheme != "https") return
            decided = true
            val inApp = host == "accounts.google.com" || host.endsWith(".google.com") || host.endsWith("gstatic.com") ||
                host == "huntera.com.br" || host.endsWith(".huntera.com.br")
            if (!inApp) {
                runCatching { startActivity(Intent(Intent.ACTION_VIEW, url)) }
                close()
                return
            }
            if (host == "huntera.com.br") hunteraPopups[a.id] = popup
            val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setBackgroundColor(cPanel) }
            val bar = LinearLayout(this).apply { gravity = Gravity.CENTER_VERTICAL; setPadding(dp(12), dp(4), dp(4), dp(4)) }
            bar.addView(TextView(this).apply { text = if (host.contains("google")) "Entrar com Google" else host; setTextColor(cText); textSize = 15f },
                LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            bar.addView(Button(this, null, android.R.attr.borderlessButtonStyle).apply { text = "✕"; setTextColor(cText); setOnClickListener { close() } })
            box.addView(bar)
            (popup.parent as? ViewGroup)?.removeView(popup)
            box.addView(popup, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
            dialog = android.app.Dialog(this, android.R.style.Theme_Black_NoTitleBar_Fullscreen).apply {
                setContentView(box)
                setOnCancelListener { close() }
                setOnKeyListener { _, code, ev ->
                    if (code == android.view.KeyEvent.KEYCODE_BACK && ev.action == android.view.KeyEvent.ACTION_UP) {
                        if (popup.canGoBack()) popup.goBack() else close(); true
                    } else false
                }
                show()
            }
        }
        popup.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val u = request.url
                if (u.scheme != "http" && u.scheme != "https") { runCatching { startActivity(Intent(Intent.ACTION_VIEW, u)) }; return true }
                if (!decided) decide(u)
                return false
            }
            override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                if (!decided && url != null && url != "about:blank") decide(Uri.parse(url))
            }
        }
        popup.webChromeClient = object : WebChromeClient() {
            override fun onCloseWindow(window: WebView) { close() } // o Google fecha a janela ao terminar o login
        }
        val transport = resultMsg.obj as? WebView.WebViewTransport ?: return false
        transport.webView = popup
        resultMsg.sendToTarget()
        // se em 15 s nada carregou (pop-up vazio), descarta
        handler.postDelayed({ if (!decided) close() }, 15_000)
        return true
    }

    private fun createPane(a: Account) {
        val p = Pane(a.id)
        p.header.apply {
            setPadding(dp(8), dp(2), dp(8), dp(2))
            textSize = 11f
            typeface = Typeface.DEFAULT_BOLD
            maxLines = 1
            setBackgroundColor(cPanel)
            setOnClickListener {
                if (state.activeId == a.id) setGrid(false) else activate(a.id)
            }
            setOnLongClickListener { onAccountLongClick(a.id); true }
        }
        p.cmd.apply {
            setPadding(dp(10), dp(3), dp(10), dp(3))
            textSize = 12f
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(Color.parseColor("#1A1206"))
            background = GradientDrawable().apply { setColor(cAccent); cornerRadius = dp(10).toFloat() }
            visibility = View.GONE
            setOnClickListener {
                val now = System.currentTimeMillis()
                if (now - p.lastCmdTap < 450) {
                    p.lastCmdTap = 0
                    if (!cleanOff.remove(a.id)) cleanOff.add(a.id)
                    applyLayout()
                } else {
                    p.lastCmdTap = now
                    Toast.makeText(this@MainActivity, "Toque 2 vezes", Toast.LENGTH_SHORT).show()
                }
            }
        }
        p.bar.setBackgroundColor(cPanel)
        p.bar.gravity = Gravity.CENTER_VERTICAL
        p.bar.addView(p.header, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        p.bar.addView(p.cmd, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { setMargins(dp(4), dp(2), dp(4), dp(2)) })
        p.root.addView(p.bar, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))

        if (a.id in memSleep) {
            val msg = TextView(this).apply {
                text = "💤  ${a.name}\n\nPosta para dormir porque faltou memória no celular.\nToque para abrir de novo."
                setTextColor(cMuted)
                gravity = Gravity.CENTER
                setBackgroundColor(cBg)
                setOnClickListener { memSleep.remove(a.id); rebuildPane(a.id) }
            }
            p.root.addView(msg, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        } else if (isLocked(a)) {
            val msg = TextView(this).apply {
                text = "🔒  ${a.name}\n\nSeu plano permite ${License.plan.maxAccounts} contas.\nToque para ver os planos."
                setTextColor(cMuted)
                gravity = Gravity.CENTER
                setBackgroundColor(cBg)
                setOnClickListener { upsellDialog("Seu plano permite ${License.plan.maxAccounts} contas abertas.") }
            }
            p.root.addView(msg, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        } else if (a.suspended) {
            val msg = TextView(this).apply {
                text = "⏸  Conta pausada (não usa memória)\n\nToque para retomar"
                setTextColor(cMuted)
                gravity = Gravity.CENTER
                setBackgroundColor(cBg)
                setOnClickListener { toggleSuspend(a.id) }
            }
            p.root.addView(msg, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        } else {
            val wv = createWebView(a)
            p.web = wv
            p.root.addView(wv, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
            if (a.autoReloadMin > 0) {
                val task = object : Runnable {
                    override fun run() {
                        p.web?.reload()
                        handler.postDelayed(this, a.autoReloadMin * 60_000L)
                    }
                }
                p.reloadTask = task
                handler.postDelayed(task, a.autoReloadMin * 60_000L)
            }
        }
        views.addView(p.root, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        panes[a.id] = p
        updatePaneHeader(a)
    }

    private fun destroyPane(id: String) {
        val p = panes.remove(id) ?: return
        readyPages.remove(id)
        heads.remove(id)
        p.reloadTask?.let { handler.removeCallbacks(it) }
        views.removeView(p.root)
        p.web?.let { wv ->
            (wv.parent as? ViewGroup)?.removeView(wv)
            wv.stopLoading()
            wv.destroy()
        }
        p.web = null
    }

    private fun rebuildPane(id: String) {
        destroyPane(id)
        state.account(id)?.let { createPane(it) }
        applyLayout()
        tools?.pushState()
    }

    private fun updatePaneHeader(a: Account) {
        val p = panes[a.id] ?: return
        val info = heads[a.id].orEmpty()
        p.header.text = "● " + a.name + (if (info.isNotEmpty()) " · $info" else "")
        p.header.setTextColor(Color.parseColor(a.color))
    }

    // ------------------------------------------------------------------ layout
    private fun gridAccounts(): List<Account> {
        if (state.gridPick.isNotEmpty()) {
            val pick = state.accounts.filter { it.id in state.gridPick }
            if (pick.isNotEmpty()) return pick
        }
        if (state.gridAll) return state.accounts
        val gid = state.active?.groupId ?: state.groups.first().id
        return state.accounts.filter { it.groupId == gid }
    }

    /**
     * Posiciona os painéis sem tirá-los do contêiner (assim o jogo não recarrega).
     * Abas: só a conta ativa aparece; as outras ficam "estacionadas" fora da tela, mas rodando.
     * Grade: as contas escolhidas dividem a tela.
     */
    private fun applyLayout() {
        val w = views.width
        val h = views.height
        emptyView.visibility = if (state.accounts.isEmpty()) View.VISIBLE else View.GONE
        if (w == 0 || h == 0) return

        val grid = state.gridMode
        val shown = if (grid) gridAccounts() else listOfNotNull(state.active)
        val n = max(1, shown.size)
        val cols = if (state.gridCols > 0) state.gridCols else ceil(sqrt(n.toDouble())).toInt()
        val rows = ceil(n / cols.toDouble()).toInt()
        val cw = w / cols
        val ch = h / rows
        val gap = if (grid) dp(2) else 0

        for (a in state.accounts) {
            val p = panes[a.id] ?: continue
            val idx = shown.indexOfFirst { it.id == a.id }
            val lp = p.root.layoutParams as FrameLayout.LayoutParams
            if (idx >= 0) {
                if (grid) {
                    lp.width = cw - gap * 2
                    lp.height = ch - gap * 2
                    lp.leftMargin = (idx % cols) * cw + gap
                    lp.topMargin = (idx / cols) * ch + gap
                } else {
                    lp.width = ViewGroup.LayoutParams.MATCH_PARENT
                    lp.height = ViewGroup.LayoutParams.MATCH_PARENT
                    lp.leftMargin = 0; lp.topMargin = 0
                }
                p.root.translationX = 0f
                p.root.visibility = View.VISIBLE
                p.bar.visibility = if (grid) View.VISIBLE else View.GONE
                val active = a.id == state.activeId
                p.root.setPadding(if (grid) dp(1) else 0, if (grid) dp(1) else 0, if (grid) dp(1) else 0, if (grid) dp(1) else 0)
                p.root.setBackgroundColor(if (grid && active) cAccent else cLine)
            } else {
                lp.width = w; lp.height = h; lp.leftMargin = 0; lp.topMargin = 0
                p.bar.visibility = View.GONE
                if (state.saveBattery) {
                    p.root.visibility = View.INVISIBLE
                } else {
                    // continua "visível" para o navegador (o jogo segue rodando), mas fora da tela
                    p.root.visibility = View.VISIBLE
                    p.root.translationX = (w + dp(100)).toFloat()
                }
            }
            p.root.layoutParams = lp
            val cleanHere = state.cleanGrid && grid && idx >= 0
            applyClean(a.id, cleanHere && a.id !in cleanOff)
            p.cmd.visibility = if (cleanHere) View.VISIBLE else View.GONE
            p.cmd.text = if (a.id in cleanOff) "🧹 Tela limpa" else "🎮 Comandos"
        }
        if (!grid) panes[state.activeId]?.root?.bringToFront()
        // na grade os nomes já aparecem no topo de cada tela: some a linha de contas
        (chips.parent as View).visibility = if (state.accounts.size > 1 && !grid) View.VISIBLE else View.GONE
        handler.removeCallbacks(zoomAll)
        handler.postDelayed(zoomAll, 300)
    }

    // ------------------------------------------------------------------ tela limpa (só o jogo)
    private var cleanJsCache: String? = null
    private val cleanOff = mutableSetOf<String>() // contas da grade em que a pessoa abriu os comandos
    private fun applyClean(id: String, on: Boolean) {
        val p = panes[id] ?: return
        val wv = p.web ?: return
        if (p.clean == on) return
        p.clean = on
        val js = cleanJsCache ?: assets.open("clean-view.js").bufferedReader().use { it.readText() }.also { cleanJsCache = it }
        runCatching { wv.evaluateJavascript("$js;window.__mhClean($on)", null) }
    }

    /** Escolher quais contas aparecem na grade (e quantas). */
    private fun gridPickDialog() {
        val accs = state.accounts.toList()
        if (accs.isEmpty()) return
        val names = accs.map { it.name }.toTypedArray()
        val checked = BooleanArray(accs.size) { state.gridPick.isEmpty() && gridAccounts().any { g -> g.id == accs[it].id } || accs[it].id in state.gridPick }
        AlertDialog.Builder(this)
            .setTitle("Contas na grade")
            .setMultiChoiceItems(names, checked) { _, i, v -> checked[i] = v }
            .setPositiveButton("Mostrar") { _, _ ->
                state.gridPick.clear()
                accs.forEachIndexed { i, a -> if (checked[i]) state.gridPick.add(a.id) }
                if (state.gridPick.isNotEmpty()) state.gridMode = true
                refreshAll(); save()
            }
            .setNeutralButton("Grupo/todas") { _, _ -> state.gridPick.clear(); refreshAll(); save() }
            .setNegativeButton("Cancelar", null)
            .show()
    }

    // ------------------------------------------------------------------ zoom na grade
    private val zoomAll = Runnable { panes.keys.forEach { applyZoom(it) } }

    private var startJsCache: String? = null
    private fun gameStartJs(): String = startJsCache ?: assets.open("game-start.js").bufferedReader().use { it.readText() }.also { startJsCache = it }

    /** Quadros por segundo do jogo: o escolhido sozinho na tela; 2/3 disso na grade. */
    private fun fpsFor(id: String): Int = when {
        !state.gridMode && id != state.activeId -> 1 // escondida atrás da conta em foco: continua caçando, quase sem desenhar
        state.gridMode && gridAccounts().none { it.id == id } -> 1
        !gameRenderingForeground -> 5 // mantém jogo e live ativos, mas reduz o desenho fora da tela
        zoomFor(id) < 100 -> (state.fps * 2 / 3).coerceAtLeast(10)
        else -> state.fps
    }

    private fun fpsDialog() {
        val opts = intArrayOf(15, 20, 30, 45, 60)
        AlertDialog.Builder(this)
            .setTitle("Quadros por segundo do jogo")
            .setSingleChoiceItems(opts.map { "$it" + when (it) { 30 -> " (padrão)"; 15 -> " (esquenta menos)"; 60 -> " (mais suave, esquenta)"; else -> "" } }.toTypedArray(),
                opts.indexOf(state.fps).coerceAtLeast(0)) { d, i -> state.fps = opts[i]; d.dismiss(); save(); zoomAll.run() }
            .setNegativeButton("Fechar", null)
            .show()
    }

    /** Quanto o jogo encolhe nesta tela: 100% sozinho, [AppState.gridZoom] na grade. */
    private fun zoomFor(id: String): Int {
        if (!state.gridMode) return 100
        val shown = gridAccounts()
        return if (shown.size > 1 && shown.any { it.id == id }) state.gridZoom else 100
    }

    /**
     * Diminui o jogo dizendo ao navegador que a tela é mais larga (como o zoom do navegador):
     * tudo fica menor e os toques continuam no lugar certo.
     */
    private fun applyZoom(id: String) {
        val p = panes[id] ?: return
        val wv = p.web ?: return
        val z = zoomFor(id)
        val cssW = (wv.width / resources.displayMetrics.density).toInt()
        val js = if (z >= 100 || cssW <= 0) ZOOM_RESET else ZOOM_SET.replace("__W__", (cssW * 100 / z).toString())
        runCatching { wv.evaluateJavascript(js + ";window.__mhFps=" + fpsFor(id), null) }
    }

    private fun zoomDialog() {
        val opts = intArrayOf(50, 60, 70, 80, 90, 100)
        AlertDialog.Builder(this)
            .setTitle("Tamanho do jogo na grade")
            .setSingleChoiceItems(opts.map { "$it%" + if (it == 70) " (padrão)" else "" }.toTypedArray(), opts.indexOf(state.gridZoom).coerceAtLeast(0)) { d, i ->
                state.gridZoom = opts[i]; d.dismiss(); save(); zoomAll.run()
            }
            .setNegativeButton("Fechar", null)
            .show()
    }

    // ------------------------------------------------------------------ conexão
    // ------------------------------------------------------------------ diagnóstico (vai para o painel de erros do admin)
    private fun diagContext(): String {
        val pm = getSystemService(PowerManager::class.java)
        return "fg=${Updater.foreground != null} screen=${pm.isInteractive} idle=${pm.isDeviceIdleMode} " +
            "saver=${pm.isPowerSaveMode} exempt=${pm.isIgnoringBatteryOptimizations(packageName)} keep=${state.keepAlive} " +
            "${Build.MANUFACTURER} ${Build.MODEL} A${Build.VERSION.RELEASE} app=${BuildConfig.VERSION_NAME}"
    }

    private fun diag(ev: String, detail: String) {
        val p = getSharedPreferences("mh_misc", MODE_PRIVATE)
        val day = System.currentTimeMillis() / 86_400_000L
        val n = if (p.getLong("diagDay", 0) == day) p.getInt("diagN", 0) else 0
        if (n >= 60) return
        p.edit().putLong("diagDay", day).putInt("diagN", n + 1).apply()
        License.errorReport("diag $ev $detail | ${diagContext()}")
    }

    private fun collectDiag() {
        for ((id, p) in panes) {
            val wv = p.web ?: continue
            val name = state.account(id)?.name ?: id
            runCatching {
                wv.evaluateJavascript("JSON.stringify((window.__mhDiag||[]).splice(0))") { r ->
                    val txt = runCatching { org.json.JSONArray("[$r]").optString(0) }.getOrNull() ?: return@evaluateJavascript
                    val arr = runCatching { org.json.JSONArray(txt) }.getOrNull() ?: return@evaluateJavascript
                    for (i in 0 until arr.length()) {
                        val o = arr.optJSONObject(i) ?: continue
                        val ev = o.optString("ev")
                        o.remove("ev")
                        diag(ev, "conta=${name.take(20)} $o")
                    }
                }
            }
        }
    }

    private fun flushCookies() {
        runCatching { CookieManager.getInstance().flush() }
        if (profilesSupported) state.accounts.forEach { a ->
            runCatching { ProfileStore.getInstance().getProfile(a.profileName)?.cookieManager?.flush() }
        }
    }

    private val lostSince = HashMap<String, Long>()

    /**
     * A cada 30 s confere se algum jogo mostra "perda de conexão": primeiro toca em "Reconectar"
     * (se existir); se continuar assim por 1 minuto, recarrega a conta (o login fica salvo).
     */
    private var lastWatch = 0L

    private val watchdog = object : Runnable {
        override fun run() {
            handler.postDelayed(this, 30_000)
            val now = android.os.SystemClock.elapsedRealtime()
            val gap = if (lastWatch == 0L) 0 else (now - lastWatch) / 1000
            lastWatch = now
            if (started && gap > 90) diag("app_sleep", "gapSec=$gap")
            if (started) collectDiag()
            if (!started || !state.autoReconnect) return
            for ((id, p) in panes) {
                val wv = p.web ?: continue
                runCatching {
                    wv.evaluateJavascript(LOST_JS) { r ->
                        if (r == "true") {
                            val since = lostSince.getOrPut(id) { System.currentTimeMillis() }
                            if (System.currentTimeMillis() - since > 55_000 && panes[id]?.web === wv) {
                                lostSince.remove(id); wv.reload()
                            }
                        } else lostSince.remove(id)
                    }
                }
            }
            flushCookies()
        }
    }

    private fun setGrid(on: Boolean) {
        if (on && !License.plan.can("grid")) { upsellDialog("Ver várias contas ao mesmo tempo (grade) faz parte dos planos Prata e Gold."); return }
        state.gridMode = on
        refreshAll()
        save()
    }

    private fun activate(id: String) {
        if (memSleep.remove(id)) handler.post { rebuildPane(id) }
        if (state.account(id) == null) return
        state.activeId = id
        refreshAll()
        drawer.closeDrawer(GravityCompat.START)
        save()
    }

    private fun refreshAll() {
        btnMode.text = if (state.gridMode) "Abas" else "Grade"
        adapter.refresh()
        renderChips()
        updateTitle()
        applyLayout()
        tools?.pushState()
    }

    private fun updateTitle() {
        val a = state.active
        val info = a?.let { heads[it.id] }.orEmpty()
        titleView.text = (a?.name ?: getString(R.string.app_name)) + (if (info.isNotEmpty()) "  ·  $info" else "")
        titleView.setTextColor(if (a != null) Color.parseColor(a.color) else cText)
    }

    private fun renderChips() {
        chips.removeAllViews()
        for (a in state.accounts) {
            val active = a.id == state.activeId
            val chip = TextView(this).apply {
                text = a.name
                textSize = 13f
                maxLines = 1
                setPadding(dp(12), dp(6), dp(12), dp(6))
                setTextColor(if (active) Color.parseColor("#111111") else cText)
                background = roundRect(if (active) Color.parseColor(a.color) else cPanel2, dp(14).toFloat(), Color.parseColor(a.color), dp(1))
                alpha = if (a.suspended) 0.5f else 1f
                setOnClickListener { activate(a.id) }
                setOnLongClickListener { onAccountLongClick(a.id); true }
            }
            chips.addView(chip, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginEnd = dp(6) })
        }
        (chips.parent as View).visibility = if (state.accounts.size > 1 && !state.gridMode) View.VISIBLE else View.GONE
    }

    private fun act(label: String, f: () -> Unit): Pair<String, () -> Unit> = label to f

    // ------------------------------------------------------------------ gaveta (DrawerListener)
    override fun onAccountClick(id: String) = activate(id)

    override fun onGroupClick(id: String) {
        state.group(id)?.let { it.collapsed = !it.collapsed }
        adapter.refresh(); save()
    }

    override fun onReordered() {
        refreshAll(); save()
    }

    override fun onAccountLongClick(id: String) {
        val a = state.account(id) ?: return
        val items = mutableListOf(
            act("Editar conta…") { accountDialog(a, null) },
            act("Duplicar (nova sessão vazia)") { duplicate(a) },
            act((if (a.suspended) "Retomar" else "Pausar (libera memória)")) { toggleSuspend(id) },
            act((if (a.desktopMode) "Usar versão celular do site" else "Usar versão desktop do site")) {
                a.desktopMode = !a.desktopMode; rebuildPane(id); refreshAll(); save()
            },
            act("Recarregar") { panes[id]?.web?.reload() },
            act("Voltar à página inicial") { panes[id]?.web?.loadUrl(a.url) },
            act("Mover para outro grupo…") { moveToGroupDialog(a) },
            act("Sair da conta (apagar login)") { logout(a) },
            act("Excluir conta") { deleteAccount(a) }
        )
        AlertDialog.Builder(this)
            .setTitle(a.name)
            .setItems(items.map { it.first }.toTypedArray()) { _, i -> items[i].second() }
            .show()
    }

    override fun onGroupLongClick(id: String) {
        val g = state.group(id) ?: return
        val idx = state.groups.indexOf(g)
        val items = mutableListOf(
            act("Ver este grupo em grade") {
                state.accounts.firstOrNull { it.groupId == id }?.let { state.activeId = it.id }
                state.gridAll = false
                drawer.closeDrawer(GravityCompat.START)
                setGrid(true)
            },
            act("Editar grupo…") { groupDialog(g) },
            act("Nova conta neste grupo…") { accountDialog(null, id) }
        )
        if (idx > 0) items.add(act("Mover grupo para cima") { swapGroups(idx, idx - 1) })
        if (idx < state.groups.size - 1) items.add(act("Mover grupo para baixo") { swapGroups(idx, idx + 1) })
        if (state.groups.size > 1) items.add(act("Excluir grupo") { deleteGroup(g) })
        AlertDialog.Builder(this)
            .setTitle(g.name)
            .setItems(items.map { it.first }.toTypedArray()) { _, i -> items[i].second() }
            .show()
    }

    private fun swapGroups(i: Int, j: Int) {
        val tmp = state.groups[i]; state.groups[i] = state.groups[j]; state.groups[j] = tmp
        state.normalize(); refreshAll(); save()
    }

    // ------------------------------------------------------------------ ações
    private fun duplicate(a: Account) {
        if (state.accounts.size >= License.plan.maxAccounts) { upsellDialog("Seu plano permite ${License.plan.maxAccounts} contas."); return }
        val copy = Account(newId(), a.name + " (2)", a.url, a.groupId, a.color, false, a.desktopMode, a.autoReloadMin)
        state.accounts.add(state.accounts.indexOf(a) + 1, copy)
        createPane(copy)
        activate(copy.id)
    }

    private fun toggleSuspend(id: String) {
        val a = state.account(id) ?: return
        a.suspended = !a.suspended
        rebuildPane(id); refreshAll(); save()
    }

    private fun logout(a: Account) {
        AlertDialog.Builder(this)
            .setTitle("Sair da conta")
            .setMessage("Isso apaga cookies e dados salvos de \"${a.name}\". Você terá que fazer login de novo. Não dá para desfazer.")
            .setNegativeButton("Cancelar", null)
            .setPositiveButton("Apagar login") { _, _ ->
                panes[a.id]?.web?.clearCache(true)
                if (profilesSupported) {
                    val profile = ProfileStore.getInstance().getOrCreateProfile(a.profileName)
                    profile.webStorage.deleteAllData()
                    profile.cookieManager.removeAllCookies { profile.cookieManager.flush(); rebuildPane(a.id) }
                } else {
                    CookieManager.getInstance().removeAllCookies { rebuildPane(a.id) }
                }
            }
            .show()
    }

    private fun deleteAccount(a: Account) {
        AlertDialog.Builder(this)
            .setTitle("Excluir conta")
            .setMessage("Excluir \"${a.name}\" do aplicativo e apagar o login salvo dela? Não dá para desfazer.\n(A conta no jogo continua existindo.)")
            .setNegativeButton("Cancelar", null)
            .setPositiveButton("Excluir") { _, _ ->
                val idx = state.accounts.indexOf(a)
                destroyPane(a.id)
                state.accounts.remove(a)
                if (state.activeId == a.id) state.activeId = (state.accounts.getOrNull(idx) ?: state.accounts.getOrNull(idx - 1))?.id
                if (profilesSupported) deleteProfileLater(a.profileName, 3)
                refreshAll(); save()
            }
            .show()
    }

    /** O perfil só pode ser apagado depois que o WebView dele foi destruído. */
    private fun deleteProfileLater(name: String, attempts: Int) {
        handler.postDelayed({
            val ok = runCatching { ProfileStore.getInstance().deleteProfile(name) }.getOrDefault(false)
            if (!ok && attempts > 1) deleteProfileLater(name, attempts - 1)
            // se ainda assim falhar, é apagado na próxima abertura do app (cleanupOrphanProfiles)
        }, 1500)
    }

    private fun deleteGroup(g: Group) {
        val target = state.groups.first { it.id != g.id }
        AlertDialog.Builder(this)
            .setTitle("Excluir grupo")
            .setMessage("Excluir o grupo \"${g.name}\"? As contas dele vão para \"${target.name}\" (nenhum login é apagado).")
            .setNegativeButton("Cancelar", null)
            .setPositiveButton("Excluir") { _, _ ->
                state.accounts.filter { it.groupId == g.id }.forEach { it.groupId = target.id }
                state.groups.remove(g)
                state.normalize(); refreshAll(); save()
            }
            .show()
    }

    private fun moveToGroupDialog(a: Account) {
        val others = state.groups.filter { it.id != a.groupId }
        if (others.isEmpty()) {
            Toast.makeText(this, "Crie outro grupo primeiro (+ Grupo).", Toast.LENGTH_SHORT).show(); return
        }
        AlertDialog.Builder(this)
            .setTitle("Mover \"${a.name}\" para")
            .setItems(others.map { it.name }.toTypedArray()) { _, i ->
                a.groupId = others[i].id
                state.normalize(); refreshAll(); save()
            }
            .show()
    }

    // ------------------------------------------------------------------ menu ⋮
    private fun showMoreMenu(anchor: View) {
        val m = PopupMenu(this, anchor)
        val menu = m.menu
        menu.add(0, 1, 0, "Nova conta")
        menu.add(0, 19, 0, "⚔ Auto Hunt")
        menu.add(0, 22, 0, "🖥 MultiHunt Remoto")
        menu.add(0, 2, 1, "Novo grupo")
        menu.add(0, 3, 2, "Grade mostra todas as contas").setCheckable(true).isChecked = state.gridAll
        menu.add(0, 17, 3, "Contas na grade…")
        menu.add(0, 18, 3, "Tela limpa na grade (só o jogo)").setCheckable(true).isChecked = state.cleanGrid
        menu.add(0, 4, 3, "Colunas da grade…")
        menu.add(0, 12, 3, "Tamanho do jogo na grade (${state.gridZoom}%)…")
        menu.add(0, 14, 3, "Quadros por segundo (${state.fps})…")
        menu.add(0, 15, 9, "Memória do celular…")
        menu.add(0, 13, 6, "Reconectar sozinho se cair").setCheckable(true).isChecked = state.autoReconnect
        menu.add(0, 5, 4, "Manter rodando em segundo plano").setCheckable(true).isChecked = state.keepAlive
        menu.add(0, 6, 5, "Tela sempre ligada").setCheckable(true).isChecked = state.keepScreenOn
        menu.add(0, 7, 6, "Economizar bateria (pausar contas escondidas)").setCheckable(true).isChecked = state.saveBattery
        menu.add(0, 8, 7, "Ajuda")
        menu.add(0, 20, 7, "Tutorial rápido")
        menu.add(0, 9, 8, "Minha conta (${License.plan.planName})")
        menu.add(0, 16, 9, "🎁 Convidar amigos")
        menu.add(0, 10, 9, "Avisos no Telegram")
        menu.add(0, 11, 10, "Procurar atualização")
        menu.add(0, 21, 10, "Novidades da versão")
        m.setOnMenuItemClickListener { item ->
            when (item.itemId) {
                1 -> accountDialog(null, null)
                19 -> showTools(true, "autohunt")
                22 -> startActivity(Intent(this, RemoteActivity::class.java))
                2 -> groupDialog(null)
                3 -> { state.gridAll = !state.gridAll; refreshAll(); save() }
                4 -> columnsDialog()
                5 -> { state.keepAlive = !state.keepAlive; applySystemFlags(); save() }
                6 -> { state.keepScreenOn = !state.keepScreenOn; applySystemFlags(); save() }
                7 -> {
                    state.saveBattery = !state.saveBattery
                    panes.values.forEach { p -> (p.web as? GameWebView)?.setAwake(!state.saveBattery) }
                    applyLayout(); save()
                }
                8 -> helpDialog()
                20 -> showTutorial(0)
                9 -> accountInfoDialog()
                10 -> telegramDialog()
                16 -> inviteDialog()
                17 -> gridPickDialog()
                18 -> { state.cleanGrid = !state.cleanGrid; applyLayout(); save() }
                11 -> Updater.check(this)
                21 -> showWhatsNew()
                12 -> zoomDialog()
                15 -> memoryDialog()
                14 -> fpsDialog()
                13 -> { state.autoReconnect = !state.autoReconnect; save() }
            }
            true
        }
        m.show()
    }

    private fun columnsDialog() {
        val opts = arrayOf("Automático", "1 coluna", "2 colunas", "3 colunas", "4 colunas")
        AlertDialog.Builder(this)
            .setTitle("Colunas da grade")
            .setSingleChoiceItems(opts, state.gridCols.coerceIn(0, 4)) { d, i ->
                state.gridCols = i; d.dismiss(); applyLayout(); save()
            }
            .show()
    }

    private fun helpDialog() {
        AlertDialog.Builder(this)
            .setTitle("Como usar")
            .setMessage(
                "• Cada conta tem login e cookies separados.\n" +
                    "• 🧰 abre os painéis: Contas (stamina, lista diária, bosses), Caçada, Leilão e Alertas.\n" +
                    "• ☰ abre a lista de grupos e contas. Arraste pelo ≡ para reorganizar ou trocar de grupo.\n" +
                    "• Toque longo numa conta ou grupo para mais opções.\n" +
                    "• \"Grade\" mostra várias contas ao mesmo tempo. Toque no nome de uma conta na grade para selecioná-la e de novo para ampliar.\n" +
                    "• Para o jogo continuar com a tela desligada, ative \"Manter rodando em segundo plano\" no menu ⋮ e tire o app da otimização de bateria do Android."
            )
            .setPositiveButton("OK", null)
            .show()
    }

    private fun showTutorialOnce() {
        val prefs = getSharedPreferences("mh_onboarding", MODE_PRIVATE)
        if (!prefs.getBoolean("tour_done", false)) showTutorial(0)
        else showWhatsNewOnce()
    }

    private fun showWhatsNewOnce() {
        val prefs = getSharedPreferences("mh_whats_new", MODE_PRIVATE)
        val version = BuildConfig.VERSION_NAME
        if (prefs.getString("shown_version", null) == version) return
        prefs.edit().putString("shown_version", version).apply()
        val updated = runCatching {
            val info = packageManager.getPackageInfo(packageName, 0)
            info.lastUpdateTime - info.firstInstallTime > 1000L
        }.getOrDefault(false)
        if (updated && !isFinishing) showWhatsNew()
    }

    private fun showWhatsNew() {
        val notes = runCatching {
            assets.open("whats-new.txt").bufferedReader().use { it.readText().trim().take(12000) }
        }.getOrDefault("")
        AlertDialog.Builder(this)
            .setTitle("Novidades · ${BuildConfig.VERSION_NAME}")
            .setMessage(notes.ifEmpty { "Correções e melhorias desta versão do MultiHunt." })
            .setPositiveButton("Entendi", null)
            .show()
    }

    private fun showTutorial(step: Int) {
        val steps = arrayOf(
            "Adicione uma conta do Huntera pelo botão +. Cada conta tem seu próprio login e seus dados ficam neste aparelho.",
            "Toque numa conta para abri-la. Use Grade para acompanhar várias contas e toque no nome de uma delas para ampliá-la.",
            "Abra os painéis de Contas, Caçada, Leilão e Alertas pelo botão 🧰. O Auto Hunt aparece para contas do plano Gold.",
            "No menu ⋮ você pode ativar a reconexão automática e manter as contas rodando em segundo plano. Confira as opções de bateria do Android."
        )
        val finish = {
            getSharedPreferences("mh_onboarding", MODE_PRIVATE).edit().putBoolean("tour_done", true).apply()
            handler.postDelayed({ if (!isFinishing) showWhatsNewOnce() }, 250)
        }
        AlertDialog.Builder(this)
            .setTitle("MultiHunt · ${step + 1} de ${steps.size}")
            .setMessage(steps[step])
            .setNegativeButton("Fechar tutorial") { _, _ -> finish() }
            .setPositiveButton(if (step == steps.lastIndex) "Começar" else "Próximo") { _, _ ->
                if (step == steps.lastIndex) finish() else showTutorial(step + 1)
            }
            .show()
    }

    private fun applySystemFlags() {
        if (state.keepScreenOn) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        if (state.keepAlive || autoHuntActive) {
            if (Build.VERSION.SDK_INT >= 33 &&
                ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
            ) {
                requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 10)
            }
            runCatching { KeepAliveService.start(this) }
        } else {
            KeepAliveService.stop(this)
        }
    }

    // ------------------------------------------------------------------ formulários
    private fun label(text: String) = TextView(this).apply {
        this.text = text
        setTextColor(cMuted)
        textSize = 12f
        setPadding(0, dp(12), 0, dp(2))
    }

    private fun input(value: String, type: Int = InputType.TYPE_CLASS_TEXT) = EditText(this).apply {
        setText(value)
        inputType = type
        setSingleLine()
    }

    /** Linha de cores para escolher; devolve uma função que lê a cor escolhida. */
    private fun colorRow(parent: LinearLayout, initial: String): () -> String {
        var selected = initial
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        val swatches = mutableListOf<View>()
        fun paint() = swatches.forEachIndexed { i, v ->
            v.background = roundRect(Color.parseColor(COLORS[i]), dp(6).toFloat(),
                if (COLORS[i] == selected) Color.WHITE else Color.TRANSPARENT, dp(2))
        }
        COLORS.forEach { c ->
            val v = View(this)
            v.setOnClickListener { selected = c; paint() }
            row.addView(v, LinearLayout.LayoutParams(dp(28), dp(28)).apply { marginEnd = dp(6) })
            swatches.add(v)
        }
        paint()
        parent.addView(row)
        return { selected }
    }

    private fun accountDialog(existing: Account?, groupId: String?) {
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(20), dp(8), dp(20), 0) }
        box.addView(label("Nome da conta"))
        val name = input(existing?.name ?: "Conta ${state.accounts.size + 1}"); box.addView(name)
        box.addView(label("Endereço do jogo"))
        val url = input(existing?.url ?: DEFAULT_URL, InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI); box.addView(url)
        box.addView(label("Grupo"))
        val spinner = Spinner(this)
        spinner.adapter = ArrayAdapter(this, android.R.layout.simple_spinner_dropdown_item, state.groups.map { it.name })
        val gid = existing?.groupId ?: groupId ?: state.active?.groupId ?: state.groups.first().id
        spinner.setSelection(max(0, state.groups.indexOfFirst { it.id == gid }))
        box.addView(spinner)
        box.addView(label("Recarregar sozinho a cada (minutos, 0 = nunca)"))
        val reload = input((existing?.autoReloadMin ?: 0).toString(), InputType.TYPE_CLASS_NUMBER); box.addView(reload)
        box.addView(label("Cor"))
        val color = colorRow(box, existing?.color ?: COLORS[state.accounts.size % COLORS.size])

        if (existing == null && state.accounts.size >= License.plan.maxAccounts) {
            upsellDialog("Seu plano permite ${License.plan.maxAccounts} contas."); return
        }
        AlertDialog.Builder(this)
            .setTitle(if (existing == null) "Nova conta" else "Editar conta")
            .setView(box)
            .setNegativeButton("Cancelar", null)
            .setPositiveButton(if (existing == null) "Criar" else "Salvar") { _, _ ->
                val u = normalizeUrl(url.text.toString())
                if (u == null) {
                    Toast.makeText(this, "Endereço inválido", Toast.LENGTH_SHORT).show(); return@setPositiveButton
                }
                val n = name.text.toString().trim().ifEmpty { "Conta" }.take(40)
                val g = state.groups[spinner.selectedItemPosition.coerceIn(0, state.groups.size - 1)].id
                val r = reload.text.toString().toIntOrNull()?.coerceIn(0, 1440) ?: 0
                if (existing == null) {
                    val a = Account(newId(), n, u, g, color())
                    a.autoReloadMin = r
                    state.accounts.add(a)
                    state.normalize()
                    createPane(a)
                    activate(a.id)
                } else {
                    val needsRebuild = existing.url != u || existing.autoReloadMin != r
                    existing.name = n; existing.url = u; existing.groupId = g
                    existing.color = color(); existing.autoReloadMin = r
                    state.normalize()
                    if (needsRebuild && !existing.suspended) rebuildPane(existing.id)
                    updatePaneHeader(existing)
                    refreshAll(); save()
                }
            }
            .show()
    }

    private fun groupDialog(existing: Group?) {
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(20), dp(8), dp(20), 0) }
        box.addView(label("Nome do grupo"))
        val name = input(existing?.name ?: "Grupo ${state.groups.size + 1}"); box.addView(name)
        box.addView(label("Cor"))
        val color = colorRow(box, existing?.color ?: COLORS[state.groups.size % COLORS.size])
        AlertDialog.Builder(this)
            .setTitle(if (existing == null) "Novo grupo" else "Editar grupo")
            .setView(box)
            .setNegativeButton("Cancelar", null)
            .setPositiveButton("Salvar") { _, _ ->
                val n = name.text.toString().trim().ifEmpty { "Grupo" }.take(30)
                if (existing == null) state.groups.add(Group(newId(), n, color()))
                else { existing.name = n; existing.color = color() }
                refreshAll(); save()
            }
            .show()
    }

    private fun normalizeUrl(raw: String): String? {
        var u = raw.trim()
        if (u.isEmpty()) return null
        if (!u.startsWith("http://", true) && !u.startsWith("https://", true)) u = "https://$u"
        return runCatching { java.net.URL(u).toString() }.getOrNull()
    }
}

private const val ZOOM_SET = "(function(){var m=document.querySelector('meta[name=viewport]');" +
    "if(!m){m=document.createElement('meta');m.name='viewport';(document.head||document.documentElement).appendChild(m)}" +
    "if(m.dataset.mhOrig==null)m.dataset.mhOrig=m.getAttribute('content')||'';" +
    "var c='width=__W__, user-scalable=no';if(m.content!==c)m.content=c})()"
private const val ZOOM_RESET = "(function(){var m=document.querySelector('meta[name=viewport]');" +
    "if(m&&m.dataset.mhOrig!=null){m.content=m.dataset.mhOrig||'width=device-width, initial-scale=1';delete m.dataset.mhOrig}})()"
private const val LOST_JS = "(function(){var b=document.body;if(!b)return false;var t=b.innerText.slice(0,20000);" +
    "if(!/perda de conex|conex[aã]o (foi )?perdida|desconectad|sem conex[aã]o|reconectando|connection lost|disconnected/i.test(t))return false;" +
    "var e=[].slice.call(document.querySelectorAll('button,a,[role=button]')).find(function(x){return /reconectar|tentar novamente|reconnect|retry/i.test(x.innerText||'')});" +
    "if(e)e.click();return true})()"
