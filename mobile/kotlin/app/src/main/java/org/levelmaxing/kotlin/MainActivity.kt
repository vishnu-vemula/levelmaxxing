package org.levelmaxing.kotlin

import android.app.Activity
import android.app.AlertDialog
import android.content.pm.ApplicationInfo
import android.content.res.Configuration
import android.os.Bundle
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.inputmethod.InputMethodManager
import android.widget.LinearLayout
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.concurrent.Executors

class MainActivity : Activity() {
    private val executor = Executors.newSingleThreadExecutor()
    internal lateinit var ui: LevelUi
        private set
    internal lateinit var body: LinearLayout
        private set
    private lateinit var frame: LinearLayout
    private var account: LocalAccount? = null
    private var state: JSONObject? = null
    private var opening = true
    private var busy = false
    private var message = ""
    private var route = "Today"
    private val stack = mutableListOf<String>()
    private var host = "127.0.0.1"
    private var day = LocalDate.now()
    private var onboarding: JSONObject? = null
    private var onboardingStep = 0
    private var activeProgram: String? = null
    private var editFood: JSONObject? = null
    private var localTokenField = ""
    internal var libraryPage: JSONObject? = null
    internal var guide: JSONObject? = null
    internal var archivePage: JSONObject? = null
    internal var archiveKind = "meals"
    internal var exportPage: JSONObject? = null
        set(value) { field = value; exportId = newId() }
    internal var exportId = newId()
    internal var exportKind: String? = null
    internal val workspaceStatus get() = state
    internal val today get() = LocalDate.now().toString()
    internal val selectedDay get() = day.toString()
    private val debug get() = (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val dark = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
        ui = LevelUi(this, dark)
        if (android.os.Build.VERSION.SDK_INT >= 30) window.setDecorFitsSystemWindows(false)
        window.statusBarColor = ui.canvas
        window.navigationBarColor = ui.canvas
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            val mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
            window.insetsController?.setSystemBarsAppearance(if (dark) 0 else mask, mask)
        }
        if (!debug) opening = false
        render()
        if (debug) openAccount()
    }

    override fun onDestroy() {
        super.onDestroy()
        executor.shutdownNow()
    }

    private fun openAccount() {
        val selectedHost = host
        submit("Account unavailable. Try again.", {
            val service = LocalAccount(EncryptedRecords(applicationContext), selectedHost)
            account = service
            service.open()
        })
    }

    private fun submit(error: String, operation: () -> JSONObject?, onSuccess: () -> Unit = {}) {
        if (busy) return
        busy = true
        message = ""
        currentFocus?.let { getSystemService(InputMethodManager::class.java).hideSoftInputFromWindow(it.windowToken, 0) }
        executor.execute {
            val result = runCatching { operation() }
            runOnUiThread {
                if (isDestroyed || isFinishing) return@runOnUiThread
                busy = false
                opening = false
                result.onSuccess { value ->
                    state = value?.takeUnless { it.optString("status") == "signed-out" }
                    if (state == null) resetNavigation() else onSuccess()
                }.onFailure {
                    message = error
                }
                render()
            }
        }
    }

    private fun resetNavigation() {
        stack.clear()
        route = "Today"
        day = LocalDate.now()
        onboarding = null
        activeProgram = null
        editFood = null
        localTokenField = ""
        libraryPage = null
        guide = null
        archivePage = null
        exportPage = null
        exportKind = null
    }

    internal fun current(section: String): JSONObject? = state?.optJSONObject("values")?.optJSONObject(section)

    internal fun read(action: (AccountViews) -> JSONObject, done: (JSONObject) -> Unit) {
        if (busy) return
        busy = true
        message = ""
        executor.execute {
            val result = runCatching { action(requireNotNull(account).views()) }
            runOnUiThread {
                if (isDestroyed || isFinishing) return@runOnUiThread
                busy = false
                result.onSuccess(done).onFailure { message = "Could not open these account records. Try again." }
                render()
            }
        }
    }

    internal fun moveArchive(kind: String, action: String, row: JSONObject) {
        submit("Could not start the archive move. Sync and try again.", {
            requireNotNull(account).moveHistory(kind, action, listOf(row))
        }, {
            archivePage = null
        })
    }

    internal fun save(section: String, input: JSONObject, then: () -> Unit = {}) {
        val expected = current(section)
        submit("Could not save. Review your entries and try again.", {
            requireNotNull(account).save(section, input, expected)
        }, then)
    }

    internal fun go(next: String, replace: Boolean = false) {
        if (busy) return
        if (!replace && route != next) stack.add(route)
        if (replace) stack.clear()
        route = next
        message = ""
        render()
    }

    @Deprecated("Legacy back callback for the native routes")
    override fun onBackPressed() {
        if (busy) return
        if (route == "Onboarding" && onboardingStep > 0) {
            onboardingStep--
            render()
        } else if (stack.isNotEmpty()) {
            route = stack.removeAt(stack.lastIndex)
            message = ""
            render()
        } else {
            super.onBackPressed()
        }
    }

    private fun render(): Unit = with(ui) {
        frame = column().apply { setBackgroundColor(canvas) }
        body = column().apply {
            isFocusableInTouchMode = true
            requestFocus()
        }
        val scroll = scroll(body)
        frame.addView(scroll, LinearLayout.LayoutParams(MATCH, 0, 1f))
        frame.setOnApplyWindowInsetsListener { view, insets ->
            if (android.os.Build.VERSION.SDK_INT >= 30) {
                val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
                val ime = insets.getInsets(WindowInsets.Type.ime())
                view.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, ime.bottom))
            } else {
                @Suppress("DEPRECATION")
                view.setPadding(insets.systemWindowInsetLeft, insets.systemWindowInsetTop,
                    insets.systemWindowInsetRight, insets.systemWindowInsetBottom)
            }
            insets
        }
        setContentView(frame)
        when {
            !debug -> {
                header("Connect Levelmaxing")
                notice("This build has no configured sign-in service.")
            }
            opening -> {
                brand()
                body.add(heading("Train.\nEat.\nLevel up.", 59), 16)
                card(body, primarySoft) { add(mascot(100)); add(text("Opening your account.", ink = muted)) }
            }
            state == null -> signInScreen()
            else -> {
                val profile = current("profile")
                if (profile?.optBoolean("onboarded") != true && route !in setOf("Settings", "More", "Onboarding")) {
                    route = "Onboarding"
                    onboardingStep = resumableStep(profile)
                }
                if (stack.isNotEmpty() && route != "Onboarding") body.add(pill("Back") { onBackPressed() })
                when (route) {
                    "Onboarding" -> profileScreen()
                    "Today" -> todayScreen()
                    "Add" -> addScreen()
                    "Food" -> diaryScreen()
                    "Log food" -> foodScreen()
                    "Check-in" -> checkInScreen()
                    "Train" -> trainingScreen()
                    "Workout" -> workoutScreen()
                    "Progress" -> progressScreen()
                    "Recipes" -> recipesScreen()
                    "Groceries" -> groceriesScreen()
                    "Coach" -> coachScreen()
                    "Library" -> libraryScreen()
                    "Guide" -> guideScreen()
                    "Archive" -> archiveScreen()
                    "Export" -> exportScreen()
                    "Settings" -> settingsScreen()
                    "More" -> moreScreen()
                }
                if (route != "Onboarding") navigation()
            }
        }
        if (message.isNotEmpty()) notice(message, failed = true)
        frame.requestApplyInsets()
    }

    internal fun header(title: String, detail: String? = null, yellow: Boolean = false) = with(ui) {
        val bar = row()
        val copy = column()
        if (detail != null) copy.add(text(detail, ink = muted, bold = true))
        copy.add(heading(title, 39).apply { letterSpacing = -.038f }, 3)
        bar.addView(copy, LinearLayout.LayoutParams(0, WRAP, 1f))
        bar.addView(mascot(56, yellow))
        body.add(bar, 16)
    }

    private fun brand() = with(ui) {
        body.add(row().apply {
            addView(mascot(34))
            addView(heading("Levelmaxing", 19), LinearLayout.LayoutParams(WRAP, WRAP).apply { marginStart = dp(8) })
        })
    }

    private fun notice(value: String, failed: Boolean = false) = with(ui) {
        body.add(text(value, ink = if (failed) error else muted).apply {
            accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
        })
    }

    private fun signInScreen() = with(ui) {
        brand()
        header("Welcome back.", yellow = true)
        card(body) {
            add(heading("Development account"))
            val (field, token) = field("Development token", localTokenField,
                InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD, 8192)
            add(field)
            add(button("Sign in") {
                val entered = token.text.toString()
                if (entered.isBlank() || busy) return@button
                localTokenField = ""
                token.text.clear()
                submit("Sign-in failed. Check the development token and API connection.", {
                    requireNotNull(account).signIn(entered)
                })
            }.apply { isEnabled = account != null && !busy })
        }
        if (account == null) body.add(button("Try again", subtle = true) { openAccount() })
    }

    private fun navigation() = with(ui) {
        val tabRow = row().apply {
            background = shape(color("101114"), 28)
            setPadding(dp(6), dp(6), dp(6), dp(6))
        }
        for ((tab, glyph) in listOf("Today" to "⌂", "Train" to "↗", "Add" to "+", "Food" to "◉", "Progress" to "↥")) {
            val selected = tab == when (route) {
                "Workout" -> "Train"
                "Log food", "Recipes", "Groceries" -> "Food"
                "Check-in" -> "Progress"
                else -> route
            }
            val control = pill(if (tab == "Add") glyph else "$glyph\n$tab", selected) { go(tab, true) }
            control.setTextColor(if (tab == "Add") color("101114") else color("FFFFFF"))
            control.background = shape(if (tab == "Add") accent else color(if (selected) "34363E" else "101114"), 22)
            control.contentDescription = tab
            tabRow.addView(control, LinearLayout.LayoutParams(0, WRAP, 1f))
        }
        frame.addView(tabRow, LinearLayout.LayoutParams(MATCH, WRAP).apply {
            marginStart = dp(12)
            marginEnd = dp(12)
            gravity = Gravity.CENTER_HORIZONTAL
        })
    }

    private fun profileScreen() = with(ui) {
        val original = current("profile")
        val draft = onboarding ?: (original?.copy() ?: emptyProfile()).also { onboarding = it }
        val titles = listOf("What are you working toward?", "What can you train with?", "Which muscles matter most?", "Set a starting target")
        header(titles[onboardingStep], "Step ${onboardingStep + 1} of 4", yellow = true)
        val progress = android.widget.ProgressBar(this@MainActivity, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = 4
            this.progress = onboardingStep + 1
            contentDescription = "Profile setup progress"
            progressTintList = android.content.res.ColorStateList.valueOf(primary)
        }
        body.add(progress)
        var field: android.widget.EditText? = null
        when (onboardingStep) {
            0 -> {
                val name = field("First name", draft.optString("name"))
                body.add(name.first)
                name.second.addTextChangedListener(onTextChange { draft.put("name", it) })
                val goals = listOf(
                    "Build muscle" to "Focus on gaining size and strength.",
                    "Lose fat" to "Track food and training as you work toward a leaner physique.",
                    "Recomposition" to "Focus on strength while monitoring changes in body weight.",
                    "Get stronger" to "Make progress on the lifts you care about.",
                )
                for ((index, goal) in goals.withIndex()) {
                    card(body, listOf(primarySoft, accentSoft, successSoft, surface)[index]) {
                        add(pill(goal.first, draft.optString("goal") == goal.first) {
                            draft.put("goal", goal.first)
                            render()
                        })
                        add(text(goal.second, ink = muted))
                    }
                }
                choices("Training experience", listOf("Beginner", "Intermediate", "Advanced"),
                    { it == draft.optString("experience") }) { draft.put("experience", it); render() }
            }
            1 -> {
                multiChoice("Available equipment", equipmentOptions, draft, "equipment")
                multiChoice("Training days", weekdays, draft, "weekdays")
                choices("Session length", listOf(30, 45, 60, 75, 90).map { "$it min" },
                    { it == "${draft.optInt("minutes")} min" }) { draft.put("minutes", it.substringBefore(' ').toInt()); render() }
            }
            2 -> {
                card(body, primarySoft) { add(text("Choose up to three muscle groups to prioritize. You can also skip this step.", ink = muted)) }
                multiChoice("Muscle groups", muscleOptions, draft, "muscles", 3)
            }
            3 -> {
                card(body, accentSoft) {
                    add(heading("Daily calories"))
                    add(text("You can log meals with or without a daily calorie target. You can change it later in Settings.", ink = muted))
                    val target = field("Daily calorie target (optional)",
                        draft.optInt("calories").takeIf { it > 0 }?.toString().orEmpty(), InputType.TYPE_CLASS_NUMBER, 5)
                    field = target.second
                    add(target.first)
                }
                card(body) {
                    add(heading("Your training setup"))
                    add(text("${draft.optString("goal")} · ${draft.optString("experience")} · ${draft.optInt("minutes")} min per session", ink = muted))
                    add(text(draft.strings("weekdays").joinToString(), ink = muted))
                }
            }
        }
        body.add(button(if (onboardingStep == 3) "Save profile" else "Continue") {
            val calories = field?.text?.toString()?.trim().orEmpty()
            val problem = profileError(draft, onboardingStep, calories)
            if (problem != null) {
                message = problem
                render()
                return@button
            }
            val step = onboardingStep
            if (step == 3) {
                draft.put("calories", calories.toIntOrNull() ?: JSONObject.NULL)
                draft.put("onboarded", true)
            }
            draft.put("name", draft.optString("name").trim())
            if (original?.optBoolean("onboarded") == true && step < 3) {
                onboardingStep++
                render()
            } else {
                val checkpoint = if (step == 3) draft else profileCheckpoint(original ?: emptyProfile(), draft, step)
                save("profile", checkpoint) {
                    if (state != null && step == 3) {
                        onboarding = null
                        stack.clear()
                        route = "Today"
                    } else {
                        onboardingStep = minOf(step + 1, 3)
                    }
                }
            }
        })
        if (onboardingStep > 0) body.add(button("Back", subtle = true) { onboardingStep--; render() })
        if (onboardingStep == 0 && original?.optBoolean("onboarded") == true) {
            body.add(button("Cancel", subtle = true) { onboarding = null; go("Settings", true) })
        }
    }

    private fun choices(title: String, options: List<String>, selected: (String) -> Boolean, choose: (String) -> Unit) = with(ui) {
        body.add(heading(title))
        for (line in options.chunked(3)) body.add(row().apply {
            for (option in line) {
                addView(pill(option, selected(option)) { choose(option) },
                    LinearLayout.LayoutParams(0, WRAP, 1f).apply { marginEnd = dp(4) })
            }
        }, 5)
    }

    private fun multiChoice(title: String, options: List<String>, draft: JSONObject, key: String, max: Int = options.size) {
        choices(title, options, { it in draft.strings(key) }) { choice ->
            val list = draft.strings(key).toMutableList()
            if (!list.remove(choice) && list.size < max) list.add(choice)
            draft.put(key, JSONArray(list))
            render()
        }
    }

    private fun todayScreen() = with(ui) {
        val name = current("profile")?.optString("name")?.substringBefore(' ').orEmpty()
        val training = current("training")
        val plan = training?.entries("programs")?.find { it.optString("id") == training.optString("activeProgramId") }
        val session = training?.optJSONObject("session")
        val completed = training?.entries("history")?.firstOrNull { instantDay(it.optString("finishedAt")) == today }
        val scheduled = plan?.entries("days")?.find { it.optInt("weekday", -1) == LocalDate.now().dayOfWeek.value % 7 }
        val workout = session ?: completed ?: scheduled
        header(if (name.isBlank()) "Today" else "Hey, $name", LocalDate.now().format(DateTimeFormatter.ofPattern("EEEE, MMMM d")))
        body.add(pill("Ask Max") { go("Coach") })
        body.add(heading(when {
            session != null -> "Pick up where you left off."
            completed != null -> "Session done."
            scheduled != null -> "${scheduled.optString("name")} is up."
            else -> "Make today count."
        }, 34), 16)
        body.add(heading(if (completed != null && session == null) "Now refuel." else "Let's move.", 34, primary), 0)
        card(body, primary) {
            add(text(if (session != null) "Workout in progress" else if (completed != null) "Completed today" else "Training", ink = onPrimary, bold = true))
            add(heading(workout?.optString("name") ?: plan?.optString("name") ?: "Your training program", 29, onPrimary))
            add(text(if (workout == null) "Choose or build a program to get started." else "${workout.entries("exercises").size} exercises", ink = onPrimary))
            add(button(if (session != null) "Resume workout" else "Open training", subtle = true) { go(if (session != null) "Workout" else "Train") })
        }
        card(body, accentSoft) {
            add(heading("Food today"))
            macroSummary(this, foodOn(today), current("profile")?.optInt("calories") ?: 0)
            add(button("Open food diary", subtle = true) { day = LocalDate.now(); go("Food") })
        }
        calendar()
        card(body, primarySoft) {
            add(heading("Daily check-in"))
            add(text("Review energy, hunger, and sleep", ink = muted))
            add(button("Check in", subtle = true) { go("Check-in") })
        }
        card(body, successSoft) {
            val entries = state?.optJSONObject("weight")?.entries("rows").orEmpty()
            val latest = entries.firstOrNull()
            val logged = entries.any { it.optString("measuredOn") == today }
            add(heading(if (logged) "Weigh-in logged" else "Weigh-in"))
            add(text(latest?.let { "${displayWeight(it.getInt("grams"))} · ${it.optString("measuredOn")}" }
                ?: "Start a weight history", ink = muted))
            add(button(if (logged) "Review" else "Log weight", subtle = true) { go("Progress") })
        }
        body.add(button("Account settings", subtle = true) { go("Settings") })
        body.add(button("Search food", subtle = true) { editFood = null; go("Log food") })
        body.add(button("Recipes", subtle = true) { go("Recipes") })
        body.add(button("Learn a lift", subtle = true) { openLibrary() })
        body.add(button("More tools", subtle = true) { go("More") })
    }

    private fun calendar() = with(ui) {
        card(body) {
            add(heading("Calendar"))
            add(text(day.format(DateTimeFormatter.ofPattern("MMMM yyyy")), bold = true))
            add(row().apply {
                addView(pill("Previous week") { day = day.minusWeeks(1); render() }, LinearLayout.LayoutParams(0, WRAP, 1f))
                addView(pill("Next week") { day = day.plusWeeks(1); render() }, LinearLayout.LayoutParams(0, WRAP, 1f))
            })
            val monday = day.minusDays(day.dayOfWeek.value.toLong() - 1)
            add(row().apply {
                for (offset in 0L..6L) {
                    val date = monday.plusDays(offset)
                    addView(pill(date.dayOfMonth.toString(), date == day) { day = date; go("Food") }.apply {
                        contentDescription = date.toString()
                        setPadding(0, dp(8), 0, dp(8))
                    }, LinearLayout.LayoutParams(0, WRAP, 1f))
                }
            })
        }
    }

    private fun addScreen() = with(ui) {
        header("Quick add", yellow = true)
        card(body, accentSoft) {
            add(heading("Food"))
            add(button("Log food", yellow = true) { editFood = null; go("Log food") })
            add(button("Open saved meals", subtle = true) { go("Recipes") })
        }
        card(body, primarySoft) {
            add(heading("Training"))
            add(button("Open training") { go("Train") })
        }
        card(body, successSoft) {
            add(heading("Progress"))
            add(button("Log weight") { go("Progress") })
            add(button("Check in or log activity", subtle = true) { go("Check-in") })
        }
        body.add(button("More tools and settings", subtle = true) { go("More") })
    }

    private fun settingsScreen() = with(ui) {
        header("Settings")
        card(body) {
            add(heading("Account"))
            add(text("Development account", ink = muted))
            add(button("Sign out", subtle = true) {
                submit("Sign-out did not finish. Try again.", {
                    requireNotNull(account).signOut()
                    null
                })
            })
        }
        val profile = current("profile")
        if (profile != null) card(body, primarySoft) {
            add(heading("Preferences"))
            add(button("Edit training profile", subtle = true) {
                onboarding = profile.copy()
                onboardingStep = 0
                go("Onboarding")
            })
            add(row().apply {
                for (unit in listOf("kg", "lb")) addView(pill(unit, profile.optString("units") == unit) {
                    save("profile", profile.copy().put("units", unit))
                }, LinearLayout.LayoutParams(0, WRAP, 1f))
            })
        }
        syncCard()
        body.add(button("Export data", subtle = true) { exportPage = null; exportKind = null; go("Export") })
    }

    private fun syncCard() = with(ui) {
        card(body) {
            add(heading("Sync"))
            val pending = state?.strings("pending").orEmpty()
            val conflicts = state?.strings("conflicts").orEmpty()
            val status = state?.optString("status").orEmpty()
            add(text(when {
                conflicts.isNotEmpty() -> "Review a sync conflict."
                status == "unavailable" -> "The sync response could not be verified."
                status == "offline" -> "Offline. Saved entries remain on this device."
                pending.isNotEmpty() -> "Changes are waiting to sync."
                else -> "Workspace up to date."
            }, ink = muted))
            add(button("Sync now") { submit("Sync is unavailable. Try again.", { requireNotNull(account).refresh() }) })
        }
    }

    private fun moreScreen() = with(ui) {
        header("More tools")
        body.add(button("Daily check-in", subtle = true) { go("Check-in") })
        body.add(button("Coach", subtle = true) { go("Coach") })
        body.add(button("Groceries", subtle = true) { go("Groceries") })
        body.add(button("Learning library", subtle = true) { openLibrary() })
        body.add(button("Account settings", subtle = true) { go("Settings") })
        syncCard()
        for (section in state?.strings("conflicts").orEmpty()) card(body, accentSoft) {
            add(heading(section.replaceFirstChar { it.uppercase() }))
            add(text("You have an edit on this device and a different saved account version.", ink = muted))
            for ((keep, label) in listOf(true to "Keep this device's version", false to "Use account version")) {
                add(button(label, subtle = true) {
                    confirm(label, "Apply this choice to the $section section?") {
                        submit("Could not resolve the conflict. Sync and try again.", { requireNotNull(account).resolve(section, keep) })
                    }
                })
            }
        }
    }

    private fun displayWeight(grams: Int): String {
        val unit = current("profile")?.optString("units", "kg") ?: "kg"
        return "${amount(grams / if (unit == "lb") 453.59237 else 1000.0)} $unit"
    }

    private fun progressScreen() = with(ui) {
        header("Progress")
        val weight = state?.optJSONObject("weight")
        val entries = weight?.entries("rows").orEmpty()
        val unit = current("profile")?.optString("units", "kg") ?: "kg"
        val ratio = if (unit == "lb") 453.59237 else 1000.0
        card(body, successSoft) {
            add(heading("Log weight"))
            val amount = field("Weight ($unit)", type = decimalInput, max = 10)
            val date = field("Date (YYYY-MM-DD)", today, max = 10)
            add(amount.first)
            add(date.first)
            add(button("Save weight") {
                val grams = number(amount.second.text.toString(), 0.0, 1000.0)
                    ?.let { kotlin.math.round(it * ratio).toInt() }
                val day = date.second.text.toString().trim()
                if (grams == null || grams !in 20_000..450_000 || !validDate(day) || day > today) {
                    amount.second.error = "Enter a supported weight and a date through today."
                    return@button
                }
                submit("Could not save the weight.", { requireNotNull(account).recordWeight(grams, day) })
            })
        }
        card(body) {
            add(heading("Weight history"))
            if (weight?.optBoolean("attention") == true) add(text("Weight sync needs attention. Your entries remain on this device.", ink = error))
            val pending = weight?.optInt("pending") ?: 0
            if (pending > 0) add(text("$pending pending weight ${if (pending == 1) "entry" else "entries"}", ink = muted))
            if (entries.isEmpty()) add(text("No weigh-ins yet.", ink = muted))
            for (entry in entries.take(50)) add(text("${entry.optString("measuredOn")} · ${displayWeight(entry.getInt("grams"))}"))
        }
        body.add(button("Daily check-in", subtle = true) { go("Check-in") })
        body.add(button("More tools", subtle = true) { go("More") })
    }

    internal fun confirm(title: String, detail: String, action: () -> Unit) {
        AlertDialog.Builder(this).setTitle(title).setMessage(detail)
            .setNegativeButton("Cancel", null).setPositiveButton("Confirm") { _, _ -> action() }.show()
    }

    private fun onTextChange(update: (String) -> Unit) = object : android.text.TextWatcher {
        override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
        override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) = update(s.toString())
        override fun afterTextChanged(s: android.text.Editable?) = Unit
    }

    private fun foodOn(date: String) = current("nutrition")?.entries("meals").orEmpty().filter { it.optString("date") == date }

    private fun macroSummary(panel: LinearLayout, foods: List<JSONObject>, target: Int) = with(ui) {
        val amounts = macroKeys.map { key -> foods.sumOf { it.getJSONObject("macros").getDouble(key) } }
        panel.add(heading("${amount(amounts[0])} kcal logged", 29))
        panel.add(text(if (target <= 0) "No daily calorie target set."
            else "${amount(kotlin.math.abs(target - amounts[0]))} kcal ${if (amounts[0] <= target) "left" else "over target"} · $target kcal target", ink = muted))
        panel.add(text("Protein ${amount(amounts[1])} g   Carbs ${amount(amounts[2])} g   Fat ${amount(amounts[3])} g", ink = muted))
    }

    private fun diaryScreen() = with(ui) {
        header("Food diary", day.format(DateTimeFormatter.ofPattern("EEEE, MMMM d, yyyy")), yellow = true)
        val foods = foodOn(day.toString())
        card(body, accentSoft) { macroSummary(this, foods, current("profile")?.optInt("calories") ?: 0) }
        body.add(button("Recipes", subtle = true) { go("Recipes") })
        body.add(button("Groceries", subtle = true) { go("Groceries") })
        body.add(button("Food archive", subtle = true) { openArchive("meals") })
        calendar()
        for (meal in mealNames) card(body) {
            add(heading(meal))
            val selected = foods.filter { it.optString("meal") == meal }
            if (selected.isEmpty()) add(text("Nothing logged.", ink = muted))
            for (food in selected) {
                add(button("${food.optString("name")} · ${amount(food.getJSONObject("macros").getDouble("calories"))} kcal", subtle = true) {
                    editFood = food
                    go("Log food")
                })
                add(button("Copy ${food.optString("name")}", subtle = true) { copyMeals(listOf(food)) })
            }
            if (selected.isNotEmpty()) add(button("Copy $meal", subtle = true) { copyMeals(selected) })
            add(button("Add food to $meal", subtle = true) { editFood = json("meal" to meal); go("Log food") })
        }
    }

    private fun foodScreen() = with(ui) {
        val selected = editFood
        val existing = selected?.takeIf { it.has("id") }
        val nutrition = current("nutrition") ?: emptyNutrition()
        header(if (existing == null) "Add food" else "Edit food", day.toString(), yellow = true)
        if (existing == null) card(body, primarySoft) {
            add(heading("Find food"))
            add(button("Search recent foods", subtle = true) {
                ask("Search recent foods", listOf(FormField("query", "Food name"))) { fields ->
                    val query = fields.getValue("query")
                    val recent = nutrition.entries("meals").asReversed().filter {
                        it.getString("name").contains(query, ignoreCase = true)
                    }.distinctBy { "${it.getString("name").lowercase()}|${it.getString("unit").lowercase()}" }.take(12)
                    if (recent.isEmpty()) {
                        message = "No matching foods in your diary."
                        render()
                    } else AlertDialog.Builder(this@MainActivity).setTitle("Recent foods")
                        .setItems(recent.map { it.getString("name") }.toTypedArray()) { _, index -> reuseFood(recent[index]) }
                        .setNegativeButton("Cancel", null).show()
                    true
                }
            })
            add(button("Enter package label", subtle = true) { enterPackageLabel(nutrition, selected?.optString("meal", "Snack") ?: "Snack", null) })
            add(button("Barcode", subtle = true) {
                ask("Package barcode", listOf(FormField("barcode", "Package barcode"))) { fields ->
                    val code = barcode(fields.getValue("barcode")) ?: return@ask false
                    val matched = nutrition.entries("meals").asReversed().firstOrNull {
                        val source = it.getString("source")
                        source.startsWith("Package label · ") && barcode(source.removePrefix("Package label · "))?.padStart(14, '0') == code.padStart(14, '0')
                    }
                    if (matched != null) reuseFood(matched)
                    else confirm("Barcode not in your diary", "Enter the package label to save this food.") {
                        enterPackageLabel(nutrition, selected?.optString("meal", "Snack") ?: "Snack", code)
                    }
                    true
                }
            })
        }
        val view = column()
        val name = field("Food name", selected?.optString("name").orEmpty())
        val quantity = field("Amount", selected?.optString("quantity") ?: "1", decimalInput)
        val unit = field("Unit", selected?.optString("unit") ?: "serving", max = 50)
        view.add(name.first)
        view.add(quantity.first)
        view.add(unit.first)
        val macroInputs = macroKeys.map { key ->
            val value = selected?.optJSONObject("macros")?.optString(key).orEmpty()
            field(key.replaceFirstChar { it.uppercase() }, value, decimalInput).also { view.add(it.first) }.second
        }
        var meal = selected?.optString("meal", "Snack") ?: "Snack"
        view.add(heading("Meal"))
        view.add(choiceRow(mealNames, meal) { meal = it })
        view.add(button(if (existing == null) "Log food" else "Save changes", yellow = true) {
            val macros = JSONObject()
            for ((index, key) in macroKeys.withIndex()) {
                val macro = number(macroInputs[index].text.toString(), 0.0, if (index == 0) 1_000_000.0 else 100_000.0)
                if (macro == null) {
                    macroInputs[index].error = "Enter a valid amount."
                    return@button
                }
                macros.put(key, macro)
            }
            val count = number(quantity.second.text.toString(), 0.000001, 1_000_000.0)
            val foodName = name.second.text.toString().trim()
            val foodUnit = unit.second.text.toString().trim()
            if (count == null || foodName.isEmpty() || foodUnit.isEmpty()) {
                name.second.error = "Enter a name, quantity and unit."
                return@button
            }
            val food = json("id" to (existing?.getString("id") ?: newId()), "name" to foodName,
                "date" to day.toString(), "meal" to meal, "quantity" to count, "unit" to foodUnit, "macros" to macros,
                "source" to (selected?.optString("source")?.takeIf { it.isNotBlank() } ?: "Manual entry"))
            save("nutrition", replaceItem(nutrition, "meals", food)) { returnToDiary() }
        })
        if (existing != null) view.add(button("Remove food", subtle = true) {
            confirm("Remove food", "Remove this entry from your diary?") {
                save("nutrition", removeItem(nutrition, "meals", existing.getString("id"))) { returnToDiary() }
            }
        })
        body.add(view)
    }

    private fun reuseFood(food: JSONObject) {
        editFood = food.copy().apply { remove("id"); put("meal", editFood?.optString("meal", "Snack") ?: "Snack") }
        render()
    }

    private fun enterPackageLabel(nutrition: JSONObject, meal: String, code: String?) {
        val fields = listOf(
            FormField("name", "Food name"), FormField("amount", "Amount eaten", "1", true),
            FormField("basis", "Label amount", "1", true), FormField("unit", "Unit", "serving"),
            FormField("energy", "Energy unit (kcal or kJ)", "kcal"),
        ) + macroKeys.map { FormField(it, it.replaceFirstChar(Char::uppercase), decimal = true) }
        ask("Enter package label", fields) { input ->
            val name = input.getValue("name")
            val unit = input.getValue("unit")
            val energy = input.getValue("energy").lowercase()
            val amount = number(input.getValue("amount"), .000001, 1_000_000.0) ?: return@ask false
            val basis = number(input.getValue("basis"), .000001, 1_000_000.0) ?: return@ask false
            if (name.isEmpty() || unit.length !in 1..50 || energy !in listOf("kcal", "kj")) return@ask false
            val macros = JSONObject()
            for (key in macroKeys) {
                val limit = if (key == "calories") 1_000_000.0 else 100_000.0
                val value = number(input.getValue(key), 0.0, limit) ?: return@ask false
                val scaled = (if (key == "calories" && energy == "kj") value / 4.184 else value) * (amount / basis)
                if (scaled > limit) return@ask false
                macros.put(key, scaled)
            }
            val next = json("id" to newId(), "name" to name, "date" to selectedDay, "meal" to meal, "quantity" to amount,
                "unit" to unit, "macros" to macros, "source" to if (code == null) "Package label" else "Package label · $code")
            save("nutrition", replaceItem(nutrition, "meals", next)) { returnToDiary() }
            true
        }
    }

    private fun returnToDiary() {
        editFood = null
        if (stack.lastOrNull() == "Food") stack.removeAt(stack.lastIndex)
        route = "Food"
    }

    private fun choiceRow(options: List<String>, initial: String, choose: (String) -> Unit): LinearLayout = with(ui) {
        val group = column()
        val controls = mutableListOf<Pair<String, android.widget.Button>>()
        for (line in options.chunked(4)) group.add(row().apply {
            for (option in line) {
                val control = pill(option, option == initial) {
                    choose(option)
                    for ((label, button) in controls) {
                        button.isSelected = label == option
                        button.setTextColor(if (button.isSelected) onPrimary else text)
                        button.background = shape(if (button.isSelected) primary else surface, 22)
                    }
                }
                controls.add(option to control)
                addView(control, LinearLayout.LayoutParams(0, WRAP, 1f))
            }
        })
        group
    }

    private fun checkInScreen() = with(ui) {
        val journal = current("journal") ?: emptyJournal()
        val previous = journal.entries("checkIns").firstOrNull { it.optString("date") == today }
        header("Daily check-in")
        card(body, primarySoft) {
            add(heading("Today · $today"))
            val sleep = field("Hours slept", previous?.optString("sleep").orEmpty(), decimalInput, 7)
            val notes = field("Notes (optional)", previous?.optString("note").orEmpty(),
                InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE, 2000)
            var hunger = previous?.optInt("hunger") ?: 3
            var energy = previous?.optInt("energy") ?: 3
            add(sleep.first)
            add(text("Hunger", bold = true))
            add(choiceRow((1..5).map { it.toString() }, hunger.toString()) { hunger = it.toInt() })
            add(text("Energy", bold = true))
            add(choiceRow((1..5).map { it.toString() }, energy.toString()) { energy = it.toInt() })
            add(notes.first)
            add(button(if (previous == null) "Save check-in" else "Update check-in") {
                val hours = number(sleep.second.text.toString(), 0.0, 24.0)
                if (hours == null) {
                    sleep.second.error = "Enter hours from 0 to 24."
                    return@button
                }
                val entry = json("id" to (previous?.optString("id") ?: newId()), "date" to today, "hunger" to hunger,
                    "energy" to energy, "sleep" to hours, "note" to notes.second.text.toString().trim())
                save("journal", replaceItem(journal, "checkIns", entry))
            })
        }
        card(body) {
            add(heading("Log an activity"))
            val activity = field("Activity")
            val minutes = field("Minutes", type = InputType.TYPE_CLASS_NUMBER, max = 4)
            add(activity.first)
            add(minutes.first)
            add(button("Add activity") {
                val name = activity.second.text.toString().trim()
                val length = minutes.second.text.toString().toIntOrNull()
                if (name.isEmpty() || length == null || length !in 1..1440) {
                    minutes.second.error = "Enter a name and 1 to 1,440 minutes."
                    return@button
                }
                save("journal", replaceItem(journal, "activities", json("name" to name, "minutes" to length, "date" to today, "id" to newId())))
            })
        }
        for ((key, title) in listOf("checkIns" to "Recent check-ins", "activities" to "Recent activity")) {
            card(body) {
                add(heading(title))
                val items = journal.entries(key).sortedByDescending { it.optString("date") }
                if (items.isEmpty()) add(text("No entries yet.", ink = muted))
                for (item in items.take(20)) {
                    val label = if (key == "checkIns") "${item.optString("date")} · ${item.optString("sleep")} hours slept"
                        else "${item.optString("name")} · ${item.optInt("minutes")} min"
                    add(text(label))
                    add(button("Remove $label", subtle = true) {
                        confirm("Remove entry", label) { save("journal", removeItem(journal, key, item.getString("id"))) }
                    })
                }
            }
        }
    }

    private fun trainingScreen() = with(ui) {
        val training = current("training") ?: emptyTraining()
        header("Training")
        val session = training.optJSONObject("session")
        if (session != null) card(body, primarySoft) {
            add(heading(session.getString("name")))
            add(button("Resume workout") { go("Workout") })
        }
        val programs = training.entries("programs")
        for (program in programs) card(body) {
            val id = program.getString("id")
            add(heading(program.getString("name")))
            if (training.optString("activeProgramId") == id) add(text("Active program", ink = muted))
            else add(button("Activate program", subtle = true) { save("training", training.copy().put("activeProgramId", id)) })
            add(button("Edit program", subtle = true) { editProgram(training, program) })
            add(button("Duplicate program", subtle = true) {
                save("training", replaceItem(training, "programs", duplicateProgram(program)))
            })
            for (day in program.entries("days")) {
                add(text("${day.getString("name")} · ${day.entries("exercises").size} exercises", bold = true))
                add(button("Edit ${day.getString("name")}", subtle = true) { editTrainingDay(training, program, day) })
                if (session == null) add(button("Start ${day.getString("name")}") {
                    val exercises = day.entries("exercises").map { it.copy().put("logged", JSONArray()) }
                    val workout = json("id" to newId(), "name" to day.getString("name"), "programId" to id,
                        "dayId" to day.getString("id"), "startedAt" to timestamp(), "finishedAt" to null,
                        "restEndsAt" to null, "exercises" to JSONArray(exercises))
                    save("training", training.copy().put("session", workout)) {
                        stack.add(route)
                        route = "Workout"
                    }
                })
            }
            add(button("Add training day", subtle = true) { editTrainingDay(training, program, null) })
            if (session?.optString("programId") != id) add(button("Remove program", subtle = true) {
                confirm("Remove program", program.getString("name")) {
                    val next = removeItem(training, "programs", id)
                    if (training.optString("activeProgramId") == id) next.put("activeProgramId", JSONObject.NULL)
                    save("training", next)
                }
            })
        }
        body.add(button("Build a program") { editProgram(training, null) })
        for (template in listOf("Dumbbell full body", "Barbell upper / lower")) {
            body.add(button("Add $template", subtle = true) {
                val program = starterProgram(template)
                save("training", replaceItem(training, "programs", program))
            })
        }
        card(body) {
            add(heading("Workout history"))
            add(button("Workout archive", subtle = true) { openArchive("workouts") })
            for (workout in training.entries("history").take(30)) {
                add(text("${workout.optString("name")} · ${instantDay(workout.optString("finishedAt"))}"))
                add(text("${workout.entries("exercises").sumOf { it.entries("logged").size }} sets", ink = muted))
            }
            if (training.entries("history").isEmpty()) add(text("No finished workouts.", ink = muted))
        }
    }

    private fun workoutScreen() = with(ui) {
        val training = current("training") ?: emptyTraining()
        val workout = training.optJSONObject("session")
        if (workout == null) {
            header("Workout")
            body.add(button("Open training") { go("Train", true) })
            return@with
        }
        val unit = current("profile")?.optString("units", "kg") ?: "kg"
        header(workout.getString("name"), "Workout session")
        val deadline = workout.optString("restEndsAt")
        if (restRemaining(deadline) > 0) card(body, accentSoft) {
            val timer = heading("Rest timer")
            add(timer)
            fun tick() {
                val left = restRemaining(deadline)
                timer.text = if (left == 0L) "Rest complete" else "Rest · ${left / 60}:${(left % 60).toString().padStart(2, '0')}"
                if (left > 0 && timer.isAttachedToWindow) timer.postDelayed({ tick() }, 250)
            }
            timer.post { tick() }
            add(button("+15 seconds", subtle = true) {
                val end = minOf(java.time.Instant.parse(deadline).plusSeconds(15), java.time.Instant.now().plusSeconds(3600))
                save("training", training.copy().put("session", workout.copy().put("restEndsAt", timestamp(end))))
            })
            add(button("Skip rest", subtle = true) {
                save("training", training.copy().put("session", workout.copy().put("restEndsAt", JSONObject.NULL)))
            })
        }
        val exercises = workout.entries("exercises")
        for (exercise in exercises) card(body) {
            add(heading(exercise.getString("name")))
            add(text("${exercise.getInt("sets")} × ${exercise.getInt("reps")} reps", ink = muted))
            for (logged in exercise.entries("logged")) {
                val load = logged.getInt("grams") / if (unit == "lb") 453.59237 else 1000.0
                add(button("${logged.getInt("reps")} reps · ${amount(load)} $unit", subtle = true) {
                    editSet(training, workout, exercise, unit, logged)
                })
            }
            add(button("Log set") { editSet(training, workout, exercise, unit, null) })
        }
        body.add(button("Finish workout") {
            if (exercises.all { it.entries("logged").isEmpty() }) {
                message = "Log at least one set before you finish."
                render()
                return@button
            }
            val finished = workout.copy().put("finishedAt", timestamp()).put("restEndsAt", JSONObject.NULL)
            val next = training.copy().put("session", JSONObject.NULL)
                .put("history", JSONArray(listOf(finished) + training.entries("history")))
            save("training", next) {
                route = "Train"
                if (stack.lastOrNull() == "Train") stack.removeAt(stack.lastIndex)
            }
        })
    }

    private fun editSet(training: JSONObject, workout: JSONObject, exercise: JSONObject, unit: String, entry: JSONObject?) = with(ui) {
        val gramsPerUnit = if (unit == "lb") 453.59237 else 1000.0
        val form = column().apply { setPadding(dp(18), dp(8), dp(18), dp(8)) }
        val reps = field("Reps", (entry?.getInt("reps") ?: exercise.getInt("reps")).toString(),
            InputType.TYPE_CLASS_NUMBER, 4)
        val load = field("Weight ($unit)", entry?.let { wireAmount(it.getInt("grams") / gramsPerUnit) } ?: "0", decimalInput, 10)
        form.add(reps.first)
        form.add(load.first)
        val dialog = AlertDialog.Builder(this@MainActivity).setTitle(if (entry == null) "Log set" else "Edit set")
            .setView(form).setNegativeButton("Cancel", null).setPositiveButton("Save", null)
        if (entry != null) dialog.setNeutralButton("Remove") { _, _ ->
            val next = replaceItem(workout, "exercises", removeItem(exercise, "logged", entry.getString("id")))
            save("training", training.copy().put("session", next))
        }
        val shown = dialog.show()
        shown.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
            val quantity = reps.second.text.toString().toIntOrNull()
            val grams = number(load.second.text.toString(), 0.0, 2_000_000.0 / gramsPerUnit)
            if (quantity == null || quantity !in 1..1000 || grams == null) {
                reps.second.error = "Enter valid reps and weight."
                return@setOnClickListener
            }
            val set = json("id" to (entry?.getString("id") ?: newId()), "reps" to quantity, "grams" to kotlin.math.round(grams * gramsPerUnit).toInt())
            val exerciseNext = replaceItem(exercise, "logged", set)
            val session = replaceItem(workout, "exercises", exerciseNext)
            if (entry == null && exercise.optInt("restSeconds") > 0) {
                session.put("restEndsAt", timestamp(java.time.Instant.now().plusSeconds(exercise.getLong("restSeconds"))))
            }
            shown.dismiss()
            save("training", training.copy().put("session", session))
        }
    }
}
