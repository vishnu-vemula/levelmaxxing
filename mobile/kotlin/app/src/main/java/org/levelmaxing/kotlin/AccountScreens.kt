package org.levelmaxing.kotlin

import org.json.JSONObject

internal fun MainActivity.openLibrary() {
    guide = null
    go("Library")
    read({ it.library("", null) }) { libraryPage = it }
}

internal fun MainActivity.libraryScreen() = with(ui) {
    header("Learning library")
    val journal = current("journal") ?: emptyJournal()
    val bookmarks = journal.strings("bookmarks")
    val search = field("Search guides", max = 80)
    body.add(search.first)
    body.add(button("Search") {
        read({ it.library(search.second.text.toString().trim(), null) }) { libraryPage = it }
    })
    val page = libraryPage
    if (page == null) {
        body.add(button("Load guides", subtle = true) { read({ it.library("", null) }) { libraryPage = it } })
        return@with
    }
    if (page.optString("source") == "bundle") body.add(text("Built-in guides available offline.", ink = muted))
    if (page.entries("cards").isEmpty()) body.add(text("No matching guides.", ink = muted))
    for (entry in page.entries("cards")) card(body) {
        val id = entry.getString("id")
        add(text(entry.getString("category"), ink = muted))
        add(heading(entry.getString("title")))
        add(text(entry.getString("summary"), ink = muted))
        add(button("Open guide", subtle = true) {
            read({ it.guide(id) }) { guide = it.getJSONObject("guide"); go("Guide") }
        })
        add(pill(if (id in bookmarks) "Saved" else "Save guide", id in bookmarks) {
            val next = if (id in bookmarks) bookmarks.filterNot { it == id } else bookmarks + id
            save("journal", journal.copy().put("bookmarks", org.json.JSONArray(next)))
        })
    }
}

internal fun MainActivity.guideScreen() = with(ui) {
    val entry = guide ?: return@with
    header(entry.getString("title"), entry.getString("category"))
    card(body, primarySoft) { add(text(entry.getString("summary"))) }
    for (step in entry.strings("steps")) card(body) { add(text(step)) }
}

internal fun MainActivity.openArchive(kind: String) {
    archiveKind = kind
    archivePage = null
    go("Archive")
    read({ it.archive(kind, null) }) { archivePage = it }
}

internal fun MainActivity.archiveScreen() = with(ui) {
    val kind = archiveKind
    val isFood = kind == "meals"
    val active = current(if (isFood) "nutrition" else "training")?.entries(if (isFood) "meals" else "history").orEmpty()
    header(if (isFood) "Food archive" else "Workout archive")
    val status = workspaceStatus
    val canMove = status?.optString("status") == "online" && status.optBoolean("archivePending").not()
    if (status?.optBoolean("archivePending") == true) body.add(text("An archive move is waiting to sync.", ink = muted))
    val outcome = status?.opt("archiveResult") as? String
    if (outcome != null) body.add(text(if (outcome == "applied") "Last archive move completed." else "Last archive move needs review.", ink = muted))
    body.add(button("Refresh archived records", subtle = true) { read({ it.archive(kind, null) }) { archivePage = it } })
    val page = archivePage
    if (page != null) card(body) {
        add(heading("Archived records"))
        val rows = page.entries("rows")
        if (rows.isEmpty()) add(text("No archived records on this page.", ink = muted))
        for (row in rows) {
            val label = row.getJSONObject("value").getString("name")
            add(text("$label · ${row.getString("date")}"))
            add(button("Restore $label", subtle = true) {
                confirm("Restore record", label) { moveArchive(kind, "restore", row) }
            }.apply { isEnabled = canMove })
        }
        page.optJSONObject("next")?.let { cursor ->
            add(button("Next page", subtle = true) { read({ it.archive(kind, cursor) }) { archivePage = it } })
        }
    }
    card(body, accentSoft) {
        add(heading("Active records"))
        add(text("Archive a synced record to remove it from active totals.", ink = muted))
        for (row in active.takeLast(30)) {
            val label = row.getString("name")
            add(button("Archive $label", subtle = true) {
                confirm("Archive record", label) { moveArchive(kind, "archive", row) }
            }.apply { isEnabled = canMove })
        }
    }
}

internal fun MainActivity.exportScreen() = with(ui) {
    header("Export data")
    val clean = workspaceStatus?.optString("status") == "online" &&
        workspaceStatus?.strings("pending").orEmpty().isEmpty() && workspaceStatus?.strings("conflicts").orEmpty().isEmpty() &&
        (workspaceStatus?.optJSONObject("weight")?.optInt("pending") ?: 0) == 0 &&
        workspaceStatus?.optBoolean("archivePending") != true
    if (!clean) body.add(text("Sync pending changes before preparing an export.", ink = muted))
    val choices = listOf(null to "Export active records and weight", "meals" to "Export archived meals", "workouts" to "Export archived workouts")
    for ((kind, label) in choices) body.add(button(label, subtle = true) {
        read({ if (kind == null) it.export(null) else it.archive(kind, null, true) }) { page ->
            exportKind = kind
            exportPage = page
        }
    }.apply { isEnabled = clean })
    val page = exportPage ?: return@with
    val kind = exportKind
    val allParts = exportParts(page.toString())
    val group = exportId
    card(body, primarySoft) {
        add(heading("Export page ready"))
        for ((index, part) in allParts.withIndex()) add(button(if (allParts.size == 1) "Share JSON page" else "Share part ${index + 1} of ${allParts.size}") {
            val payload = if (allParts.size == 1) part else json("exportId" to group, "index" to index + 1,
                "count" to allParts.size, "payload" to part).toString()
            shareText("Levelmaxing export", payload)
        })
        if (kind == null) {
            val cursor = page.optJSONObject("weight")?.opt("nextCursor") as? String
            if (cursor != null) add(button("Prepare next page", subtle = true) { read({ it.export(cursor) }) { exportPage = it } })
        } else {
            page.optJSONObject("next")?.let { cursor ->
                add(button("Prepare next page", subtle = true) { read({ it.archive(kind, cursor, true) }) { exportPage = it } })
            }
        }
    }
}

private fun exportParts(value: String): List<String> {
    val parts = mutableListOf<String>()
    var start = 0
    while (start < value.length) {
        var end = minOf(start + 48_000, value.length)
        if (end < value.length && Character.isLowSurrogate(value[end])) end--
        parts.add(value.substring(start, end))
        start = end
    }
    return parts
}
