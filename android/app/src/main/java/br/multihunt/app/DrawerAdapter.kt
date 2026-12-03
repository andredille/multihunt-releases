package br.multihunt.app

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.TextView
import androidx.recyclerview.widget.ItemTouchHelper
import androidx.recyclerview.widget.RecyclerView

fun Context.dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

fun roundRect(color: Int, radius: Float, strokeColor: Int? = null, strokeWidth: Int = 0) =
    GradientDrawable().apply {
        setColor(color)
        cornerRadius = radius
        if (strokeColor != null) setStroke(strokeWidth, strokeColor)
    }

sealed class Row {
    class GroupRow(val group: Group, val count: Int) : Row()
    class AccountRow(val account: Account) : Row()
}

interface DrawerListener {
    fun onAccountClick(id: String)
    fun onAccountLongClick(id: String)
    fun onGroupClick(id: String)
    fun onGroupLongClick(id: String)
    fun onReordered()
}

/**
 * Lista da gaveta: cabeçalhos de grupo + contas. As contas podem ser
 * arrastadas (pelo "≡") para mudar a ordem ou trocar de grupo.
 */
class DrawerAdapter(
    private val ctx: Context,
    private val state: AppState,
    private val listener: DrawerListener
) : RecyclerView.Adapter<RecyclerView.ViewHolder>() {

    private val rows = mutableListOf<Row>()
    lateinit var touchHelper: ItemTouchHelper

    private val textColor = Color.parseColor("#E6E8EE")
    private val mutedColor = Color.parseColor("#8B91A1")
    private val activeBg = Color.parseColor("#252935")

    @SuppressLint("NotifyDataSetChanged")
    fun refresh() {
        rows.clear()
        for (g in state.groups) {
            val accs = state.accounts.filter { it.groupId == g.id }
            rows.add(Row.GroupRow(g, accs.size))
            if (!g.collapsed) accs.forEach { rows.add(Row.AccountRow(it)) }
        }
        notifyDataSetChanged()
    }

    override fun getItemCount() = rows.size
    override fun getItemViewType(position: Int) = if (rows[position] is Row.GroupRow) 0 else 1

    class GroupVH(val root: LinearLayout, val caret: TextView, val dot: View, val name: TextView, val count: TextView) :
        RecyclerView.ViewHolder(root)

    class AccountVH(val root: LinearLayout, val avatar: TextView, val name: TextView, val badges: TextView, val handle: TextView) :
        RecyclerView.ViewHolder(root)

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): RecyclerView.ViewHolder {
        val lp = RecyclerView.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        return if (viewType == 0) {
            val root = LinearLayout(ctx).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(ctx.dp(14), ctx.dp(12), ctx.dp(14), ctx.dp(6))
                layoutParams = lp
            }
            val caret = TextView(ctx).apply { setTextColor(mutedColor); textSize = 12f; setWidth(ctx.dp(16)) }
            val dot = View(ctx).apply { layoutParams = LinearLayout.LayoutParams(ctx.dp(8), ctx.dp(8)).apply { marginEnd = ctx.dp(8) } }
            val name = TextView(ctx).apply {
                setTextColor(mutedColor); textSize = 12f; setAllCaps(true); letterSpacing = 0.05f
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            }
            val count = TextView(ctx).apply { setTextColor(mutedColor); textSize = 12f }
            root.addView(caret); root.addView(dot); root.addView(name); root.addView(count)
            GroupVH(root, caret, dot, name, count)
        } else {
            val root = LinearLayout(ctx).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(ctx.dp(12), ctx.dp(8), ctx.dp(4), ctx.dp(8))
                layoutParams = RecyclerView.LayoutParams(lp).apply { setMargins(ctx.dp(6), 0, ctx.dp(6), 0) }
            }
            val avatar = TextView(ctx).apply {
                gravity = Gravity.CENTER; setTextColor(Color.parseColor("#111111")); typeface = Typeface.DEFAULT_BOLD
                layoutParams = LinearLayout.LayoutParams(ctx.dp(30), ctx.dp(30)).apply { marginEnd = ctx.dp(10) }
            }
            val name = TextView(ctx).apply {
                setTextColor(textColor); textSize = 15f; maxLines = 1
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            }
            val badges = TextView(ctx).apply { setTextColor(mutedColor); textSize = 12f; setPadding(ctx.dp(4), 0, ctx.dp(4), 0) }
            val handle = TextView(ctx).apply {
                text = "≡"; textSize = 22f; setTextColor(mutedColor); gravity = Gravity.CENTER
                layoutParams = LinearLayout.LayoutParams(ctx.dp(40), ctx.dp(36))
            }
            root.addView(avatar); root.addView(name); root.addView(badges); root.addView(handle)
            AccountVH(root, avatar, name, badges, handle)
        }
    }

    @SuppressLint("ClickableViewAccessibility")
    override fun onBindViewHolder(holder: RecyclerView.ViewHolder, position: Int) {
        when (val row = rows[position]) {
            is Row.GroupRow -> {
                val h = holder as GroupVH
                val g = row.group
                h.caret.text = if (g.collapsed) "▸" else "▾"
                h.dot.background = roundRect(Color.parseColor(g.color), ctx.dp(4).toFloat())
                h.name.text = g.name
                h.count.text = row.count.toString()
                h.root.setOnClickListener { listener.onGroupClick(g.id) }
                h.root.setOnLongClickListener { listener.onGroupLongClick(g.id); true }
            }
            is Row.AccountRow -> {
                val h = holder as AccountVH
                val a = row.account
                h.avatar.text = a.name.trim().take(1).uppercase()
                h.avatar.background = roundRect(Color.parseColor(a.color), ctx.dp(7).toFloat())
                h.name.text = a.name
                h.badges.text = listOfNotNull(
                    if (a.suspended) "⏸" else null,
                    if (a.desktopMode) "🖥" else null,
                    if (a.autoReloadMin > 0) "⟳${a.autoReloadMin}m" else null
                ).joinToString(" ")
                h.root.alpha = if (a.suspended) 0.55f else 1f
                h.root.background = if (a.id == state.activeId)
                    roundRect(activeBg, ctx.dp(8).toFloat(), Color.parseColor("#F0A63A"), ctx.dp(1))
                else null
                h.root.setOnClickListener { listener.onAccountClick(a.id) }
                h.root.setOnLongClickListener { listener.onAccountLongClick(a.id); true }
                h.handle.setOnTouchListener { _, ev ->
                    if (ev.actionMasked == MotionEvent.ACTION_DOWN) touchHelper.startDrag(h)
                    false
                }
            }
        }
    }

    /** Move uma linha durante o arrasto (apenas contas; nunca acima do primeiro grupo). */
    fun move(from: Int, to: Int): Boolean {
        if (to <= 0 || rows[from] !is Row.AccountRow) return false
        val r = rows.removeAt(from)
        rows.add(to, r)
        notifyItemMoved(from, to)
        return true
    }

    /** Ao soltar: cada conta passa a pertencer ao grupo cujo cabeçalho está acima dela. */
    fun commitOrder() {
        val visibleOrder = LinkedHashMap<String, MutableList<Account>>()
        var current: Group? = null
        for (r in rows) {
            when (r) {
                is Row.GroupRow -> { current = r.group; visibleOrder[r.group.id] = mutableListOf() }
                is Row.AccountRow -> current?.let { g -> r.account.groupId = g.id; visibleOrder[g.id]?.add(r.account) }
            }
        }
        val newList = mutableListOf<Account>()
        for (g in state.groups) {
            if (g.collapsed) newList.addAll(state.accounts.filter { it.groupId == g.id && newList.none { n -> n.id == it.id } })
            else newList.addAll(visibleOrder[g.id] ?: emptyList())
        }
        // segurança: nada pode se perder
        state.accounts.filter { a -> newList.none { it.id == a.id } }.forEach { newList.add(it) }
        state.accounts.clear()
        state.accounts.addAll(newList)
        listener.onReordered()
    }

    fun attach(recycler: RecyclerView) {
        touchHelper = ItemTouchHelper(object : ItemTouchHelper.SimpleCallback(ItemTouchHelper.UP or ItemTouchHelper.DOWN, 0) {
            override fun isLongPressDragEnabled() = false
            override fun onMove(rv: RecyclerView, vh: RecyclerView.ViewHolder, target: RecyclerView.ViewHolder): Boolean =
                move(vh.bindingAdapterPosition, target.bindingAdapterPosition)

            override fun onSwiped(viewHolder: RecyclerView.ViewHolder, direction: Int) {}

            override fun clearView(rv: RecyclerView, vh: RecyclerView.ViewHolder) {
                super.clearView(rv, vh)
                rv.post { commitOrder() }
            }
        })
        touchHelper.attachToRecyclerView(recycler)
        recycler.adapter = this
    }
}
