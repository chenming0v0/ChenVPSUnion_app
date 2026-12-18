package com.chenlin.chenvpsunion

import android.security.NetworkSecurityPolicy
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class OfflineStoreTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val name = "cvu-test.db"
    private var db = OfflineStore(context, name)
    private val directory = JSONArray("""[{"id":"host","name":"example","ip":"example.org"}]""")
    private val note = JSONObject("""{"id":"n","serverId":"host","title":"encrypted-title","content":"secret-canary-459"}""")

    @After fun close() {
        db.clear(true)
        db.close()
        context.deleteDatabase(name)
    }

    @Test fun reopensEncryptedDataAndAppliesDeletion() {
        assertFalse(NetworkSecurityPolicy.getInstance().isCleartextTrafficPermitted)
        assertTrue(db.locked)
        db.configure("https://example.org", true)
        db.saveSession("owner@example.org", "refresh-canary-13")
        db.apply(JSONArray().put(note), directory, 1, true)
        db.close()
        val raw = context.getDatabasePath(name).readBytes().toString(Charsets.ISO_8859_1)
        listOf("secret-canary-459", "encrypted-title", "refresh-canary-13").forEach { assertFalse(raw.contains(it)) }
        db = OfflineStore(context, name)
        assertEquals("secret-canary-459", db.read().getJSONArray("items").getJSONObject(0).getString("content"))
        assertEquals(1, db.status().getInt("cursor"))
        db.apply(JSONArray().put(note.put("deletedAt", "2026-12-01T00:00:00Z")), directory, 2, false)
        assertEquals(0, db.status().getInt("count"))
        assertEquals(2, db.status().getInt("cursor"))
    }

    @Test fun permissionAndAccountChangesClearStaleRows() {
        db.configure("https://example.org", false)
        db.saveSession("a@example.org", "refresh-a")
        db.apply(JSONArray().put(note), directory, 1, true)
        db.apply(JSONArray(), JSONArray(), 1, false)
        assertEquals(0, db.status().getInt("count"))
        db.apply(JSONArray().put(note), directory, 2, true)
        db.saveSession("b@example.org", "refresh-b")
        assertEquals(0, db.status().getInt("cursor"))
        assertEquals(0, db.read().getJSONArray("items").length())
        db.clear(true)
        assertEquals("", db.session().optString("refreshToken"))
        assertEquals("https://example.org", db.url)
    }

    @Test fun failedRefreshRollsBackRowsAndCursor() {
        db.configure("https://example.org", true)
        db.saveSession("owner@example.org", "refresh")
        db.apply(JSONArray().put(note), directory, 5, true)
        val result = runCatching { db.apply(JSONArray().put(JSONObject()), directory, 6, true) }
        assertTrue(result.isFailure)
        assertEquals(1, db.status().getInt("count"))
        assertEquals(5, db.status().getInt("cursor"))
    }
}
