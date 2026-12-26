package com.chenlin.chenvpsunion

import android.accessibilityservice.AccessibilityService
import android.app.KeyguardManager
import android.content.ClipboardManager
import android.os.SystemClock
import android.provider.Settings
import android.view.InputDevice
import android.view.MotionEvent
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

@RunWith(AndroidJUnit4::class)
class OfflineLaunchTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val title = "离线启动回归备注"
    private val content = "仅在设备本地解密的只读内容"

    @Test fun coldStart() {
        val args = InstrumentationRegistry.getArguments()
        val phase = args.getString("phase", "standalone")
        OfflineStore(context).use { store ->
            when (phase) {
                "online", "seed", "standalone" -> {
                    check(store.url.isEmpty()) { "请使用空白测试模拟器" }
                    assertTrue(store.locked)
                    if (phase != "online") seed(store)
                }
                "reopen", "locked", "revoked" -> {
                    assertEquals(1, store.status().getInt("count"))
                    if (phase != "revoked") {
                        assertEquals(1, Settings.Global.getInt(context.contentResolver, Settings.Global.AIRPLANE_MODE_ON))
                    }
                }
                else -> error("未知测试阶段")
            }
            ActivityScenario.launch(MainActivity::class.java).use { app ->
                when (phase) {
                    "online" -> login(app, store, args.getString("password")!!)
                    "locked" -> {
                        assertTrue(store.locked)
                        if (context.getSystemService(KeyguardManager::class.java).isDeviceSecure) {
                            val ui = InstrumentationRegistry.getInstrumentation().uiAutomation
                            awaitJs(app, "document.body.innerText.includes('正在解锁')")
                            val limit = SystemClock.elapsedRealtime() + 10000
                            fun systemDialog() = ui.rootInActiveWindow?.packageName == "com.android.systemui"
                            while (!systemDialog() && SystemClock.elapsedRealtime() < limit) SystemClock.sleep(100)
                            assertTrue("系统身份验证窗口未出现", systemDialog())
                            assertTrue(ui.performGlobalAction(AccessibilityService.GLOBAL_ACTION_BACK))
                        }
                        awaitJs(app, "document.body.innerText.includes('备忘已锁定')")
                        assertEquals("false", js(app, "!!document.querySelector('.note-title, .note pre')"))
                    }
                    "revoked" -> {
                        awaitJs(app, "!!document.querySelector('input[type=email]')")
                        assertEquals(0, store.status().getInt("count"))
                        assertEquals(0, store.status().getInt("cursor"))
                        assertEquals("", store.session().optString("refreshToken"))
                    }
                    else -> verifyReadOnly(app)
                }
            }
            if (phase == "reopen") store.configure(store.url, true)
            if (phase == "standalone") store.clear(true)
        }
    }

    private fun seed(store: OfflineStore) {
        store.configure("https://127.0.0.1:18443", false)
        store.saveSession("offline@example.invalid", "test-refresh-token")
        val directory = JSONArray("""[{"id":"host","name":"离线主机","ip":"offline.example.invalid"}]""")
        val note = JSONObject().put("id", "note").put("serverId", "host").put("title", title)
            .put("content", content).put("category", "回归").put("pinned", false)
            .put("updatedAt", "2026-12-19T00:00:00Z").put("version", 1)
        store.apply(JSONArray().put(note), directory, 1, true)
    }

    private fun login(app: ActivityScenario<MainActivity>, store: OfflineStore, password: String) {
        awaitJs(app, "Array.from(document.querySelectorAll('md-text-button')).some(b => b.textContent.includes('控制端地址'))")
        assertEquals("https://vps.clya.top", store.url)
        js(app, "Array.from(document.querySelectorAll('md-text-button')).find(b => b.textContent.includes('控制端地址')).click()")
        awaitJs(app, "!!document.querySelector('input[type=url]')")
        submit(app, listOf("http://127.0.0.1:18443"))
        awaitJs(app, "document.body.innerText.includes('仅支持 HTTPS')")
        submit(app, listOf("https://127.0.0.1:18443"))
        awaitJs(app, "!!document.querySelector('input[type=email]')")
        submit(app, listOf("offline@example.invalid", password))
        awaitJs(app, "document.body.innerText.includes('离线主机') && !!document.querySelector('md-icon')")
        awaitJs(app, "Array.from(document.querySelectorAll('md-icon')).some(i => i.textContent === 'cloud_done')")
        awaitJs(app, """(() => {
            const add = document.querySelector('.m-fab-slot md-fab')?.getBoundingClientRect()
            const nav = document.querySelector('.m-nav-bar')?.getBoundingClientRect()
            const search = document.querySelector('.m-search-bar')?.getBoundingClientRect()
            const first = document.querySelector('.m-card-compact')?.getBoundingClientRect()
            return !!add && !!nav && !!search && !!first &&
                Math.abs(add.width - 56) < 1 && Math.abs(add.height - 56) < 1 &&
                Math.abs(nav.top - add.bottom - 16) < 1 && Math.abs(first.top - search.bottom - 14) < 1
        })()""")
        val deadline = SystemClock.elapsedRealtime() + 15000
        while (store.status().getInt("count") == 0 && SystemClock.elapsedRealtime() < deadline) SystemClock.sleep(100)
        assertEquals(1, store.status().getInt("count"))
        assertTrue(store.locked)
        // 模拟器没有设备 PIN，使用设置页关闭离线锁后再验证冷启动。
        js(app, "document.querySelector('[aria-label=账号菜单]').click()")
        val settings = "Array.from(document.querySelectorAll('dialog[open] button')).find(b => b.textContent.includes('系统设置'))"
        awaitJs(app, "!!$settings")
        js(app, "$settings.click()")
        val syncTab = "Array.from(document.querySelectorAll('[role=tab]')).find(b => b.textContent.includes('同步与接入'))"
        awaitJs(app, "!!$syncTab")
        js(app, "$syncTab.click()")
        val toggle = "Array.from(document.querySelectorAll('label.toggle')).find(el => el.textContent.includes('离线查看时验证指纹或锁屏'))"
        awaitJs(app, "!!$toggle?.querySelector('md-switch')?.shadowRoot?.querySelector('input')")
        js(app, "$toggle.querySelector('md-switch').shadowRoot.querySelector('input').click()")
        awaitJs(app, "document.body.innerText.includes('离线设置已更新')")
        assertFalse(store.locked)
    }

    private fun submit(app: ActivityScenario<MainActivity>, values: List<String>) {
        js(app, """(() => {
            const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
            document.querySelectorAll('form input').forEach((field, index) => {
                set.call(field, ${JSONArray(values)}[index])
                field.dispatchEvent(new Event('input', { bubbles: true }))
            })
            document.querySelector('form').requestSubmit()
        })()""")
    }

    private fun verifyReadOnly(app: ActivityScenario<MainActivity>) {
        awaitJs(app, "document.querySelector('.offline-view .note-title')?.textContent.includes('$title')")
        js(app, "document.querySelector('.note-title').click()")
        awaitJs(app, "document.querySelector('.note pre')?.textContent === '$content'")
        assertEquals("false", js(app, "!!document.querySelector('.note .actions, .notes md-filled-button, .notes textarea')"))
        val point = JSONArray(js(app, """(() => {
            const rect = document.querySelector('.note .copy button').getBoundingClientRect()
            return [rect.x + rect.width / 2, rect.y + rect.height / 2].map(v => v * devicePixelRatio)
        })()"""))
        val offset = IntArray(2)
        app.onActivity { it.bridge.webView.getLocationOnScreen(offset) }
        val start = SystemClock.uptimeMillis()
        for (action in listOf(MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP)) {
            val event = MotionEvent.obtain(start, SystemClock.uptimeMillis(), action,
                offset[0] + point.getDouble(0).toFloat(), offset[1] + point.getDouble(1).toFloat(), 0)
            event.source = InputDevice.SOURCE_TOUCHSCREEN
            InstrumentationRegistry.getInstrumentation().sendPointerSync(event)
            event.recycle()
        }
        awaitJs(app, "document.body.innerText.includes('已复制')")
        val clipboard = context.getSystemService(ClipboardManager::class.java)
        assertEquals(content, clipboard.primaryClip?.getItemAt(0)?.text.toString())
    }

    private fun awaitJs(app: ActivityScenario<MainActivity>, condition: String) {
        val deadline = SystemClock.elapsedRealtime() + 20000
        while (SystemClock.elapsedRealtime() < deadline) {
            if (js(app, condition) == "true") return
            SystemClock.sleep(150)
        }
        fail("等待界面超时 $condition，当前页面 ${js(app, "document.querySelector('h1,h2,[role=alert]')?.innerText")}")
    }

    private fun js(app: ActivityScenario<MainActivity>, script: String): String {
        val results = LinkedBlockingQueue<String>()
        app.onActivity { it.bridge.webView.evaluateJavascript(script) { value -> results.offer(value ?: "null") } }
        return checkNotNull(results.poll(5, TimeUnit.SECONDS)) { "WebView 无响应" }
    }
}
