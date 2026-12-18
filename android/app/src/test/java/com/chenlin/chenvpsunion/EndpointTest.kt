package com.chenlin.chenvpsunion

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class EndpointTest {
    @Test fun onlyHttpsOrigins() {
        assertEquals("https://example.org:8443", httpsEndpoint("https://example.org:8443/"))
        listOf("http://localhost", "https://user@example.org", "https://example.org/path", "file:///notes", "https://example.org?a=1").forEach {
            assertThrows(IllegalArgumentException::class.java) { httpsEndpoint(it) }
        }
    }
}
