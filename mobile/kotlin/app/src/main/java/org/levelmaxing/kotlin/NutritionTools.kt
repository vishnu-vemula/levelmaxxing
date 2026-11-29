package org.levelmaxing.kotlin

import android.app.AlertDialog
import android.content.Intent
import android.widget.EditText
import android.widget.ScrollView
import org.json.JSONArray
import org.json.JSONObject

internal data class FormField(val key: String, val label: String, val value: String = "", val decimal: Boolean = false)

internal fun MainActivity.ask(title: String, fields: List<FormField>, valid: (Map<String, String>) -> Boolean) = with(ui) {
    val content = column().apply { setPadding(dp(18), dp(6), dp(18), dp(8)) }
    val controls = linkedMapOf<String, EditText>()
    for (field in fields) {
        val (row, input) = field(field.label, field.value, if (field.decimal) decimalInput else 1)
        controls[field.key] = input
        content.add(row)
    }
    val scroll = ScrollView(this@ask).apply { addView(content) }
    val dialog = AlertDialog.Builder(this@ask).setTitle(title).setView(scroll)
        .setNegativeButton("Cancel", null).setPositiveButton("Save", null).show()
    dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
        val input = controls.mapValues { (_, control) -> control.text.toString().trim() }
        if (valid(input)) dialog.dismiss() else controls.values.firstOrNull()?.error = "Check the entered values."
    }
}

internal fun MainActivity.shareText(title: String, text: String) {
    val intent = Intent(Intent.ACTION_SEND).apply {
        type = "text/plain"
        putExtra(Intent.EXTRA_SUBJECT, title)
        putExtra(Intent.EXTRA_TEXT, text)
    }
    startActivity(Intent.createChooser(intent, title))
}

internal fun MainActivity.copyMeals(entries: List<JSONObject>) {
    val section = current("nutrition") ?: return
    ask("Copy food", listOf(FormField("date", "Date (YYYY-MM-DD)", selectedDay), FormField("meal", "Meal", entries.first().getString("meal")))) { form ->
        val day = form.getValue("date")
        val meal = mealNames.find { it.equals(form.getValue("meal"), ignoreCase = true) }
        if (!validDate(day) || meal == null) return@ask false
        val copies = entries.map { it.copy().put("id", newId()).put("date", day).put("meal", meal) }
        save("nutrition", section.copy().put("meals", JSONArray(section.entries("meals") + copies)))
        true
    }
}

internal fun MainActivity.groceriesScreen() = with(ui) {
    header("Groceries", yellow = true)
    val nutrition = current("nutrition") ?: emptyNutrition()
    val items = nutrition.entries("groceries")
    card(body, accentSoft) {
        add(heading("Grocery list"))
        add(text("${items.count { it.getBoolean("checked") }} of ${items.size} checked", ink = muted))
        add(button("Add item") { editGrocery(nutrition, null) })
        if (items.any { !it.getBoolean("checked") }) add(button("Share grocery list", subtle = true) {
            shareText("Grocery list", items.filterNot { it.getBoolean("checked") }.joinToString("\n") {
                "${it.getString("name")} · ${it.getString("amount")}"
            })
        })
    }
    val priced = items.filterNot { it.isNull("priceCents") }
    if (priced.isNotEmpty()) card(body) {
        add(heading("Price observations"))
        add(text("${priced.size} item prices entered", ink = muted))
        add(text("Total ${amount(priced.sumOf { it.getLong("priceCents") } / 100.0)}"))
    }
    for (item in items) card(body) {
        val name = item.getString("name")
        add(heading(name))
        add(text(listOf(item.getString("amount"), item.getString("store"),
            if (item.isNull("priceCents")) "" else amount(item.getInt("priceCents") / 100.0))
            .filter { it.isNotEmpty() }.joinToString(" · "), ink = muted))
        add(pill(if (item.getBoolean("checked")) "Checked" else "Mark checked", item.getBoolean("checked")) {
            save("nutrition", replaceItem(nutrition, "groceries", item.copy().put("checked", !item.getBoolean("checked"))))
        })
        add(button("Edit $name", subtle = true) { editGrocery(nutrition, item) })
        add(button("Remove $name", subtle = true) {
            confirm("Remove grocery item", name) { save("nutrition", removeItem(nutrition, "groceries", item.getString("id"))) }
        })
    }
}

private fun MainActivity.editGrocery(nutrition: JSONObject, item: JSONObject?) {
    ask(if (item == null) "Add grocery item" else "Edit grocery item", listOf(
        FormField("name", "Item", item?.optString("name").orEmpty()),
        FormField("amount", "Amount", item?.optString("amount").orEmpty()),
        FormField("store", "Store (optional)", item?.optString("store").orEmpty()),
        FormField("price", "Price (optional)", item?.takeUnless { it.isNull("priceCents") }?.let { wireAmount(it.getInt("priceCents") / 100.0) }.orEmpty(), true),
    )) { form ->
        val name = form.getValue("name")
        val price = form.getValue("price").replace(',', '.')
        if (name.isBlank() || (price.isNotEmpty() && !Regex("[0-9]+(?:\\.[0-9]{1,2})?").matches(price))) return@ask false
        val cents = price.toBigDecimalOrNull()?.movePointRight(2)
        if (cents != null && (cents > 100_000_000.toBigDecimal() || cents.signum() < 0)) return@ask false
        val next = json("id" to (item?.getString("id") ?: newId()), "name" to name, "amount" to form.getValue("amount"),
            "store" to form.getValue("store"), "priceCents" to cents?.toInt(), "checked" to (item?.getBoolean("checked") ?: false))
        save("nutrition", replaceItem(nutrition, "groceries", next))
        true
    }
}

internal fun MainActivity.recipesScreen() = with(ui) {
    header("Recipes", "Your saved meals", true)
    val nutrition = current("nutrition") ?: emptyNutrition()
    body.add(button("Create recipe") { editRecipe(nutrition, null) })
    for (recipe in nutrition.entries("recipes")) card(body, accentSoft) {
        val name = recipe.getString("name")
        val ingredients = recipe.entries("ingredients")
        val servingCount = recipe.getDouble("servings")
        add(heading(name))
        add(text("${amount(servingCount)} servings", ink = muted))
        for (item in ingredients) {
            val label = item.getString("name")
            add(button("${item.getString("amount")} $label", subtle = true) { editIngredient(nutrition, recipe, item) })
        }
        add(button("Add ingredient", subtle = true) { editIngredient(nutrition, recipe, null) })
        add(button("Edit recipe", subtle = true) { editRecipe(nutrition, recipe) })
        add(button("Duplicate recipe", subtle = true) {
            val next = recipe.copy().put("id", newId()).put("name", name.take(113) + " (copy)")
            save("nutrition", replaceItem(nutrition, "recipes", next))
        })
        if (ingredients.isNotEmpty()) {
            add(button("Log a portion") {
                ask("Log a portion", listOf(FormField("count", "Servings", "1", true), FormField("meal", "Meal", "Snack"))) { values ->
                    val count = number(values.getValue("count"), .000001, 10_000.0) ?: return@ask false
                    val meal = mealNames.find { it.equals(values.getValue("meal"), true) } ?: return@ask false
                    val totals = json(*macroKeys.map { key -> key to ingredients.sumOf { it.getJSONObject("macros").getDouble(key) } * count / servingCount }.toTypedArray())
                    val logged = json("id" to newId(), "name" to name, "date" to selectedDay, "meal" to meal,
                        "quantity" to count, "unit" to "serving", "macros" to totals, "source" to "Recipe")
                    save("nutrition", replaceItem(nutrition, "meals", logged))
                    true
                }
            })
            add(button("Share recipe", subtle = true) {
                val list = ingredients.joinToString("\n") { "${it.getString("amount")} ${it.getString("name")}" }
                shareText(name, "$name\nYield: ${amount(servingCount)} servings\n\n$list")
            })
        }
        add(button("Remove recipe", subtle = true) {
            confirm("Remove recipe", name) { save("nutrition", removeItem(nutrition, "recipes", recipe.getString("id"))) }
        })
    }
}

private fun MainActivity.editRecipe(nutrition: JSONObject, recipe: JSONObject?) {
    ask(if (recipe == null) "Create recipe" else "Edit recipe", listOf(
        FormField("name", "Recipe name", recipe?.optString("name").orEmpty()),
        FormField("servings", "Servings", recipe?.optString("servings") ?: "1", true),
    )) { fields ->
        val count = number(fields.getValue("servings"), .000001, 10_000.0) ?: return@ask false
        val name = fields.getValue("name")
        if (name.isEmpty()) return@ask false
        val next = json("id" to (recipe?.getString("id") ?: newId()), "name" to name, "servings" to count,
            "ingredients" to (recipe?.getJSONArray("ingredients") ?: JSONArray()))
        save("nutrition", replaceItem(nutrition, "recipes", next))
        true
    }
}

private fun MainActivity.editIngredient(nutrition: JSONObject, recipe: JSONObject, item: JSONObject?) {
    val fields = listOf(FormField("name", "Ingredient", item?.optString("name").orEmpty()),
        FormField("amount", "Amount", item?.optString("amount").orEmpty())) +
        macroKeys.map { FormField(it, it.replaceFirstChar(Char::uppercase), item?.optJSONObject("macros")?.optString(it).orEmpty(), true) }
    ask(if (item == null) "Add ingredient" else "Edit ingredient", fields) { form ->
        val name = form.getValue("name")
        if (name.isBlank()) return@ask false
        val macros = JSONObject()
        for (key in macroKeys) {
            val number = number(form.getValue(key), 0.0, if (key == "calories") 1_000_000.0 else 100_000.0) ?: return@ask false
            macros.put(key, number)
        }
        val ingredient = json("id" to (item?.getString("id") ?: newId()), "name" to name, "amount" to form.getValue("amount"), "macros" to macros)
        save("nutrition", replaceItem(nutrition, "recipes", replaceItem(recipe, "ingredients", ingredient)))
        true
    }
}

internal fun MainActivity.coachScreen() = with(ui) {
    header("Coach", "A daily review based on what you log.")
    val training = current("training")
    val session = training?.optJSONObject("session")
    val latest = training?.entries("history")?.maxByOrNull { it.optString("finishedAt") }
    val foods = current("nutrition")?.entries("meals").orEmpty().count { it.optString("date") == today }
    val checkIn = current("journal")?.entries("checkIns")?.firstOrNull { it.optString("date") == today }
    card(body, primarySoft) {
        add(heading("Training"))
        add(text(when {
            session != null -> "${session.optString("name")} is in progress."
            latest != null -> "Your last completed workout was ${latest.optString("name")}."
            else -> "You have no completed workouts yet."
        }))
        add(button(if (session == null) "Open training" else "Resume workout") { go(if (session == null) "Train" else "Workout") })
    }
    card(body, accentSoft) {
        add(heading("Food"))
        add(text(if (foods == 0) "Your food diary has no entries today." else "$foods food ${if (foods == 1) "entry" else "entries"} today."))
        add(button("Open food diary") { go("Food") })
    }
    card(body, successSoft) {
        add(heading("Recovery"))
        add(text(checkIn?.let { "Energy ${it.getInt("energy")}/5, hunger ${it.getInt("hunger")}/5, sleep ${it.getDouble("sleep")} h." }
            ?: "Your check-in is open for today."))
        add(button("Open check-ins") { go("Check-in") })
    }
}
