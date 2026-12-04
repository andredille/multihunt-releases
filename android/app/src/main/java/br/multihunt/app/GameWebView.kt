package br.multihunt.app

import android.content.Context
import android.view.View
import android.webkit.WebView

/**
 * WebView que pode continuar "acordado" quando o app vai para segundo plano ou a tela apaga.
 *
 * Ao sair da tela o Android avisa o WebView que a janela sumiu; o navegador então trata a página
 * como escondida e congela os timers — o jogo perde a conexão. Com [keepAwake] o WebView continua
 * achando que está visível. A live pode estar ativa mesmo na cidade, então as contas abertas
 * ficam acordadas quando a economia de bateria está desligada.
 */
class GameWebView(ctx: Context) : WebView(ctx) {
    var keepAwake = true
        private set
    private var realWindow = View.VISIBLE
    private var realView = View.VISIBLE
    private var lastView: View? = null

    override fun onWindowVisibilityChanged(visibility: Int) {
        realWindow = visibility
        super.onWindowVisibilityChanged(if (keepAwake) View.VISIBLE else visibility)
    }

    override fun onVisibilityChanged(changedView: View, visibility: Int) {
        realView = visibility
        lastView = changedView
        super.onVisibilityChanged(changedView, if (keepAwake) View.VISIBLE else visibility)
    }

    /** Liga/desliga e já aplica (inclusive com o app em segundo plano). */
    fun setAwake(on: Boolean) {
        if (keepAwake == on) return
        keepAwake = on
        super.onWindowVisibilityChanged(if (on) View.VISIBLE else realWindow)
        lastView?.let { super.onVisibilityChanged(it, if (on) View.VISIBLE else realView) }
    }
}
