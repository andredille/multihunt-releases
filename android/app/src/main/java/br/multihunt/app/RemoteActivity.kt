package br.multihunt.app

import android.graphics.Color
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewAssetLoader
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import org.json.JSONObject

/** Visualizador remoto isolado das WebViews das contas do jogo. */
class RemoteActivity : AppCompatActivity() {
    private var web: WebView? = null
    private val qrScanner = registerForActivityResult(ScanContract()) { result ->
        val code = result.contents ?: return@registerForActivityResult
        if (!Regex("^multihunt-[0-9a-fA-F]{32}:[0-9a-fA-F]{48}$").matches(code)) {
            Toast.makeText(this, "Este QR Code não é do MultiHunt Remoto.", Toast.LENGTH_SHORT).show()
            return@registerForActivityResult
        }
        web?.evaluateJavascript("window.multihuntRemoteScannedCode(${JSONObject.quote(code)})", null)
    }
    private val licenseListener: () -> Unit = {
        if (License.status != License.Status.IN) runOnUiThread { finish() }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (License.status != License.Status.IN) {
            Toast.makeText(this, "Entre na sua conta MultiHunt primeiro.", Toast.LENGTH_SHORT).show()
            finish()
            return
        }
        title = "MultiHunt Remoto"
        WindowCompat.setDecorFitsSystemWindows(window, false)
        License.onChange(licenseListener)
        val loader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.rgb(19, 21, 27))
        }
        ViewCompat.setOnApplyWindowInsetsListener(root) { view: View, insets: WindowInsetsCompat ->
            val status = insets.getInsets(WindowInsetsCompat.Type.statusBars() or WindowInsetsCompat.Type.displayCutout())
            val navigation = insets.getInsets(WindowInsetsCompat.Type.navigationBars())
            view.setPadding(0, status.top, 0, navigation.bottom)
            insets
        }
        val close = Button(this).apply {
            text = "← Fechar remoto"
            setOnClickListener { finish() }
        }
        val actions = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        actions.addView(close, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        actions.addView(Button(this).apply {
            text = "📷 Ler QR Code"
            setOnClickListener {
                qrScanner.launch(ScanOptions().apply {
                    setDesiredBarcodeFormats(ScanOptions.QR_CODE)
                    setPrompt("Aponte para o QR Code no computador")
                    setBeepEnabled(false)
                    setOrientationLocked(false)
                })
            }
        }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        root.addView(actions, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        web = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            addJavascriptInterface(RemotePairStore(this@RemoteActivity), "MultiHuntRemoteStore")
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest): WebResourceResponse? =
                    loader.shouldInterceptRequest(request.url)
                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest): Boolean =
                    request.url.host != "appassets.androidplatform.net"
            }
            loadUrl("https://appassets.androidplatform.net/assets/remote/index.html")
        }
        root.addView(web, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        setContentView(root)
        ViewCompat.requestApplyInsets(root)
    }

    override fun onDestroy() {
        License.offChange(licenseListener)
        web?.loadUrl("about:blank")
        web?.destroy()
        web = null
        super.onDestroy()
    }
}
