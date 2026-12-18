package com.chenlin.chenvpsunion

import java.net.URI

internal fun httpsEndpoint(raw: String): String {
    val uri = URI(raw.trim())
    require(uri.scheme == "https" && !uri.host.isNullOrBlank() && uri.userInfo == null)
    require(uri.path in listOf("", "/") && uri.query == null && uri.fragment == null)
    require(uri.port == -1 || uri.port in 1..65535)
    return "https://${uri.rawAuthority}"
}
