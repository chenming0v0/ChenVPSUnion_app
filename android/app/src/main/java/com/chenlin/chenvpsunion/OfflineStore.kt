package com.chenlin.chenvpsunion

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.util.Base64
import com.getcapacitor.JSObject
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

internal class OfflineStore(context: Context, name: String = "cvu.db") : SQLiteOpenHelper(context, name, null, 1) {
    private val vault = DeviceCipher("cvu.$name.notes")
    private val auth = DeviceCipher("cvu.$name.session")
    private val offline = DeviceCipher("cvu.$name.offline")

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE meta(k TEXT PRIMARY KEY, v BLOB NOT NULL)")
        db.execSQL("CREATE TABLE notes(id TEXT PRIMARY KEY, server TEXT NOT NULL, box BLOB NOT NULL)")
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) = Unit

    private fun transaction(block: (SQLiteDatabase) -> Unit) {
        val db = writableDatabase
        db.beginTransaction()
        try {
            block(db)
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    private fun put(key: String, value: ByteArray) {
        writableDatabase.execSQL("INSERT OR REPLACE INTO meta(k,v) VALUES(?,?)", arrayOf(key, value))
    }

    private fun get(key: String): ByteArray? =
        readableDatabase.rawQuery("SELECT v FROM meta WHERE k=?", arrayOf(key)).use {
            if (it.moveToFirst()) it.getBlob(0) else null
        }

    private fun text(key: String) = get(key)?.toString(Charsets.UTF_8).orEmpty()
    val url get() = text("url")
    val locked get() = text("locked") != "false"
    private val cursor get() = text("cursor").toLongOrNull() ?: 0L

    fun session(): JSObject {
        val box = get("session") ?: return JSObject().put("email", "").put("refreshToken", "")
        return JSObject(auth.open("session:$url", box))
    }

    fun status(): JSObject {
        val count = readableDatabase.rawQuery("SELECT count(*) FROM notes", null).use {
            it.moveToFirst()
            it.getInt(0)
        }
        return JSObject().put("serverUrl", url).put("locked", locked).put("cursor", cursor)
            .put("count", count).put("email", session().optString("email")).put("updatedAt", text("updated"))
    }

    fun configure(address: String, lock: Boolean) {
        val next = httpsEndpoint(address)
        if (url != next) clear(true)
        transaction {
            put("url", next.toByteArray())
            put("locked", lock.toString().toByteArray())
        }
    }

    fun saveSession(email: String, token: String) {
        require(url.isNotBlank() && email.isNotBlank() && token.isNotBlank())
        val previous = session().optString("email")
        if (previous.isNotEmpty() && previous != email) clear(true)
        val credentials = JSONObject().put("email", email).put("refreshToken", token)
        put("session", auth.seal("session:$url", credentials.toString()))
    }

    fun apply(items: JSONArray, directory: JSONArray, next: Long, full: Boolean) {
        require(next >= 0 && (full || next >= cursor))
        val email = session().optString("email")
        require(email.isNotBlank())
        val allowed = (0 until directory.length()).map { directory.getJSONObject(it).getString("id") }.toSet()
        transaction { db ->
            if (full) db.delete("notes", null, null)
            // 主机权限回收时，即使增量列表为空也应清掉对应的缓存。
            val removed = mutableListOf<String>()
            db.rawQuery("SELECT DISTINCT server FROM notes", null).use { rows ->
                while (rows.moveToNext()) {
                    val server = rows.getString(0)
                    if (server !in allowed) removed.add(server)
                }
            }
            removed.forEach { db.delete("notes", "server=?", arrayOf(it)) }
            for (i in 0 until items.length()) {
                val item = items.getJSONObject(i)
                val id = item.getString("id")
                val server = item.getString("serverId")
                if (!item.isNull("deletedAt") || server !in allowed) {
                    db.delete("notes", "id=?", arrayOf(id))
                } else {
                    val box = vault.seal("$email:$id", item.toString())
                    db.execSQL("INSERT OR REPLACE INTO notes(id,server,box) VALUES(?,?,?)", arrayOf(id, server, box))
                }
            }
            put("directory", vault.seal("$email:directory", directory.toString()))
            put("cursor", next.toString().toByteArray())
            val format = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.ROOT)
            format.timeZone = TimeZone.getTimeZone("UTC")
            put("updated", format.format(Date()).toByteArray())
        }
    }

    fun read(): JSObject {
        val email = session().optString("email")
        val directory = get("directory")?.let { JSONArray(vault.open("$email:directory", it)) } ?: JSONArray()
        val items = JSONArray()
        readableDatabase.rawQuery("SELECT id,box FROM notes ORDER BY rowid DESC", null).use { rows ->
            while (rows.moveToNext()) {
                val id = rows.getString(0)
                items.put(JSONObject(vault.open("$email:$id", rows.getBlob(1))))
            }
        }
        return JSObject().put("directory", directory).put("items", items)
    }

    fun clear(logout: Boolean) {
        transaction { db ->
            db.delete("notes", null, null)
            db.delete("meta", "k IN ('directory','cursor','updated')", null)
            if (logout) db.delete("meta", "k='session'", null)
        }
        vault.erase()
        if (logout) auth.erase()
    }

    private fun seedKey(email: String) = "offline_seed:${email.trim().lowercase()}"
    private fun trustedKey(email: String) = "trusted:${email.trim().lowercase()}"

    fun saveOfflineSeed(email: String, seedBase64: String) {
        val norm = email.trim().lowercase()
        require(norm.isNotEmpty() && seedBase64.isNotBlank())
        transaction {
            put(seedKey(norm), offline.seal("offline_seed:$url:$norm", seedBase64))
            put("last_offline_email", norm.toByteArray(Charsets.UTF_8))
        }
    }

    fun getOfflineCodes(email: String?): JSObject {
        val norm = (email?.takeIf { it.isNotBlank() } ?: text("last_offline_email")).trim().lowercase()
        val windowSeconds = 900L
        val nowSec = System.currentTimeMillis() / 1000L
        val remaining = (windowSeconds - (nowSec % windowSeconds)).toInt()
        if (norm.isEmpty()) {
            return JSObject().put("available", false).put("remainingSeconds", remaining).put("windowSeconds", windowSeconds)
        }
        val box = get(seedKey(norm)) ?: return JSObject()
            .put("available", false)
            .put("email", norm)
            .put("remainingSeconds", remaining)
            .put("windowSeconds", windowSeconds)
        val seedBytes = try {
            val seedBase64 = offline.open("offline_seed:$url:$norm", box)
            Base64.decode(seedBase64, Base64.DEFAULT)
        } catch (_: Exception) {
            return JSObject()
                .put("available", false)
                .put("email", norm)
                .put("remainingSeconds", remaining)
                .put("windowSeconds", windowSeconds)
        }
        val window = nowSec / windowSeconds
        return JSObject()
            .put("available", true)
            .put("email", norm)
            .put("code1", computeOfflineCode(seedBytes, window, 1))
            .put("code2", computeOfflineCode(seedBytes, window, 2))
            .put("remainingSeconds", remaining)
            .put("windowSeconds", windowSeconds)
    }

    private fun computeOfflineCode(seed: ByteArray, window: Long, slot: Int): String {
        val msg = "cvu-offline-v1:$window:$slot".toByteArray(Charsets.UTF_8)
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(seed, "HmacSHA256"))
        val sum = mac.doFinal(msg)
        val offset = sum[31].toInt() and 0x0f
        val value = ((sum[offset].toLong() and 0x7fL) shl 32) or
            ((sum[offset + 1].toLong() and 0xffL) shl 24) or
            ((sum[offset + 2].toLong() and 0xffL) shl 16) or
            ((sum[offset + 3].toLong() and 0xffL) shl 8) or
            (sum[offset + 4].toLong() and 0xffL)
        return String.format(Locale.ROOT, "%010d", value % 10_000_000_000L)
    }

    fun saveTrustedDevice(email: String, token: String) {
        val norm = email.trim().lowercase()
        require(norm.isNotEmpty() && token.isNotBlank())
        put(trustedKey(norm), auth.seal("trusted:$url:$norm", token))
    }

    fun getTrustedDevice(email: String): JSObject {
        val norm = email.trim().lowercase()
        if (norm.isEmpty()) return JSObject().put("token", "")
        val box = get(trustedKey(norm)) ?: return JSObject().put("token", "")
        val token = try {
            auth.open("trusted:$url:$norm", box)
        } catch (_: Exception) {
            ""
        }
        return JSObject().put("token", token)
    }
}
