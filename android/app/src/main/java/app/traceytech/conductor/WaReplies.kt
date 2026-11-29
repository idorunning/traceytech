package app.traceytech.conductor

import android.app.Notification
import android.app.PendingIntent
import android.app.RemoteInput
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

/**
 * Lets the pin answer a WhatsApp chat while the phone is locked, the same way a smartwatch does:
 * WhatsApp puts a Reply button on each message notification, and that button works on the lock screen.
 * This keeps the latest Reply button for each chat (for 12 hours). It only works for a chat that has
 * sent Nathan a message recently; for anyone else the message waits for the phone to unlock.
 */
class WaReplies : NotificationListenerService() {
    companion object {
        private data class R(val action: Notification.Action, val at: Long)
        private val chats = HashMap<String, R>()
        @Volatile private var live = false
        private fun key(s: String) = s.lowercase().replace(Regex("[^a-z0-9 ]"), " ").replace(Regex("\\s+"), " ").trim()

        fun allowed(c: Context): Boolean {
            val flat = android.provider.Settings.Secure.getString(c.contentResolver, "enabled_notification_listeners") ?: return false
            return flat.split(":").any { ComponentName.unflattenFromString(it)?.let { n -> n.packageName == c.packageName && n.className.endsWith("WaReplies") } == true }
        }

        /** Sends through the chat's Reply button. True when WhatsApp took it. */
        fun reply(c: Context, who: Wa.Who, text: String): Boolean {
            val r = synchronized(chats) {
                chats.entries.removeAll { System.currentTimeMillis() - it.value.at > 12 * 3600_000 }
                chats[key(who.name)]
            } ?: return false
            val ri = r.action.remoteInputs?.firstOrNull() ?: return false
            val i = Intent(); val b = Bundle(); b.putCharSequence(ri.resultKey, text)
            RemoteInput.addResultsToIntent(r.action.remoteInputs, i, b)
            return try { r.action.actionIntent.send(c, 0, i); true } catch (_: PendingIntent.CanceledException) {
                synchronized(chats) { chats.remove(key(who.name)) }; false }
        }
    }

    override fun onListenerConnected() {
        live = true
        // chats that messaged before the app (re)started still have their Reply button
        try { activeNotifications?.forEach { onNotificationPosted(it) } } catch (_: Exception) {}
    }
    override fun onListenerDisconnected() { live = false }

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        if (!sbn.packageName.startsWith("com.whatsapp")) return
        val n = sbn.notification ?: return
        if (n.flags and Notification.FLAG_GROUP_SUMMARY != 0) return
        val act = n.actions?.firstOrNull { a -> a.remoteInputs?.any { it.allowFreeFormInput } == true } ?: return
        val ex = n.extras
        // a group chat's name is the conversation title; a person's is the notification title
        val name = (ex.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE) ?: ex.getCharSequence(Notification.EXTRA_TITLE))?.toString()
            ?.replace(Regex("\\s*\\(\\d+ (new )?messages?\\)$"), "")?.trim() ?: return
        if (name.isEmpty()) return
        synchronized(chats) { chats[key(name)] = R(act, System.currentTimeMillis()) }
    }
}
