package com.chenlin.chenvpsunion

import android.app.KeyguardManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK
import androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.util.concurrent.Executors

@CapacitorPlugin(name = "OfflineNotes")
class OfflineNotesPlugin : Plugin() {
    private val storage by lazy { OfflineStore(context.applicationContext) }
    private val worker = Executors.newSingleThreadExecutor()
    private var prompt: BiometricPrompt? = null

    private fun run(call: PluginCall, block: () -> JSObject) {
        worker.execute {
            try {
                call.resolve(block())
            } catch (_: Exception) {
                call.reject("离线存储操作失败，请检查服务地址和同步状态")
            }
        }
    }

    @PluginMethod
    fun status(call: PluginCall) = run(call) { storage.status() }

    @PluginMethod
    fun configure(call: PluginCall) {
        val address = call.getString("serverUrl") ?: storage.url
        val locked = call.getBoolean("locked") ?: storage.locked
        val change = {
            run(call) {
                storage.configure(address, locked)
                storage.status()
            }
        }
        val keyguard = context.getSystemService(KeyguardManager::class.java)
        if (storage.locked && !locked && keyguard.isDeviceSecure) {
            authenticate(call, change)
        } else {
            change()
        }
    }

    @PluginMethod
    fun saveSession(call: PluginCall) = run(call) {
        storage.saveSession(call.getString("email").orEmpty(), call.getString("refreshToken").orEmpty())
        JSObject()
    }

    @PluginMethod
    fun session(call: PluginCall) = run(call) { storage.session() }

    @PluginMethod
    fun apply(call: PluginCall) = run(call) {
        val data = call.data
        storage.apply(data.getJSONArray("items"), data.getJSONArray("directory"), data.getLong("cursor"), data.optBoolean("full"))
        storage.status()
    }

    @PluginMethod
    fun clear(call: PluginCall) = run(call) {
        storage.clear(call.getBoolean("logout") == true)
        JSObject()
    }

    @PluginMethod
    fun read(call: PluginCall) {
        val decrypt = { run(call) { storage.read() } }
        if (storage.locked) authenticate(call, decrypt) else decrypt()
    }

    private fun authenticate(call: PluginCall, onSuccess: () -> Unit) {
        activity.runOnUiThread {
            if (prompt != null) {
                call.reject("请完成当前的身份验证")
                return@runOnUiThread
            }
            val callback = object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                    prompt = null
                    onSuccess()
                }

                override fun onAuthenticationError(code: Int, message: CharSequence) {
                    prompt = null
                    call.reject(message.toString(), "locked")
                }
            }
            val info = BiometricPrompt.PromptInfo.Builder()
                .setTitle("验证身份")
                .setSubtitle("使用生物识别或屏幕锁验证身份")
                .setAllowedAuthenticators(BIOMETRIC_WEAK or DEVICE_CREDENTIAL)
                .build()
            prompt = BiometricPrompt(activity, ContextCompat.getMainExecutor(context), callback)
            prompt?.authenticate(info)
        }
    }

    override fun handleOnDestroy() {
        prompt?.cancelAuthentication()
        worker.execute { storage.close() }
        worker.shutdown()
        super.handleOnDestroy()
    }
}
