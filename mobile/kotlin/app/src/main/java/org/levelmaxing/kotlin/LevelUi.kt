package org.levelmaxing.kotlin

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.content.res.ColorStateList
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import kotlin.math.min
import kotlin.math.roundToInt

internal const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
internal const val WRAP = ViewGroup.LayoutParams.WRAP_CONTENT
internal const val decimalInput = InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_DECIMAL
internal fun color(hex: String): Int = Color.parseColor("#$hex")

internal class LevelUi(private val context: Context, private val dark: Boolean) {
    val canvas = color(if (dark) "101114" else "FFFFFF")
    val surface = color(if (dark) "1D1F28" else "F2F2F5")
    val text = color(if (dark) "F8F8FC" else "101114")
    val muted = color(if (dark) "B5B7C8" else "51545E")
    val border = color(if (dark) "373A47" else "DDDDE5")
    val inputBorder = color(if (dark) "7D8294" else "838593")
    val primary = color(if (dark) "A3B8FF" else "2448E8")
    val onPrimary = color(if (dark) "131C42" else "FFFFFF")
    val primarySoft = color(if (dark) "202E5C" else "D7E5FF")
    val accent = color("FFCF3A")
    val accentSoft = color(if (dark) "3F3211" else "FFF0B3")
    val successSoft = color(if (dark) "142E23" else "CDEFE0")
    val error = color(if (dark) "FFA099" else "A42723")

    fun dp(value: Int): Int = (value * context.resources.displayMetrics.density).roundToInt()

    fun shape(fill: Int, radius: Int, outline: Int? = null) = GradientDrawable().apply {
        setColor(fill)
        cornerRadius = dp(radius).toFloat()
        if (outline != null) setStroke(dp(1), outline)
    }

    fun column() = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }
    fun row() = LinearLayout(context).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }

    fun LinearLayout.add(view: View, gap: Int = 12) {
        val layout = (view.layoutParams as? LinearLayout.LayoutParams) ?: LinearLayout.LayoutParams(MATCH, WRAP)
        addView(view, layout.apply {
            if (childCount > 0) topMargin = dp(gap)
        })
    }

    fun text(value: String, size: Int = 15, ink: Int = text, bold: Boolean = false) = TextView(context).apply {
        this.text = value
        setTextColor(ink)
        textSize = size.toFloat()
        if (bold) typeface = Typeface.create("sans-serif-black", Typeface.NORMAL)
    }

    fun heading(value: String, size: Int = 22, ink: Int = text) = text(value, size, ink, true).apply {
        if (android.os.Build.VERSION.SDK_INT >= 28) isAccessibilityHeading = true
    }

    fun button(value: String, subtle: Boolean = false, yellow: Boolean = false, handler: () -> Unit) =
        clickable(value, if (subtle) canvas else if (yellow) accent else primary,
            if (subtle) text else if (yellow) color("101114") else onPrimary, 52, if (subtle) border else null, handler)

    fun pill(value: String, selected: Boolean = false, handler: () -> Unit) =
        clickable(value, if (selected) primary else surface, if (selected) onPrimary else text, 44, null, handler)
            .apply { isSelected = selected }

    private fun clickable(value: String, fill: Int, ink: Int, height: Int, outline: Int?, handler: () -> Unit) =
        Button(context).apply {
            text = value
            isAllCaps = false
            setTextColor(ink)
            textSize = 15f
            typeface = Typeface.create("sans-serif", Typeface.BOLD)
            minimumHeight = dp(height)
            minHeight = dp(height)
            setPadding(dp(13), dp(8), dp(13), dp(8))
            background = RippleDrawable(ColorStateList.valueOf(0x28000000), shape(fill, 28, outline), null)
            stateListAnimator = null
            setOnClickListener { handler() }
        }

    fun field(label: String, initial: String = "", type: Int = 1, max: Int = 120): Pair<View, EditText> {
        val control = EditText(context).apply {
            id = View.generateViewId()
            inputType = type
            setText(initial)
            setTextColor(this@LevelUi.text)
            textSize = 17f
            setPadding(0, 0, 0, 0)
            background = null
            minimumHeight = dp(44)
            filters = arrayOf(android.text.InputFilter.LengthFilter(max))
        }
        val field = column().apply {
            setPadding(dp(13), dp(6), dp(13), dp(5))
            background = shape(canvas, 18, inputBorder)
            add(text(label, 13, muted, true).apply { labelFor = control.id })
            add(control, 0)
        }
        control.setOnFocusChangeListener { _, focused -> field.background = shape(canvas, 18, if (focused) primary else inputBorder) }
        return field to control
    }

    fun card(parent: LinearLayout, fill: Int = surface, content: LinearLayout.() -> Unit) {
        val panel = column().apply {
            background = shape(fill, 26)
            setPadding(dp(17), dp(17), dp(17), dp(17))
            content()
        }
        parent.add(panel, 16)
    }

    fun scroll(content: LinearLayout): ScrollView = ScrollView(context).apply {
        clipToPadding = false
        isFillViewport = true
        val centering = FrameLayout(context)
        val available = context.resources.displayMetrics.widthPixels
        centering.addView(content, FrameLayout.LayoutParams(min(available, dp(680)), WRAP, Gravity.TOP or Gravity.CENTER_HORIZONTAL))
        content.setPadding(dp(20), dp(16), dp(20), dp(40))
        addView(centering, FrameLayout.LayoutParams(MATCH, WRAP))
    }

    fun mascot(size: Int, yellow: Boolean = false) = object : View(context) {
        private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        init {
            importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
            layoutParams = LinearLayout.LayoutParams(dp(size), dp(size))
        }
        override fun onDraw(canvas: Canvas) {
            super.onDraw(canvas)
            val s = min(width, height).toFloat()
            paint.color = color(if (yellow) "FFCF3A" else "2448E8")
            canvas.drawRoundRect(0f, s * .03f, s, s * .97f, s * .44f, s * .44f, paint)
            paint.color = Color.WHITE
            canvas.save()
            canvas.rotate(-7f, s / 2f, s * .25f)
            canvas.drawRoundRect(s * .045f, s * .18f, s * .955f, s * .28f, s * .03f, s * .03f, paint)
            canvas.restore()
            for (x in listOf(.34f, .66f)) {
                paint.color = Color.WHITE
                canvas.drawCircle(s * x, s * .49f, s * .125f, paint)
                paint.color = color("101114")
                canvas.drawCircle(s * (x + .038f), s * .49f, s * .06f, paint)
            }
            canvas.drawRoundRect(s * .4f, s * .72f, s * .6f, s * .815f, s * .05f, s * .05f, paint)
        }
    }
}
