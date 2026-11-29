package org.levelmaxing.kotlin

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import org.json.JSONObject
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal class EncryptedRecords(context: Context) : RecordStore {
    private val root = File(context.noBackupFilesDir, "levelmaxing").apply {
        check(isDirectory || mkdirs())
    }
    private val alias = "levelmaxing.kotlindebug.records.v1"
    private val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

    private fun file(name: String): AtomicFile {
        require(Regex("[a-z0-9-]{1,100}").matches(name))
        return AtomicFile(File(root, "$name.record"))
    }

    private fun key(create: Boolean): SecretKey {
        val stored = keyStore.getKey(alias, null)
        if (stored is SecretKey) return stored
        check(create && (root.list().orEmpty().isEmpty()))
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build())
        }.generateKey()
    }

    override fun read(name: String): JSONObject? {
        val file = file(name)
        if (!file.baseFile.exists() && !File(file.baseFile.path + ".bak").exists()) return null
        val encoded = file.readFully()
        require(encoded.size >= 29 && encoded[0] == 1.toByte())
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(create = false), GCMParameterSpec(128, encoded, 1, 12))
        cipher.updateAAD(name.toByteArray(Charsets.UTF_8))
        return JSONObject(cipher.doFinal(encoded, 13, encoded.size - 13).toString(Charsets.UTF_8))
    }

    override fun write(name: String, document: JSONObject) {
        val file = file(name)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key(create = true))
        check(cipher.iv.size == 12)
        cipher.updateAAD(name.toByteArray(Charsets.UTF_8))
        val encrypted = cipher.doFinal(document.toString().toByteArray(Charsets.UTF_8))
        val output = file.startWrite()
        try {
            output.write(1)
            output.write(cipher.iv)
            output.write(encrypted)
            output.fd.sync()
            file.finishWrite(output)
            // AtomicFile reports rename failures via its internal logger.
            // Read back the authenticated payload before accepting a durable edit.
            check(read(name)?.toString() == document.toString())
        } catch (failure: Exception) {
            file.failWrite(output)
            throw failure
        }
    }

    override fun delete(name: String) {
        val target = file(name)
        target.delete()
        check(!target.baseFile.exists() && !File(target.baseFile.path + ".bak").exists())
    }
}
