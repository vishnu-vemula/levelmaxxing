package org.levelmaxing.kotlin

import org.json.JSONArray
import org.json.JSONObject

private typealias Rule = (Any?) -> Boolean
private val identifierPattern = Regex("[A-Za-z0-9_-]{1,80}")
private val isoInstantPattern = Regex("[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{3}Z")

private fun string(limit: Int, required: Boolean = true): Rule = { raw ->
    raw is String && raw.length <= limit && (!required || raw.isNotBlank()) && raw.codePoints().noneMatch {
        it == 0 || it in 0xD800..0xDFFF
    }
}

private fun numeric(min: Double, max: Double, whole: Boolean = false): Rule = { raw ->
    val value = (raw as? Number)?.toDouble()
    value != null && value.isFinite() && value in min..max && (!whole || value.toLong().toDouble() == value)
}

private fun integer(min: Int, max: Int): Rule = numeric(min.toDouble(), max.toDouble(), true)
private fun optional(rule: Rule): Rule = { it == null || rule(it) }
private fun nullable(rule: Rule): Rule = { it === JSONObject.NULL || rule(it) }
private fun oneOf(values: List<String>): Rule = { it is String && it in values }
private fun array(limit: Int, rule: Rule, distinctIds: Boolean = false): Rule = { raw ->
    if (raw !is JSONArray || raw.length() > limit) {
        false
    } else {
        val seen = mutableSetOf<String>()
        (0 until raw.length()).all { index ->
            val item = raw.get(index)
            rule(item) && (!distinctIds || seen.add((item as JSONObject).getString("id")))
        }
    }
}

private fun shape(vararg fields: Pair<String, Rule>): Rule {
    val accepted = fields.toMap()
    return { raw ->
        raw is JSONObject && raw.keys().asSequence().all { it in accepted } &&
            accepted.all { (key, rule) -> rule(raw.opt(key)) }
    }
}

private val name = string(120)
private val id: Rule = { it is String && identifierPattern.matches(it) }
private val bool: Rule = { it is Boolean }
private val date: Rule = { it is String && validDate(it) }
private val instant: Rule = { raw ->
    raw is String && isoInstantPattern.matches(raw) &&
        runCatching { timestamp(java.time.Instant.parse(raw)) == raw }.getOrDefault(false)
}

private val exerciseFields = arrayOf(
    "id" to id, "name" to name, "sets" to integer(1, 100), "reps" to integer(1, 1000),
    "restSeconds" to integer(0, 3600),
)
private val loggedSet = shape("id" to id, "reps" to integer(1, 1000), "grams" to integer(0, 2_000_000))
private val exercise = shape(*exerciseFields, "logged" to array(100, loggedSet, true))
private val workout = shape(
    "id" to id, "name" to name, "programId" to id, "dayId" to id,
    "startedAt" to instant, "finishedAt" to nullable(instant), "restEndsAt" to optional(nullable(instant)),
    "exercises" to array(70, exercise, true),
)
private val day = shape(
    "id" to id, "name" to name, "weekday" to optional(integer(0, 6)),
    "exercises" to array(70, shape(*exerciseFields), true),
)
private val macrosRule = shape(
    "calories" to numeric(0.0, 1_000_000.0), "protein" to numeric(0.0, 100_000.0),
    "carbs" to numeric(0.0, 100_000.0), "fat" to numeric(0.0, 100_000.0),
)
private val food = shape(
    "id" to id, "name" to name, "date" to date, "meal" to oneOf(mealNames), "quantity" to numeric(0.000001, 1_000_000.0),
    "unit" to string(50), "macros" to macrosRule, "source" to string(140),
)
private val recipeIngredient = shape("id" to id, "name" to name, "amount" to string(120, false), "macros" to macrosRule)
private val rules = mapOf(
    "profile" to shape(
        "name" to string(120, false), "goal" to string(120, false), "experience" to string(120, false),
        "equipment" to array(30, name), "weekdays" to array(7, name), "minutes" to integer(0, 600),
        "muscles" to array(30, name), "calories" to nullable(integer(1, 20_000)),
        "units" to oneOf(listOf("kg", "lb")), "onboarded" to bool,
    ),
    "training" to shape(
        "activeProgramId" to nullable(id), "session" to nullable(workout), "history" to array(1200, workout, true),
        "programs" to array(100, shape("id" to id, "name" to name, "days" to array(30, day, true)), true),
    ),
    "nutrition" to shape(
        "meals" to array(5000, food, true),
        "recipes" to array(200, shape("id" to id, "name" to name, "servings" to numeric(0.000001, 10_000.0),
            "ingredients" to array(100, recipeIngredient, true)), true),
        "groceries" to array(500, shape("id" to id, "name" to name, "amount" to string(120, false), "checked" to bool,
            "priceCents" to nullable(integer(0, 100_000_000)), "store" to string(120, false)), true),
    ),
    "journal" to shape(
        "checkIns" to array(1500, shape("id" to id, "date" to date, "hunger" to integer(1, 5), "energy" to integer(1, 5),
            "sleep" to numeric(0.0, 24.0), "note" to string(2000, false)), true),
        "activities" to array(3000, shape("id" to id, "date" to date, "name" to name, "minutes" to integer(1, 1440)), true),
        "bookmarks" to array(250, id),
    ),
)

internal fun requireWorkspaceValue(section: String, value: JSONObject) {
    require(rules.getValue(section)(value)) { "This entry contains values outside the supported range." }
}
