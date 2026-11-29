package app.traceytech.conductor

import android.app.Activity
import android.app.KeyguardManager
import android.os.Bundle

/**
 * Wakes the screen and opens the lock without a PIN, which Android only allows when the phone is not
 * really locked (Smart Lock / Extend Unlock is keeping it unlocked, or there is no PIN). Then the
 * pin's WhatsApp message goes, and WaSender turns the screen off again.
 */
class WakeActivity : Activity() {
    override fun onCreate(s: Bundle?) {
        super.onCreate(s)
        setShowWhenLocked(true); setTurnScreenOn(true)
        // never leave the pin on "Sending": if Android doesn't answer in 8 s, say the phone needs unlocking
        android.os.Handler(mainLooper).postDelayed({ done(false) }, 8000)
        val km = getSystemService(KeyguardManager::class.java)
        if (!km.isKeyguardLocked) { done(true); return }
        km.requestDismissKeyguard(this, object : KeyguardManager.KeyguardDismissCallback() {
            override fun onDismissSucceeded() = done(true)
            override fun onDismissCancelled() = done(false)
            override fun onDismissError() = done(false)
        })
    }
    private var ended = false
    private fun done(ok: Boolean) {
        if (ended) return
        ended = true
        if (isFinishing) { WaSender.instance?.afterWake(ok); return }
        finish(); overridePendingTransition(0, 0)
        WaSender.instance?.afterWake(ok)
    }
}
