package org.levelmaxing.kotlin

import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException

private class MemoryRecords : RecordStore {
    private val rows = mutableMapOf<String, String>()
    override fun read(name: String) = rows[name]?.let(::JSONObject)
    override fun write(name: String, document: JSONObject) { rows[name] = document.toString() }
    override fun delete(name: String) { rows.remove(name) }
}

private class Fixture(private val process: Process) : AutoCloseable {
    private val input = process.inputStream.bufferedReader()
    private val output = process.outputStream.bufferedWriter()

    fun transport(actor: String) = object : Transport {
        override fun get(path: String) = call(actor, path, null)
        override fun post(path: String, body: String) = call(actor, path, body)
    }

    private fun call(actor: String, path: String, body: String?): JSONObject {
        output.write(json("actor" to actor, "path" to path, "body" to body).toString())
        output.newLine()
        output.flush()
        val result = JSONObject(checkNotNull(input.readLine()))
        val data = result.getJSONObject("data")
        val status = result.getInt("status")
        if (status !in 200..299) throw ApiError(status, data.optString("code"))
        return data
    }

    override fun close() {
        output.close()
        input.close()
        process.destroy()
    }
}

private class DropReceipt(private val api: Transport, private val route: String) : Transport by api {
    val sent = mutableListOf<String>()

    override fun post(path: String, body: String): JSONObject {
        val result = api.post(path, body)
        if (path == route) {
            sent.add(body)
            if (sent.size == 1) throw IOException("Dropped synthetic response after commit")
        }
        return result
    }
}

private fun profile(name: String) = emptyProfile().apply {
    put("name", name)
    put("goal", "Get stronger")
    put("experience", "Beginner")
    put("equipment", JSONArray(listOf("Dumbbells")))
    put("weekdays", JSONArray(listOf("Mon")))
    put("minutes", 45)
    put("muscles", JSONArray(listOf("Chest")))
    put("calories", 2200)
    put("onboarded", true)
}

fun main(args: Array<String>) {
    val node = args.singleOrNull() ?: "node"
    Fixture(ProcessBuilder(node, "scripts/kotlin-journey-handler.mjs")
        .redirectError(ProcessBuilder.Redirect.INHERIT).start()).use { fixture ->
        val first = fixture.transport("first")
        val second = fixture.transport("second")
        val firstId = verifyAccount(first)
        val secondId = verifyAccount(second)
        check(firstId != secondId)
        check(barcode("4006381333931") == "4006381333931" && barcode("4006381333932") == null)
        val denied = runCatching { verifyAccount(fixture.transport("invalid")) }.exceptionOrNull()
        check(denied is ApiError && denied.status == 401)

        val primaryDisk = MemoryRecords()
        val secondaryDisk = MemoryRecords()
        val connection = DropReceipt(first, "v1/workspace/save-checked")
        val one = Workspace(primaryDisk, firstId, connection)
        val two = Workspace(secondaryDisk, firstId, first)
        val checkpoint = profileCheckpoint(emptyProfile(), profile("Fixture"), 0)
        one.save("profile", checkpoint, null)
        check(runCatching { one.refresh() }.exceptionOrNull() is IOException)
        val restarted = Workspace(primaryDisk, firstId, connection)
        check(resumableStep(restarted.value("profile")) == 1)
        restarted.save("profile", profile("Fixture"), checkpoint)
        restarted.refresh()
        check(connection.sent.size == 3 && connection.sent[0] == connection.sent[1] && connection.sent[1] != connection.sent[2])
        two.refresh()
        check(two.value("profile")?.getBoolean("onboarded") == true)

        val training = emptyTraining().put("programs", JSONArray(listOf(starterProgram("Dumbbell full body"))))
        restarted.save("training", training, null)
        val breakfast = json("id" to newId(), "name" to "Fixture breakfast", "date" to "2026-11-26",
            "meal" to "Breakfast", "quantity" to 1, "unit" to "serving", "source" to "Manual entry",
            "macros" to json("calories" to 400, "protein" to 20, "carbs" to 42, "fat" to 11))
        restarted.save("nutrition", replaceItem(emptyNutrition(), "meals", breakfast), null)
        restarted.refresh()
        two.refresh()
        check(two.value("training")?.entries("programs")?.size == 1)
        check(two.value("nutrition")?.entries("meals")?.single()?.optString("id") == breakfast.optString("id"))
        val malformed = breakfast.copy().put("date", "2026-02-30")
        check(runCatching {
            restarted.save("nutrition", replaceItem(emptyNutrition(), "meals", malformed), restarted.value("nutrition"))
        }.exceptionOrNull() is IllegalArgumentException)
        val views = AccountViews(first)
        check(views.library("training", "Training").entries("cards").single().getString("id") == "training-log")
        check(views.guide("food-label").getJSONObject("guide").strings("steps").size == 3)

        val archiveConnection = DropReceipt(first, "v1/history/move")
        val archive = Workspace(primaryDisk, firstId, archiveConnection)
        archive.moveHistory("meals", "archive", listOf(breakfast))
        check(runCatching { archive.refresh() }.exceptionOrNull() is IOException)
        check(archive.view().getBoolean("archivePending"))
        val recoveredArchive = Workspace(primaryDisk, firstId, archiveConnection)
        recoveredArchive.refresh()
        check(archiveConnection.sent.size == 2 && archiveConnection.sent[0] == archiveConnection.sent[1])
        val archived = views.archive("meals", null).entries("rows").single()
        check(archived.getString("id") == breakfast.getString("id"))
        check(AccountViews(second).archive("meals", null).entries("rows").isEmpty())
        recoveredArchive.moveHistory("meals", "restore", listOf(archived))
        recoveredArchive.refresh()
        check(views.archive("meals", null).entries("rows").isEmpty())
        check(views.export(null).getJSONObject("workspace").getJSONObject("nutrition")
            .getJSONObject("value").entries("meals").single().getString("id") == breakfast.getString("id"))

        val baseline = recoveredArchive.value("profile")
        two.save("profile", profile("Remote edit"), two.value("profile"))
        two.refresh()
        recoveredArchive.save("profile", profile("Local edit"), baseline)
        recoveredArchive.refresh()
        check(recoveredArchive.view().strings("conflicts") == listOf("profile"))
        check(recoveredArchive.value("profile")?.optString("name") == "Local edit")
        recoveredArchive.resolve("profile", keepLocal = false)
        check(recoveredArchive.value("profile")?.optString("name") == "Remote edit")
        val isolated = Workspace(primaryDisk, secondId, second)
        isolated.refresh()
        check(isolated.value("profile") == null && isolated.value("nutrition") == null)

        val weightConnection = DropReceipt(first, "v1/sync/push")
        val weight = WeightLog(primaryDisk, firstId, weightConnection)
        weight.record(81_200, "2026-11-26")
        check(runCatching { weight.refresh() }.exceptionOrNull() is IOException)
        val recovered = WeightLog(primaryDisk, firstId, weightConnection)
        check(recovered.view().getInt("pending") == 1)
        recovered.refresh()
        check(weightConnection.sent.size == 2 && weightConnection.sent[0] == weightConnection.sent[1])
        check(recovered.view().getInt("pending") == 0)
        val peer = WeightLog(secondaryDisk, firstId, first)
        peer.refresh()
        check(peer.view().entries("rows").single().getInt("grams") == 81_200)
        val other = WeightLog(primaryDisk, secondId, second)
        other.refresh()
        check(other.view().entries("rows").isEmpty())
        check(runCatching { weight.record(19_999, "2026-11-26") }.exceptionOrNull() is IllegalArgumentException)
        println("Kotlin client journey passed: auth, onboarding restart, training and food, validation, library, archive/restore, export, workspace conflict, weight, exact replay, account isolation.")
    }
}

private fun Workspace.value(section: String) = view().getJSONObject("values").optJSONObject(section)
