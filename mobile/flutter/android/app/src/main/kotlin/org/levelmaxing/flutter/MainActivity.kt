package org.levelmaxing.flutter

import android.content.pm.ApplicationInfo
import android.content.Intent
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import org.json.JSONObject
import org.levelmaxing.kotlin.EncryptedRecords
import org.levelmaxing.kotlin.LocalAccount
import org.levelmaxing.kotlin.newId
import org.levelmaxing.kotlin.starterProgram
import java.util.concurrent.Executors

class MainActivity : FlutterActivity() {
    private val worker = Executors.newSingleThreadExecutor()
    private var channel: MethodChannel? = null
    private var account: LocalAccount? = null

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        channel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "org.levelmaxing.flutter/workspace").apply {
            setMethodCallHandler(::handle)
        }
    }

    private fun handle(call: MethodCall, reply: MethodChannel.Result) {
        if (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE == 0) {
            reply.error("build_unconfigured", "This build has no configured sign-in service.", null)
            return
        }
        if (call.method == "shareText") {
            val title = call.argument<String>("title").orEmpty()
            val text = call.argument<String>("text").orEmpty()
            if (title.length > 120 || text.isBlank() || text.length > 100_000) {
                reply.error("share_unavailable", "The text cannot be shared.", null)
                return
            }
            startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_SUBJECT, title)
                putExtra(Intent.EXTRA_TEXT, text)
            }, title))
            reply.success(null)
            return
        }
        worker.execute {
            val completed = runCatching {
                when (call.method) {
                    "open" -> {
                        val host = requireNotNull(call.argument<String>("host"))
                        val next = LocalAccount(EncryptedRecords(applicationContext), host)
                        account = next
                        next.open()?.toString()
                    }
                    "signIn" -> requireNotNull(account).signIn(requireNotNull(call.argument<String>("token"))).toString()
                    "signOut" -> requireNotNull(account).signOut().let { null }
                    "refresh" -> requireNotNull(account).refresh().toString()
                    "recordWeight" -> requireNotNull(account).recordWeight(
                        requireNotNull(call.argument<Int>("grams")), requireNotNull(call.argument<String>("date")),
                    ).toString()
                    "library" -> requireNotNull(account).views().library(call.argument<String>("query").orEmpty(), call.argument<String>("category")).toString()
                    "guide" -> requireNotNull(account).views().guide(requireNotNull(call.argument<String>("id"))).toString()
                    "archive" -> requireNotNull(account).views().archive(
                        requireNotNull(call.argument<String>("kind")),
                        call.argument<String>("before")?.let(::JSONObject),
                        call.argument<Boolean>("export") == true,
                    ).toString()
                    "export" -> requireNotNull(account).views().export(call.argument<String>("cursor")).toString()
                    "archiveMove" -> requireNotNull(account).moveHistory(
                        requireNotNull(call.argument<String>("kind")), requireNotNull(call.argument<String>("action")),
                        listOf(JSONObject(requireNotNull(call.argument<String>("row")))),
                    ).toString()
                    "resolve" -> requireNotNull(account).resolve(
                        requireNotNull(call.argument<String>("section")), call.argument<Boolean>("keepLocal") == true,
                    ).toString()
                    "save" -> requireNotNull(account).save(
                        requireNotNull(call.argument<String>("section")),
                        JSONObject(requireNotNull(call.argument<String>("input"))),
                        call.argument<String>("expected")?.let(::JSONObject),
                    ).toString()
                    "starterProgram" -> starterProgram(requireNotNull(call.argument<String>("name"))).toString()
                    "id" -> newId()
                    else -> error("Unknown request")
                }
            }
            runOnUiThread {
                completed.fold(reply::success) { reply.error("workspace_unavailable", "The workspace request did not finish.", null) }
            }
        }
    }

    override fun cleanUpFlutterEngine(flutterEngine: FlutterEngine) {
        channel?.setMethodCallHandler(null)
        channel = null
        super.cleanUpFlutterEngine(flutterEngine)
    }

    override fun onDestroy() {
        worker.shutdownNow()
        super.onDestroy()
    }
}
