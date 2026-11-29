package org.levelmaxing.kotlin

import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder

private val guideId = Regex("[a-z0-9]+(?:-[a-z0-9]+)*")
internal val recordId = Regex("[A-Za-z0-9_-]{1,80}")

internal class AccountViews(private val api: Transport) {
    fun library(query: String, category: String?): JSONObject {
        require(query.length <= 80 && (category == null || category in listOf("Training", "Nutrition", "Progress")))
        val parameters = "q=${encode(query)}&limit=25" + if (category == null) "" else "&category=${encode(category)}"
        try {
            val page = api.get("v1/library?$parameters")
            val cards = page.entries("cards")
            require(page.optInt("catalogVersion") > 0 && cards.size <= 25 && cards.all { validCard(it) })
            return page.put("source", "server")
        } catch (error: ApiError) {
            if (error.status == 401 || error.status == 403) throw error
        } catch (_: java.io.IOException) {
            // The built-in catalogue remains available offline.
        }
        val words = query.trim().lowercase().split(Regex("\\s+")).filter { it.isNotEmpty() }
        val guides = bundledGuides().filter { card ->
            val text = listOf("title", "summary", "category").joinToString(" ") { card.getString(it) }.lowercase()
            (category == null || card.getString("category") == category) && words.all { it in text }
        }.map { it.apply { remove("steps") } }
        return json("source" to "bundle", "catalogVersion" to 1, "cards" to JSONArray(guides), "nextAfter" to null)
    }

    fun guide(id: String): JSONObject {
        require(id.length <= 64 && guideId.matches(id))
        try {
            val response = api.get("v1/library/guide?id=${encode(id)}")
            val guide = response.getJSONObject("guide")
            require(validCard(guide) && guide.getString("id") == id && response.optInt("catalogVersion") > 0)
            require(guide.strings("steps").let { it.size in 1..20 && it.all { step -> step.isNotBlank() && step.length <= 600 } })
            return response.put("source", "server")
        } catch (error: ApiError) {
            if (error.status in listOf(401, 403, 404)) throw error
        } catch (_: java.io.IOException) {
            // Use the same guide shipped for offline reading.
        }
        return json("source" to "bundle", "catalogVersion" to 1,
            "guide" to bundledGuides().single { it.getString("id") == id })
    }

    fun archive(kind: String, before: JSONObject?, export: Boolean = false): JSONObject {
        require(kind in listOf("meals", "workouts"))
        val path = if (export) "v1/account/export/history" else "v1/history"
        val suffix = if (before == null) "" else {
            val date = before.getString("date")
            val id = before.getString("id")
            require(validDate(date) && recordId.matches(id))
            "&beforeDate=${encode(date)}&beforeId=${encode(id)}"
        }
        val page = api.get("$path?kind=$kind&limit=10$suffix")
        val rows = page.entries("rows")
        val section = if (kind == "meals") "nutrition" else "training"
        val list = if (kind == "meals") "meals" else "history"
        require(page.optJSONArray("rows") != null && rows.size <= 10 && page.has("next"))
        for (row in rows) {
            val item = row.getJSONObject("value")
            val date = row.getString("date")
            val id = row.getString("id")
            val itemDate = if (kind == "meals") item.getString("date") else item.getString("finishedAt").take(10)
            require(validDate(date) && date == itemDate && recordId.matches(id) && item.getString("id") == id)
            require(Regex("[0-9a-f]{64}").matches(row.getString("tag")))
            val base = if (section == "nutrition") emptyNutrition() else emptyTraining()
            requireWorkspaceValue(section, base.put(list, JSONArray(listOf(item))))
        }
        val positions = rows.map { "${it.getString("date")}:${it.getString("id")}" }
        require(positions.zipWithNext().all { (first, second) -> first > second })
        if (before != null) require(positions.all { it < "${before.getString("date")}:${before.getString("id")}" })
        page.optJSONObject("next")?.let { next ->
            require(positions.lastOrNull() == "${next.getString("date")}:${next.getString("id")}")
        }
        return page
    }

    fun export(cursor: String?): JSONObject {
        require(cursor == null || (cursor.length <= 1024 && Regex("[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+").matches(cursor)))
        val page = api.get("v1/account/export" + if (cursor == null) "" else "?cursor=${encode(cursor)}")
        require(page.optInt("schemaVersion") == 1 && page.optJSONObject("weight") != null)
        page.optJSONObject("workspace")?.let { document ->
            for (section in sections) {
                document.getJSONObject(section).optJSONObject("value")?.let { requireWorkspaceValue(section, it) }
            }
        }
        return page
    }

    private fun validCard(card: JSONObject) = card.getString("id").let { it.length <= 64 && guideId.matches(it) } &&
        card.getString("category") in listOf("Training", "Nutrition", "Progress") &&
        card.getString("title").let { it.isNotBlank() && it.length <= 120 } &&
        card.getString("summary").let { it.isNotBlank() && it.length <= 400 }
}

private fun encode(text: String) = URLEncoder.encode(text, "UTF-8")

private fun bundledGuides() = listOf(
    guide("check-in", "Progress", "Find a check-in rhythm", "Track the context around a training week.",
        "Pick a consistent time to record sleep, energy, and hunger. The same scale each day makes the journal easier to read.",
        "Use the note for anything you want to remember. Keeping it to a sentence can make the check-in easier to repeat.",
        "Look across several entries when you review your week. Record actual activity alongside your planned sessions."),
    guide("food-label", "Nutrition", "Log a serving from a food label", "Use the serving amount printed on the package.",
        "Check whether the label lists values per serving or per 100 grams. Use the matching unit when you enter the food.",
        "If you ate two of the listed servings, enter a quantity of two. Review the diary entry before saving.",
        "For a frequent meal with several ingredients, save it as a recipe with a serving count. Log only the portion you ate."),
    guide("training-log", "Training", "Build a reliable training log", "Record sets consistently so you can compare similar sessions.",
        "Keep a recognizable name for the exercise and the same weight convention each time. Note whether a dumbbell weight is per hand.",
        "Record the reps and load you actually used. If you replace an exercise, log the replacement so it stays recognizable in history.",
        "Review the last session when setting up the next one. A missed set is information you can use the next time you train."),
)

private fun guide(id: String, category: String, title: String, summary: String, vararg steps: String) =
    json("id" to id, "category" to category, "title" to title, "summary" to summary, "steps" to JSONArray(steps.toList()))
