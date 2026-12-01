package org.levelmaxing.app

import android.os.CancellationSignal
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CredentialManagerCallback
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.GetCredentialResponse
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.ClearCredentialException
import androidx.credentials.exceptions.GetCredentialException
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential

class GoogleSignInModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    companion object { const val NAME = "LevelmaxingGoogle" }

    override fun getName() = NAME

    @ReactMethod
    fun clearSession(promise: Promise) {
        CredentialManager.create(context).clearCredentialStateAsync(
            ClearCredentialStateRequest(), null, ContextCompat.getMainExecutor(context),
            object : CredentialManagerCallback<Void?, ClearCredentialException> {
                override fun onResult(result: Void?) { promise.resolve(null) }
                override fun onError(e: ClearCredentialException) {
                    promise.reject("google/unavailable", "Could not clear the Google sign-in session.")
                }
            })
    }

    @ReactMethod
    fun chooseAccount(clientId: String, promise: Promise) {
        val activity = context.currentActivity
        if (activity == null) {
            promise.reject("google/unavailable", "Open Levelmaxing to sign in.")
            return
        }
        val executor = ContextCompat.getMainExecutor(activity)
        executor.execute {
            try {
                val option = GetSignInWithGoogleOption.Builder(clientId).build()
                val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
                CredentialManager.create(activity).getCredentialAsync(activity, request, CancellationSignal(), executor,
                    object : CredentialManagerCallback<GetCredentialResponse, GetCredentialException> {
                        override fun onResult(result: GetCredentialResponse) {
                            val credential = result.credential
                            if (credential !is CustomCredential || credential.type != GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
                                promise.reject("google/unavailable", "Google sign-in was unavailable.")
                                return
                            }
                            try { promise.resolve(GoogleIdTokenCredential.createFrom(credential.data).idToken) }
                            catch (_: Exception) { promise.reject("google/unavailable", "Google sign-in could not finish.") }
                        }
                        override fun onError(e: GetCredentialException) {
                            val code = if (e is GetCredentialCancellationException) "google/cancelled" else "google/unavailable"
                            promise.reject(code, "Google sign-in did not finish.")
                        }
                    })
            } catch (_: Exception) { promise.reject("google/unavailable", "Google sign-in could not start.") }
        }
    }
}
