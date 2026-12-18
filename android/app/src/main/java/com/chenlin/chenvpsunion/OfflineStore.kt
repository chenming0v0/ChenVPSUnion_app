package com.chenlin.chenvpsunion

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import com.getcapacitor.JSObject
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

internal class OfflineStore(context: Context, name: String = "cvu.db") : SQLiteOpenHelper(context, name, null, 1) {
    private val vault = DeviceCipher("cvu.$name.notes")
    private val auth = DeviceCipher("cvu.$name.session")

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
}
