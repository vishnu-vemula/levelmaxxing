package org.levelmaxing.kotlin

import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.Proxy
import java.net.URL
import java.util.UUID

internal val sections = listOf("profile", "training", "nutrition", "journal")
internal const val emptyTag = "0000000000000000000000000000000000000000000000000000000000000000"
private const val maxBodyBytes = 256 * 1024
private val accountIdPattern = Regex("[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")
private val tagPattern = Regex("[0-9a-f]{64}")
private val loopbackHosts = setOf("127.0.0.1", "10.0.2.2")

internal fun json(vararg fields: Pair<String, Any?>): JSONObject =
    JSONObject().apply { fields.forEach { (name, value) -> put(name, value ?: JSONObject.NULL) } }

internal fun JSONObject.entries(key: String): List<JSONObject> =
    optJSONArray(key)?.let { array -> List(array.length()) { index -> array.getJSONObject(index) } }.orEmpty()

internal fun JSONObject.strings(key: String): List<String> =
    optJSONArray(key)?.let { array -> List(array.length()) { index -> array.getString(index) } }.orEmpty()

internal fun JSONObject.copy(): JSONObject = JSONObject(toString())
internal fun newId(): String = UUID.randomUUID().toString()

internal class ApiError(val status: Int, val code: String = "") : IOException()
internal fun validUuid(id: String) = accountIdPattern.matches(id)

internal interface Transport {
    fun get(path: String): JSONObject
    fun post(path: String, body: String): JSONObject
}

internal class LocalApi(private val host: String, private val token: String) : Transport {
    init {
        require(host in loopbackHosts)
        require(token.length in 1..8192 && token.none { it <= ' ' || it >= '\u007f' })
    }

    override fun get(path: String) = request(path, null)
    override fun post(path: String, body: String) = request(path, body)

    private fun request(path: String, body: String?): JSONObject {
        require(path.startsWith("v1/") && !path.contains('#'))
        val connection = URL("http://$host:4321/$path").openConnection(Proxy.NO_PROXY) as HttpURLConnection
        try {
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 8000
            connection.readTimeout = 8000
            connection.setRequestProperty("Accept", "application/json")
            connection.setRequestProperty("Authorization", "Bearer $token")
            if (body != null) {
                val bytes = body.toByteArray(Charsets.UTF_8)
                connection.requestMethod = "POST"
                connection.doOutput = true
                connection.setFixedLengthStreamingMode(bytes.size)
                connection.setRequestProperty("Content-Type", "application/json")
                connection.outputStream.use { it.write(bytes) }
            }
            val status = connection.responseCode
            if (status !in 200..299) {
                val info = runCatching {
                    connection.errorStream?.bufferedReader()?.use { reader ->
                        val buffer = CharArray(4096)
                        val read = reader.read(buffer)
                        if (read > 0) JSONObject(String(buffer, 0, read)).optString("code") else null
                    }
                }.getOrNull().orEmpty()
                throw ApiError(status, info)
            }
            return connection.inputStream.use { stream ->
                val buffer = ByteArray(8192)
                val output = ByteArrayOutputStream()
                while (true) {
                    val size = stream.read(buffer)
                    if (size < 0) break
                    require(output.size() + size <= 3 * 1024 * 1024)
                    output.write(buffer, 0, size)
                }
                JSONObject(output.toString(Charsets.UTF_8.name()))
            }
        } finally {
            connection.disconnect()
        }
    }
}

internal interface RecordStore {
    fun read(name: String): JSONObject?
    fun write(name: String, document: JSONObject)
    fun delete(name: String)
}

internal class Workspace(private val storage: RecordStore, accountId: String, private val api: Transport) {
    init { require(accountIdPattern.matches(accountId)) }

    private val name = "workspace-$accountId"
    private var data = storage.read(name) ?: JSONObject()

    private fun replica(section: String): JSONObject {
        require(section in sections)
        return data.optJSONObject(section) ?: json("version" to 0L, "tag" to emptyTag)
    }

    fun view(): JSONObject = json(
        "values" to JSONObject().apply {
            sections.forEach { section -> put(section, replica(section).optJSONObject("local") ?: JSONObject.NULL) }
        },
        "pending" to JSONArray(sections.filter { replica(it).has("pending") }),
        "conflicts" to JSONArray(sections.filter { replica(it).has("conflict") }),
        "archivePending" to data.has("archivePending"),
        "archiveResult" to (data.opt("archiveResult") as? String),
    )

    private fun commit(next: JSONObject) {
        storage.write(name, next)
        data = next
    }

    private fun set(section: String, replica: JSONObject) = commit(data.copy().put(section, replica))

    fun save(section: String, input: JSONObject, expected: JSONObject?) {
        val previous = replica(section)
        val moving = data.optJSONObject("archivePending")?.optString("kind")
        val affected = when (moving) { "meals" -> "nutrition"; "workouts" -> "training"; else -> null }
        require(section != affected) { "Sync the pending archive move before editing this section." }
        require(sameJson(previous.optJSONObject("local"), expected)) { "This section changed. Reopen the editor." }
        require(!previous.has("conflict")) { "Resolve the sync conflict before saving this section." }
        val local = input.copy()
        requireWorkspaceValue(section, local)
        if (sameJson(previous.optJSONObject("local"), local)) return
        require(command(section, 9_007_199_254_740_991, local).toByteArray().size <= maxBodyBytes) {
            "This section is full. Remove older entries before adding more."
        }
        val next = previous.copy().put("local", local)
        if (!next.has("pending")) queue(section, next)
        set(section, next)
    }

    private fun command(section: String, version: Long, value: JSONObject): String =
        json("section" to section, "expect" to version, "operationId" to newId(), "value" to value).toString()

    private fun queue(section: String, replica: JSONObject) {
        val raw = command(section, replica.getLong("version"), replica.getJSONObject("local"))
        val known = JSONObject.quote(replica.getString("tag"))
        // Persist the exact body before transport so a lost response replays the same operation.
        replica.put("pending", "{\"command\":$raw,\"known\":$known}")
    }

    fun refresh() {
        flushHistory()
        for (section in sections) {
            repeat(2) {
                if (replica(section).has("pending")) flush(section)
            }
        }
        val eligible = sections.filterNot { replica(it).has("pending") }
        if (eligible.isEmpty()) return
        val queries = eligible.map { section ->
            val current = replica(section)
            json("section" to section, "known" to current.getString("tag"))
        }
        val remote = api.post("v1/workspace/batch", json("sections" to JSONArray(queries)).toString())
        val entries = remote.entries("sections")
        require(entries.map { it.getString("section") } == eligible)
        entries.forEach { entry ->
            val section = entry.getString("section")
            val previous = replica(section)
            val tag = entry.getString("tag")
            require(tagPattern.matches(tag))
            if (tag == previous.getString("tag")) {
                require(entry.has("snapshot") && entry.isNull("snapshot"))
                return@forEach
            }
            val snapshot = entry.getJSONObject("snapshot")
            requireSnapshot(section, snapshot, tag)
            if (previous.has("conflict")) {
                set(section, previous.copy().put("conflict", snapshot.copy().put("tag", tag)))
            } else {
                accept(section, snapshot, tag)
            }
        }
    }

    fun moveHistory(kind: String, action: String, rows: List<JSONObject>) {
        require(!data.has("archivePending"))
        require(kind == "meals" || kind == "workouts")
        require(action == "archive" || action == "restore")
        require(rows.size in 1..20)
        val selected = rows.map { it.getString("id") }
        require(selected.all { recordId.matches(it) } && selected.toSet().size == selected.size)
        val section = if (kind == "meals") "nutrition" else "training"
        val current = replica(section)
        require(!current.has("pending") && !current.has("conflict") && current.getLong("version") > 0L)
        val position = readRemote(section)
        require(position.getLong("version") == current.getLong("version") && position.getString("tag") == current.getString("tag"))
        val command = json("action" to action, "kind" to kind, "ids" to JSONArray(selected), "operationId" to newId(),
            "expectVersion" to current.getLong("version"), "known" to current.getString("tag"))
        if (action == "restore") {
            val tags = rows.map { it.getString("tag") }
            require(tags.all { tagPattern.matches(it) })
            command.put("recordTags", JSONArray(tags))
        } else {
            val list = if (kind == "meals") "meals" else "history"
            val indexed = current.getJSONObject("local").entries(list).associateBy { it.getString("id") }
            require(rows.all { sameJson(it, indexed[it.getString("id")]) })
        }
        commit(data.copy().put("archivePending", json("kind" to kind, "body" to command.toString())).apply { remove("archiveResult") })
    }

    private fun flushHistory() {
        val pending = data.optJSONObject("archivePending") ?: return
        val raw = pending.getString("body")
        val command = JSONObject(raw)
        val response = api.post("v1/history/move", raw)
        val result = response.getString("outcome")
        val tag = response.getString("tag")
        val version = response.getLong("version")
        val moved = response.getInt("moved")
        require(tagPattern.matches(tag) && version >= 0 && (tag == emptyTag) == (version == 0L))
        when (result) {
            "applied" -> require(moved == command.strings("ids").size && version == command.getLong("expectVersion") + 1)
            "conflict", "missing", "capacity" -> require(moved == 0)
            else -> error("Unexpected archive outcome")
        }
        commit(data.copy().apply { remove("archivePending"); put("archiveResult", result) })
    }

    private fun flush(section: String) {
        val previous = replica(section)
        val raw = previous.getString("pending")
        val sent = JSONObject(raw).getJSONObject("command")
        val result = api.post("v1/workspace/save-checked", raw)
        val snapshot = result.getJSONObject("snapshot")
        when (result.getString("outcome")) {
            "applied" -> {
                val value = snapshot.getJSONObject("value")
                val version = snapshot.getLong("version")
                val tag = result.optString("tag", "")
                require(version == sent.getLong("expect") + 1 && sameJson(sent.getJSONObject("value"), value))
                requireSnapshot(section, snapshot, tag)
                val next = json("version" to version, "tag" to tag, "local" to previous.getJSONObject("local"))
                if (!sameJson(value, next.getJSONObject("local"))) queue(section, next)
                set(section, next)
            }
            "conflict" -> {
                val entry = readRemote(section)
                set(section, previous.copy().apply {
                    remove("pending")
                    put("conflict", entry)
                })
            }
            else -> error("Unexpected save response")
        }
    }

    private fun readRemote(section: String): JSONObject {
        val query = json("section" to section, "known" to null)
        val entry = api.post("v1/workspace/batch", json("sections" to JSONArray(listOf(query))).toString())
            .entries("sections").single()
        require(entry.getString("section") == section)
        val snapshot = entry.getJSONObject("snapshot")
        val tag = entry.getString("tag")
        requireSnapshot(section, snapshot, tag)
        return snapshot.copy().put("tag", tag)
    }

    fun resolve(section: String, keepLocal: Boolean) {
        val previous = replica(section)
        val remote = readRemote(section)
        require(sameJson(previous.optJSONObject("conflict"), remote)) {
            set(section, previous.copy().put("conflict", remote))
            "The remote version changed. Review the conflict again."
        }
        val tag = remote.getString("tag")
        if (!keepLocal) {
            accept(section, remote, tag)
            return
        }
        val next = json("version" to remote.getLong("version"), "tag" to tag, "local" to previous.getJSONObject("local"))
        if (!sameJson(remote.optJSONObject("value"), next.getJSONObject("local"))) queue(section, next)
        set(section, next)
    }

    private fun accept(section: String, snapshot: JSONObject, tag: String) {
        val value = snapshot.optJSONObject("value")
        set(section, json("version" to snapshot.getLong("version"), "tag" to tag, "local" to value))
    }

    private fun requireSnapshot(section: String, snapshot: JSONObject, tag: String) {
        val version = snapshot.get("version")
        require(version is Number && version.toDouble() == version.toLong().toDouble())
        require(version.toLong() in 0..9_007_199_254_740_991)
        require(snapshot.has("value") && (snapshot.isNull("value") || snapshot.optJSONObject("value") != null))
        require(tagPattern.matches(tag) && (tag == emptyTag) == (version.toLong() == 0L))
        require((version.toLong() == 0L) == snapshot.isNull("value"))
        snapshot.optJSONObject("value")?.let { requireWorkspaceValue(section, it) }
    }
}

private fun sameJson(left: Any?, right: Any?): Boolean = when {
    left is JSONObject && right is JSONObject -> left.length() == right.length() &&
        left.keys().asSequence().all { right.has(it) && sameJson(left.get(it), right.get(it)) }
    left is JSONArray && right is JSONArray -> left.length() == right.length() &&
        (0 until left.length()).all { sameJson(left.get(it), right.get(it)) }
    left is Number && right is Number -> left.toDouble() == right.toDouble()
    else -> left == right
}

internal fun verifyAccount(api: Transport): String {
    val accountId = api.get("v1/session").get("accountId")
    require(accountId is String && accountIdPattern.matches(accountId))
    return accountId
}
