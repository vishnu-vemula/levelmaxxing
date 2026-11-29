package org.levelmaxing.kotlin

import org.json.JSONArray
import org.json.JSONObject

internal fun MainActivity.editProgram(training: JSONObject, program: JSONObject?) {
    val fields = listOf(FormField("name", "Program name", program?.optString("name").orEmpty()))
    val form = if (program != null) fields else fields + listOf(
        FormField("day", "Training day name", "Day 1"),
        FormField("exercise", "First exercise"),
    )
    ask(if (program == null) "Build a program" else "Edit program", form) { values ->
        val name = values.getValue("name")
        if (name.isEmpty()) return@ask false
        val next = program?.copy()?.put("name", name) ?: run {
            val day = values.getValue("day")
            val exercise = values.getValue("exercise")
            if (day.isEmpty() || exercise.isEmpty()) return@ask false
            json("id" to newId(), "name" to name, "days" to JSONArray(listOf(
                json("id" to newId(), "name" to day, "exercises" to JSONArray(listOf(prescription(exercise)))),
            )))
        }
        save("training", replaceItem(training, "programs", next))
        true
    }
}

internal fun duplicateProgram(program: JSONObject): JSONObject {
    val days = program.entries("days").map { day ->
        day.copy().put("id", newId()).put("exercises", JSONArray(day.entries("exercises").map { it.copy().put("id", newId()) }))
    }
    return program.copy().put("id", newId()).put("name", program.getString("name").take(113) + " (copy)").put("days", JSONArray(days))
}

private fun prescription(name: String) = json("id" to newId(), "name" to name, "sets" to 3, "reps" to 8, "restSeconds" to 90)

internal fun MainActivity.editTrainingDay(training: JSONObject, program: JSONObject, day: JSONObject?) {
    val dayNames = listOf("Sun") + weekdays.dropLast(1)
    val weekday = day?.optInt("weekday", -1)?.takeIf { it in 0..6 }?.let(dayNames::get).orEmpty()
    val fields = listOf(
        FormField("name", "Training day name", day?.optString("name") ?: "Day ${program.entries("days").size + 1}"),
        FormField("weekday", "Weekday (Sun–Sat, optional)", weekday),
    )
    val form = if (day != null) fields else fields + FormField("exercise", "First exercise")
    ask(if (day == null) "Add training day" else "Edit training day", form) { values ->
        val label = values.getValue("name")
        val rawWeekday = values.getValue("weekday")
        val scheduled = dayNames.indexOfFirst { it.equals(rawWeekday, true) }
        if (label.isEmpty() || (scheduled == -1 && rawWeekday.isNotBlank())) return@ask false
        val next = day?.copy() ?: run {
            val exercise = values.getValue("exercise")
            if (exercise.isEmpty()) return@ask false
            json("id" to newId(), "exercises" to JSONArray(listOf(prescription(exercise))))
        }
        next.put("name", label)
        if (scheduled < 0) next.remove("weekday") else next.put("weekday", scheduled)
        save("training", replaceItem(training, "programs", replaceItem(program, "days", next))) {
            exerciseMenu(training, program.getString("id"), next.getString("id"))
        }
        true
    }
}

private fun MainActivity.exerciseMenu(previous: JSONObject, programId: String, dayId: String) {
    val training = current("training") ?: previous
    val program = training.entries("programs").find { it.getString("id") == programId } ?: return
    val day = program.entries("days").find { it.getString("id") == dayId } ?: return
    val exercises = day.entries("exercises")
    val menu = exercises.map { it.getString("name") } + listOf("Add exercise") +
        if (program.entries("days").size > 1) listOf("Remove day") else emptyList()
    android.app.AlertDialog.Builder(this).setTitle(day.getString("name")).setItems(menu.toTypedArray()) { _, index ->
        if (index <= exercises.size) {
            editExercise(training, program, day, exercises.getOrNull(index))
        } else {
            confirm("Remove training day", day.getString("name")) {
                replaceDay(training, removeItem(program, "days", dayId))
            }
        }
    }.setNegativeButton("Done", null).show()
}

private fun MainActivity.editExercise(training: JSONObject, program: JSONObject, day: JSONObject, entry: JSONObject?) {
    ask(if (entry == null) "Add exercise" else "Edit exercise", listOf(
        FormField("name", "Exercise name", entry?.optString("name").orEmpty()),
        FormField("sets", "Sets", entry?.optString("sets") ?: "3", true),
        FormField("reps", "Reps", entry?.optString("reps") ?: "8", true),
        FormField("rest", "Rest seconds", entry?.optString("restSeconds") ?: "90", true),
    )) { values ->
        val name = values.getValue("name")
        val sets = values.getValue("sets").toIntOrNull() ?: return@ask false
        val reps = values.getValue("reps").toIntOrNull() ?: return@ask false
        val rest = values.getValue("rest").toIntOrNull() ?: return@ask false
        if (name.isEmpty() || sets !in 1..100 || reps !in 1..1000 || rest !in 0..3600) return@ask false
        val next = json("id" to (entry?.getString("id") ?: newId()), "name" to name, "sets" to sets, "reps" to reps, "restSeconds" to rest)
        replaceDay(training, replaceItem(program, "days", replaceItem(day, "exercises", next)))
        true
    }
}

private fun MainActivity.replaceDay(training: JSONObject, program: JSONObject) {
    save("training", replaceItem(training, "programs", program))
}
