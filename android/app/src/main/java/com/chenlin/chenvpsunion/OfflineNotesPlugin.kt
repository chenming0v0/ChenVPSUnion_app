package com.chenlin.chenvpsunion

import android.app.KeyguardManager
import android.os.Build
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_STRONG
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

    @PluginMethod
    fun biometricStatus(call: PluginCall) = run(call) {
        val email = call.getString("email").orEmpty()
        val mgr = BiometricManager.from(context)
        val canAuth = mgr.canAuthenticate(BIOMETRIC_STRONG or BIOMETRIC_WEAK or DEVICE_CREDENTIAL)
        val available = canAuth != BiometricManager.BIOMETRIC_ERROR_NO_HARDWARE &&
            canAuth != BiometricManager.BIOMETRIC_ERROR_HW_UNAVAILABLE &&
            canAuth != BiometricManager.BIOMETRIC_ERROR_UNSUPPORTED
        val enrolled = canAuth == BiometricManager.BIOMETRIC_SUCCESS
        val hasKey = email.isNotBlank() && BiometricKey.hasKey(email)
        JSObject()
            .put("available", available)
            .put("enrolled", enrolled)
            .put("hasKey", hasKey)
            .put("deviceModel", Build.MODEL ?: "Android")
    }

    @PluginMethod
    fun confirmBiometric(call: PluginCall) {
        val title = call.getString("title") ?: "验证身份"
        val subtitle = call.getString("subtitle") ?: "使用生物识别或屏幕锁验证身份"
        authenticate(call, title, subtitle) {
            call.resolve(JSObject().put("verified", true))
        }
    }

    @PluginMethod
    fun registerBiometricKey(call: PluginCall) {
        val email = call.getString("email").orEmpty()
        val challenge = call.getString("challenge").orEmpty()
        if (email.isBlank() || challenge.isBlank()) {
            call.reject("缺少邮箱或挑战参数")
            return
        }
        authenticate(call, "绑定生物识别通行密钥", "请验证指纹或面容以创建硬件安全密钥") {
            run(call) {
                val publicKey = BiometricKey.publicKeySpkiBase64(email)
                val signature = BiometricKey.sign(email, challenge.toByteArray(Charsets.UTF_8))
                JSObject()
                    .put("publicKey", publicKey)
                    .put("signature", signature)
                    .put("keyId", BiometricKey.keyId(email))
                    .put("deviceModel", Build.MODEL ?: "Android")
            }
        }
    }

    @PluginMethod
    fun signBiometricChallenge(call: PluginCall) {
        val email = call.getString("email").orEmpty()
        val challenge = call.getString("challenge").orEmpty()
        if (email.isBlank() || challenge.isBlank()) {
            call.reject("缺少邮箱或挑战参数")
            return
        }
        if (!BiometricKey.hasKey(email)) {
            call.reject("本机尚未绑定该账号的生物识别密钥", "no_key")
            return
        }
        authenticate(call, "验证生物指纹登录", "使用本机生物识别完成身份验证") {
            run(call) {
                val signature = BiometricKey.sign(email, challenge.toByteArray(Charsets.UTF_8))
                JSObject()
                    .put("signature", signature)
                    .put("keyId", BiometricKey.keyId(email))
            }
        }
    }

    @PluginMethod
    fun deleteBiometricKey(call: PluginCall) = run(call) {
        val email = call.getString("email").orEmpty()
        if (email.isNotBlank()) BiometricKey.deleteKey(email)
        JSObject()
    }

    @PluginMethod
    fun saveOfflineSeed(call: PluginCall) = run(call) {
        val email = call.getString("email").orEmpty()
        val seedBase64 = call.getString("seedBase64").orEmpty()
        storage.saveOfflineSeed(email, seedBase64)
        JSObject()
    }

    @PluginMethod
    fun getOfflineCodes(call: PluginCall) = run(call) {
        storage.getOfflineCodes(call.getString("email"))
    }

    @PluginMethod
    fun saveTrustedDevice(call: PluginCall) = run(call) {
        storage.saveTrustedDevice(call.getString("email").orEmpty(), call.getString("token").orEmpty())
        JSObject()
    }

    @PluginMethod
    fun getTrustedDevice(call: PluginCall) = run(call) {
        storage.getTrustedDevice(call.getString("email").orEmpty())
    }

    private fun authenticate(
        call: PluginCall,
        onSuccess: () -> Unit,
    ) = authenticate(call, "验证身份", "使用生物识别或屏幕锁验证身份", onSuccess)

    private fun authenticate(
        call: PluginCall,
        title: String,
        subtitle: String,
        onSuccess: () -> Unit,
    ) {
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
                .setTitle(title)
                .setSubtitle(subtitle)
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
