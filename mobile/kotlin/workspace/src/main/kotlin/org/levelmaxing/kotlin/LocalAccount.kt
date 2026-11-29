package org.levelmaxing.kotlin

import org.json.JSONObject
import java.io.IOException

internal class LocalAccount(private val storage: RecordStore, private val host: String) {
    init { require(host == "127.0.0.1" || host == "10.0.2.2") }
    private val vault = "session-${host.replace('.', '-')}"
    private var workspace: Workspace? = null
    private var weight: WeightLog? = null
    private var accountViews: AccountViews? = null
    fun views(): AccountViews = requireNotNull(accountViews)

    fun open(): JSONObject? {
        val saved = storage.read(vault) ?: return null
        val api = LocalApi(host, saved.getString("token"))
        val expected = saved.getString("accountId")
        try {
            if (verifyAccount(api) != expected) {
                signOut()
                return null
            }
        } catch (failure: ApiError) {
            if (failure.status == 401 || failure.status == 403) {
                signOut()
                return null
            }
            if (failure.status < 500) throw failure
        } catch (_: IOException) {
            // A verified development account may reopen its own records offline.
        }
        workspace = Workspace(storage, expected, api)
        weight = WeightLog(storage, expected, api)
        accountViews = AccountViews(api)
        return refresh()
    }

    fun signIn(token: String): JSONObject {
        val cleaned = token.trim()
        val api = LocalApi(host, cleaned)
        val accountId = verifyAccount(api)
        val selected = Workspace(storage, accountId, api)
        val weightLog = WeightLog(storage, accountId, api)
        storage.write(vault, json("token" to cleaned, "accountId" to accountId))
        workspace = selected
        weight = weightLog
        accountViews = AccountViews(api)
        return refresh()
    }

    fun save(section: String, input: JSONObject, expected: JSONObject?): JSONObject {
        val active = requireNotNull(workspace)
        active.save(section, input, expected)
        return refresh()
    }

    fun resolve(section: String, keepLocal: Boolean): JSONObject {
        requireNotNull(workspace).resolve(section, keepLocal)
        return refresh()
    }

    fun refresh(): JSONObject {
        val active = requireNotNull(workspace)
        val progress = requireNotNull(weight)
        val status = try {
            active.refresh()
            progress.refresh()
            "online"
        } catch (failure: ApiError) {
            if (failure.status == 401 || failure.status == 403) {
                signOut()
                return json("status" to "signed-out")
            }
            "offline"
        } catch (_: IOException) {
            "offline"
        } catch (_: IllegalArgumentException) {
            "unavailable"
        } catch (_: org.json.JSONException) {
            "unavailable"
        }
        return active.view().put("status", status).put("weight", progress.view())
    }

    fun recordWeight(grams: Int, date: String): JSONObject {
        requireNotNull(weight).record(grams, date)
        return refresh()
    }

    fun moveHistory(kind: String, action: String, rows: List<JSONObject>): JSONObject {
        requireNotNull(workspace).moveHistory(kind, action, rows)
        return refresh()
    }

    fun signOut() {
        storage.delete(vault)
        workspace = null
        weight = null
        accountViews = null
    }
}
