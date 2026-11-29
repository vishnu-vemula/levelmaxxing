package org.levelmaxing.kotlin

import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.time.LocalDate
import java.time.format.DateTimeParseException

private val epochPattern = Regex("[A-Za-z0-9_-]{1,80}")
private val revisionPattern = Regex("[1-9][0-9]{0,18}")

internal class WeightLog(private val store: RecordStore, accountId: String, private val api: Transport) {
    private val name = "weight-$accountId"
    private var data = store.read(name) ?: json(
        "deviceId" to newId(), "nextSeq" to 1L, "confirmed" to JSONArray(), "pending" to JSONArray(),
    )

    private fun write(next: JSONObject) {
        store.write(name, next)
        data = next
    }

    fun view(): JSONObject {
        val pending = data.entries("pending")
        val confirmed = data.entries("confirmed").associateBy { it.getString("id") }.toMutableMap()
        pending.forEach { local ->
            confirmed.putIfAbsent(local.getString("id"), local.copy().removeField("request"))
        }
        val records = confirmed.values.sortedByDescending { it.getString("measuredOn") }
        return json("rows" to JSONArray(records), "pending" to pending.size, "attention" to data.optBoolean("attention"))
    }

    fun record(grams: Int, date: String) {
        require(grams in 20_000..450_000 && validDate(date) && date <= LocalDate.now().toString())
        val records = data.entries("pending")
        require(records.size < 500)
        val local = json("id" to newId(), "grams" to grams, "measuredOn" to date)
        write(data.copy().put("pending", JSONArray(records + local)))
    }

    fun refresh() {
        if (data.optBoolean("attention")) return
        try {
            refreshChecked()
        } catch (error: ApiError) {
            if (error.code in setOf("sync_context_changed", "device_context_changed", "registration_required")) {
                write(data.copy().put("attention", true))
            } else if (error.status == 410 && error.code == "cursor_expired") {
                // Keep local intents and wait for a fresh pull instead of replaying an uncertain operation.
                write(data.copy().removeField("cursor"))
                pull()
            } else {
                throw error
            }
        }
    }

    private fun refreshChecked() {
        if (data.optJSONObject("device") == null && data.entries("pending").isNotEmpty()) {
            val id = data.getString("deviceId")
            val device = api.post("v1/devices", json("deviceId" to id).toString())
            val generation = safePositive(device.opt("generation"))
            require(device.opt("deviceId") == id && generation != null && epochPattern.matches(device.getString("epoch")))
            write(data.copy().put("device", json("deviceId" to id, "generation" to generation, "epoch" to device.getString("epoch"))))
        }
        repeat(5) {
            if (data.entries("pending").isEmpty() || data.optBoolean("attention")) return@repeat
            push()
        }
        if (!data.optBoolean("attention")) pull()
    }

    private fun push() {
        val pending = data.entries("pending")
        val first = pending.first()
        val device = data.getJSONObject("device")
        var raw = first.opt("request") as? String
        if (raw == null) {
            val seq = data.getLong("nextSeq")
            val opId = "${device.getString("deviceId")}.${device.getLong("generation")}.$seq"
            val op = json("seq" to seq, "opId" to opId, "type" to "progress.weight.record", "version" to 1,
                "entityId" to first.getString("id"), "expectedVersion" to 0,
                "payload" to json("grams" to first.getInt("grams"), "measuredOn" to first.getString("measuredOn")))
            raw = device.copy().put("ops", JSONArray(listOf(op))).toString()
            val frozen = first.copy().put("request", raw)
            write(data.copy().put("pending", JSONArray(listOf(frozen) + pending.drop(1))).put("nextSeq", seq + 1))
        }
        val operation = JSONObject(raw).entries("ops").single()
        val result = api.post("v1/sync/push", raw).entries("results").single()
        require(result.opt("opId") == operation.getString("opId") && safePositive(result.opt("seq")) == operation.getLong("seq"))
        when (result.getString("status")) {
            "applied" -> {
                require(result.optInt("entityVersion") == 1 && validRevision(result.getString("revision")))
                val accepted = json("id" to first.getString("id"), "grams" to first.getInt("grams"), "measuredOn" to first.getString("measuredOn"))
                val known = data.entries("confirmed").filterNot { it.getString("id") == accepted.getString("id") }
                write(data.copy().put("pending", JSONArray(pending.drop(1))).put("confirmed", JSONArray(known + accepted)))
            }
            "retry" -> throw java.io.IOException("Retry pending weight operation")
            "rejected", "conflict", "sequence_gap", "processed_receipt_expired" -> write(data.copy().put("attention", true))
            else -> error("Unexpected weight receipt")
        }
    }

    private fun pull() {
        repeat(5) {
            val cursor = data.opt("cursor") as? String
            val route = "v1/sync/pull" + if (cursor == null) "" else "?cursor=" + URLEncoder.encode(cursor, "UTF-8")
            val page = api.get(route)
            val epoch = page.getString("epoch")
            val deviceEpoch = data.optJSONObject("device")?.optString("epoch")
            val cachedEpoch = data.opt("epoch") as? String
            require(epochPattern.matches(epoch))
            if ((deviceEpoch != null && deviceEpoch != epoch) || (cachedEpoch != null && cachedEpoch != epoch)) {
                write(data.copy().put("attention", true))
                return
            }
            val nextCursor = page.getString("nextCursor")
            require(nextCursor.isNotBlank() && nextCursor.length <= 1024 && page.opt("hasMore") is Boolean)
            val byId = data.entries("confirmed").associateBy { it.getString("id") }.toMutableMap()
            var last = 0L
            val groups = page.entries("groups")
            require(groups.size <= 100)
            for (group in groups) {
                val revision = group.getString("revision")
                val items = group.entries("items")
                require(validRevision(revision) && revision.toLong() > last && items.size in 1..50)
                last = revision.toLong()
                for (item in items) {
                    val id = item.getString("id")
                    val value = item.getJSONObject("view")
                    val grams = safePositive(value.opt("grams"))
                    val date = value.getString("measuredOn")
                    require(validUuid(id) && item.opt("type") == "progress.weight" && item.optInt("version") == 1)
                    require(grams != null && grams in 20_000..450_000 && validDate(date))
                    byId[id] = json("id" to id, "grams" to grams, "measuredOn" to date)
                }
            }
            write(data.copy().put("confirmed", JSONArray(byId.values)).put("cursor", nextCursor).put("epoch", epoch))
            if (!page.getBoolean("hasMore")) return
        }
    }
}

private fun JSONObject.removeField(key: String): JSONObject = apply { remove(key) }
private fun validRevision(raw: String) = revisionPattern.matches(raw) && raw.toLongOrNull() != null
private fun safePositive(input: Any?): Long? = (input as? Number)?.let {
    val integral = it.toLong()
    integral.takeIf { value -> value in 1..9_007_199_254_740_991L && value.toDouble() == it.toDouble() }
}
internal fun validDate(raw: String): Boolean = try {
    raw.length == 10 && !raw.startsWith("0000") && LocalDate.parse(raw).toString() == raw
} catch (_: DateTimeParseException) {
    false
}
