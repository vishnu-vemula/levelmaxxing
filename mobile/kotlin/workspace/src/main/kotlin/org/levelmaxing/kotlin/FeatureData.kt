package org.levelmaxing.kotlin

import org.json.JSONArray
import org.json.JSONObject
import java.text.NumberFormat
import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatterBuilder
import kotlin.math.ceil

internal val weekdays = listOf("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
internal val equipmentOptions = listOf("Bodyweight", "Dumbbells", "Barbell", "Bench", "Cable machine", "Machines", "Resistance bands", "Pull-up bar")
internal val muscleOptions = listOf("Chest", "Back", "Shoulders", "Arms", "Quads", "Hamstrings", "Glutes", "Calves", "Core")
internal val mealNames = listOf("Breakfast", "Lunch", "Dinner", "Snack")
internal val macroKeys = listOf("calories", "protein", "carbs", "fat")

internal fun emptyProfile() = json(
    "name" to "", "goal" to "", "experience" to "", "equipment" to JSONArray(), "weekdays" to JSONArray(),
    "minutes" to 0, "muscles" to JSONArray(), "calories" to null, "units" to "kg", "onboarded" to false,
)
internal fun emptyTraining() = json("programs" to JSONArray(), "activeProgramId" to null, "session" to null, "history" to JSONArray())
internal fun emptyNutrition() = json("meals" to JSONArray(), "recipes" to JSONArray(), "groceries" to JSONArray())
internal fun emptyJournal() = json("checkIns" to JSONArray(), "activities" to JSONArray(), "bookmarks" to JSONArray())

internal fun profileError(draft: JSONObject, step: Int, calories: String = ""): String? = when {
    step == 0 && listOf("name", "goal", "experience").any { draft.optString(it).isBlank() } ->
        "Enter a name and choose a goal and experience level."
    step == 1 && (draft.strings("equipment").isEmpty() || draft.strings("weekdays").isEmpty() || draft.optInt("minutes") <= 0) ->
        "Choose equipment, at least one training day, and a session length."
    step == 3 && calories.isNotBlank() && (calories.toIntOrNull() ?: 0) !in 1..20000 ->
        "Enter a daily calorie target between 1 and 20,000, or leave it blank."
    else -> null
}

internal fun resumableStep(profile: JSONObject?): Int = when {
    profile == null || profileError(profile, 0) != null -> 0
    profileError(profile, 1) != null -> 1
    profile.strings("muscles").isEmpty() -> 2
    else -> 3
}

internal fun profileCheckpoint(saved: JSONObject, draft: JSONObject, step: Int) = saved.copy().apply {
    val keys = when (step) {
        0 -> listOf("name", "goal", "experience")
        1 -> listOf("equipment", "weekdays", "minutes")
        2 -> listOf("muscles")
        else -> error("Unexpected onboarding step")
    }
    keys.forEach { put(it, draft.get(it)) }
}

internal fun replaceItem(section: JSONObject, key: String, item: JSONObject): JSONObject {
    val entries = section.entries(key)
    val id = item.getString("id")
    require(id.isNotEmpty())
    val next = if (entries.any { it.getString("id") == id }) {
        entries.map { if (it.getString("id") == id) item else it }
    } else {
        entries + item
    }
    return section.copy().put(key, JSONArray(next))
}

internal fun removeItem(section: JSONObject, key: String, id: String): JSONObject =
    section.copy().put(key, JSONArray(section.entries(key).filterNot { it.getString("id") == id }))

internal fun number(raw: String, min: Double, max: Double): Double? {
    val clean = raw.trim().replace(',', '.')
    if (!Regex("(?:[0-9]+(?:\\.[0-9]+)?|\\.[0-9]+)").matches(clean)) return null
    return clean.toDoubleOrNull()?.takeIf { it.isFinite() && it in min..max }
}

internal fun barcode(raw: String): String? {
    val digits = raw.trim()
    if (digits.length !in listOf(8, 12, 13, 14) || digits.any { it !in '0'..'9' }) return null
    val check = digits.dropLast(1).reversed().mapIndexed { index, digit ->
        digit.digitToInt() * if (index % 2 == 0) 3 else 1
    }.sum()
    return digits.takeIf { (10 - check % 10) % 10 == digits.last().digitToInt() }
}

internal fun amount(value: Double): String = NumberFormat.getNumberInstance().apply {
    maximumFractionDigits = 2
}.format(value)

internal fun wireAmount(value: Double): String = java.math.BigDecimal.valueOf(value)
    .setScale(3, java.math.RoundingMode.HALF_UP).stripTrailingZeros().toPlainString()

private val instantFormat = DateTimeFormatterBuilder().appendInstant(3).toFormatter()
internal fun timestamp(time: Instant = Instant.now()): String = instantFormat.format(time)
internal fun instantDay(raw: String): String =
    runCatching { Instant.parse(raw).atZone(ZoneId.systemDefault()).toLocalDate().toString() }.getOrDefault("")
internal fun restRemaining(deadline: String): Long = runCatching {
    ceil(Duration.between(Instant.now(), Instant.parse(deadline)).toMillis() / 1000.0).toLong().coerceAtLeast(0)
}.getOrDefault(0)

private data class Exercise(val name: String, val reps: Int, val rest: Int)
private data class RoutineDay(val name: String, val weekday: Int, val exercises: List<Exercise>)

internal fun starterProgram(name: String): JSONObject {
    val days = when (name) {
        "Dumbbell full body" -> listOf(
            RoutineDay("Full Body A", 1, listOf(Exercise("Goblet squat", 8, 90), Exercise("Dumbbell bench press", 10, 90), Exercise("One-arm dumbbell row", 10, 90))),
            RoutineDay("Full Body B", 4, listOf(Exercise("Dumbbell Romanian deadlift", 8, 90), Exercise("Dumbbell shoulder press", 10, 90), Exercise("Reverse lunge", 8, 60))),
        )
        "Barbell upper / lower" -> listOf(
            RoutineDay("Upper", 1, listOf(Exercise("Barbell bench press", 6, 120), Exercise("Barbell row", 8, 90), Exercise("Dumbbell shoulder press", 10, 90))),
            RoutineDay("Lower", 4, listOf(Exercise("Back squat", 6, 120), Exercise("Dumbbell Romanian deadlift", 8, 90), Exercise("Reverse lunge", 8, 60))),
        )
        else -> error("Unknown starter program")
    }
    return json("id" to newId(), "name" to name, "days" to JSONArray(days.map { day ->
        val exercises = day.exercises.map { exercise ->
            json("id" to newId(), "name" to exercise.name, "sets" to 3, "reps" to exercise.reps, "restSeconds" to exercise.rest)
        }
        json("id" to newId(), "name" to day.name, "weekday" to day.weekday, "exercises" to JSONArray(exercises))
    }))
}
