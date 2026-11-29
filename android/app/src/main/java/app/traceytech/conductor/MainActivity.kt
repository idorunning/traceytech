package app.traceytech.conductor

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.webkit.JavascriptInterface
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.GeolocationPermissions
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject

class MainActivity : FragmentActivity() {

    companion object {
        const val EXTRA_TAB = "tab"
        const val TAB_HOME = "home"             // portal.traceytech.co.uk: the app opens straight into the portal
        const val TAB_PORTAL = "portal"         // older name for the same tab (notifications use "portal#email")
        const val TAB_LISTS = "lists"
        const val TAB_VOICE = "voice"
        const val TAB_SETTINGS = "settings"
        /** Sign-in, voice notes and the background jobs (fob uploads, reminders, WhatsApp) still run on traceytech.app. */
        private const val SITE = "https://traceytech.app"
        private const val PORTAL_HOST = "portal.traceytech.co.uk"
        private const val PORTAL = "https://$PORTAL_HOST"
        /** Tells the app when a page is scrolled to the top, so pull-down-to-refresh only starts there. */
        private const val TOP_JS = "(function(){if(window.__ttTop)return;window.__ttTop=1;var P=window.ConductorPage;" +
            "function sc(e){for(;e&&e!==document.body&&e!==document.documentElement;e=e.parentElement){var s=getComputedStyle(e);" +
            "if(/(auto|scroll)/.test(s.overflowY)&&e.scrollHeight>e.clientHeight+2)return e;}return document.scrollingElement||document.documentElement;}" +
            "function r(t){try{P&&P.top(sc(t).scrollTop<=0&&(window.scrollY||0)<=0);}catch(e){}}" +
            "document.addEventListener('touchstart',function(e){r(e.target)},{passive:true,capture:true});" +
            "document.addEventListener('scroll',function(e){r(e.target===document?document.body:e.target)},{passive:true,capture:true});})()"
        private const val LOCAL = "https://appassets.androidplatform.net/assets/"
    }

    private lateinit var content: FrameLayout
    private lateinit var nav: LinearLayout
    private lateinit var home: WebView          // the portal
    private lateinit var lock: View             // covers everything until the fingerprint is accepted
    private var locked = false
    private lateinit var voice: WebView
    private lateinit var lists: WebView
    private lateinit var settings: WebView
    private lateinit var voiceBox: LinearLayout
    private lateinit var fobDot: View
    private lateinit var fobText: TextView
    private lateinit var fobDetail: TextView
    private lateinit var fobBtn: Button
    private val tabs = LinkedHashMap<String, Pair<View, LinearLayout>>()
    private var tab = TAB_HOME
    lateinit var bridge: Bridge
    private val loaded = HashSet<String>()
    private val swipes = HashMap<WebView, SwipeRefreshLayout>()
    private val atTop = HashMap<WebView, Boolean>()
    private var pausedAt = 0L
    private lateinit var mic: PhoneMic
    private lateinit var micBtn: Button
    private lateinit var micTitle: TextView
    private lateinit var micDetail: TextView
    private val siteJs by lazy { assets.open("site.js").bufferedReader().use { it.readText() } }

    private var geoPending: Pair<String, GeolocationPermissions.Callback>? = null
    private var filePending: ValueCallback<Array<Uri>>? = null
    private var afterPerms: (() -> Unit)? = null

    private val permLauncher = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { res ->
        geoPending?.let { (o, cb) ->
            val ok = has(Manifest.permission.ACCESS_FINE_LOCATION) || has(Manifest.permission.ACCESS_COARSE_LOCATION)
            cb.invoke(o, ok, false); geoPending = null
        }
        afterPerms?.invoke(); afterPerms = null
        bridge.changed()
    }

    private val fileLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        filePending?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(r.resultCode, r.data))
        filePending = null
    }

    fun has(p: String) = checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED
    private fun dp(v: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), resources.displayMetrics).toInt()

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        bridge = Bridge(this)
        build()
        immersive()
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() { goBack(true) }
        })
        show(intent?.getStringExtra(EXTRA_TAB) ?: TAB_HOME)
        if (lockOn()) setLocked(true)
        firstRun()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        intent.getStringExtra(EXTRA_TAB)?.let { show(it) }
    }

    override fun onResume() {
        super.onResume()
        immersive()
        FobService.listener = { fobUi(); bridge.changed()
            // keep the screen on while the pin is updating, as the update protocol asks
            if (FobService.otaBusy) window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            else window.clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
        fobUi()
        // Coming back to the app: if the fob is meant to be on but the service died, start it again (allowed now we are on screen)
        if (Prefs.of(this).getBoolean(Prefs.FOB_ON, false) && !FobService.running) FobService.start(this)
        bridge.changed()
        if (Net.signedIn()) Sync.now(this)
        // Back after a while: show fresh information on every tab that has been opened
        // Away for more than two minutes: ask for the fingerprint again
        if (pausedAt > 0 && System.currentTimeMillis() - pausedAt > 120_000 && lockOn()) setLocked(true)
        if (locked) unlock()
        if (pausedAt > 0 && System.currentTimeMillis() - pausedAt > 60_000) refreshAll()
        pausedAt = 0
    }

    override fun onPause() {
        super.onPause()
        pausedAt = System.currentTimeMillis()
        if (::mic.isInitialized) mic.stop()
        tts?.stop()
        FobService.listener = null
        CookieManager.getInstance().flush()
    }

    override fun onDestroy() { tts?.shutdown(); tts = null; super.onDestroy() }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) immersive()
    }

    // ---- fingerprint lock ----

    private val authenticators = BiometricManager.Authenticators.BIOMETRIC_STRONG or BiometricManager.Authenticators.DEVICE_CREDENTIAL

    /** On unless switched off in Settings, and only when the phone has a fingerprint, face or screen lock set up. */
    fun lockOn(): Boolean = Prefs.of(this).getBoolean(Prefs.LOCK, true) &&
        BiometricManager.from(this).canAuthenticate(authenticators) == BiometricManager.BIOMETRIC_SUCCESS

    private fun setLocked(on: Boolean) {
        locked = on
        lock.visibility = if (on) View.VISIBLE else View.GONE
    }

    private var asking = false
    private fun unlock() {
        if (asking || !locked) return
        if (!lockOn()) { setLocked(false); return }
        asking = true
        BiometricPrompt(this, ContextCompat.getMainExecutor(this), object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(r: BiometricPrompt.AuthenticationResult) { asking = false; setLocked(false) }
            override fun onAuthenticationError(code: Int, msg: CharSequence) { asking = false }
        }).authenticate(BiometricPrompt.PromptInfo.Builder()
            .setTitle("Unlock TraceyTech")
            .setSubtitle("Use your fingerprint")
            .setAllowedAuthenticators(authenticators)
            .build())
    }

    private fun lockScreen(): View = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        gravity = Gravity.CENTER
        setBackgroundColor(0xFF09090A.toInt())
        isClickable = true; isFocusable = true      // swallows touches meant for the pages underneath
        visibility = View.GONE
        addView(ImageView(this@MainActivity).apply { setImageResource(R.drawable.ic_launcher_fg) }, LinearLayout.LayoutParams(dp(120), dp(120)))
        addView(TextView(this@MainActivity).apply {
            text = "TraceyTech"; textSize = 22f; setTextColor(0xFFEFEDE8.toInt()); typeface = Typeface.DEFAULT_BOLD; gravity = Gravity.CENTER
        })
        addView(Button(this@MainActivity).apply {
            text = "Unlock"; isAllCaps = false; textSize = 15f; setTextColor(0xFF09090A.toInt())
            background = GradientDrawable().apply { cornerRadius = dp(12).toFloat(); setColor(0xFFEFEDE8.toInt()) }
            setOnClickListener { unlock() }
        }, LinearLayout.LayoutParams(dp(180), dp(48)).apply { topMargin = dp(28) })
    }

    /** Full screen: status and navigation bars hidden, a swipe from the edge shows them for a moment. */
    private fun immersive() {
        WindowInsetsControllerCompat(window, window.decorView).apply {
            hide(WindowInsetsCompat.Type.systemBars())
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }
    }

    // ---- layout ----

    private fun build() {
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setBackgroundColor(0xFF09090A.toInt()) }
        content = FrameLayout(this)
        root.addView(content, LinearLayout.LayoutParams(-1, 0, 1f))

        home = web(PORTAL + "/")
        voice = site(SITE + "/voice")
        lists = local("lists.html")
        settings = local("settings.html")

        voiceBox = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        voiceBox.addView(fobStrip(), LinearLayout.LayoutParams(-1, -2))
        voiceBox.addView(micPanel(), LinearLayout.LayoutParams(-1, -2))
        voiceBox.addView(pull(voice), LinearLayout.LayoutParams(-1, 0, 1f))
        val homeBox = pull(home)
        val listsBox = pull(lists); val settingsBox = pull(settings)

        listOf(homeBox, listsBox, voiceBox, settingsBox).forEach { content.addView(it, FrameLayout.LayoutParams(-1, -1)); it.visibility = View.GONE }

        nav = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setBackgroundColor(0xFF0E0E10.toInt())
            setPadding(0, dp(6), 0, dp(6))
        }
        val hair = View(this).apply { setBackgroundColor(0x18EFEDE8) }
        root.addView(hair, LinearLayout.LayoutParams(-1, 1))
        root.addView(nav, LinearLayout.LayoutParams(-1, -2))
        addBack()
        addTab(TAB_HOME, "Home", R.drawable.ic_tab_home, homeBox)
        addTab(TAB_LISTS, "Lists", R.drawable.ic_tab_lists, listsBox)
        addTab(TAB_VOICE, "Voice", R.drawable.ic_tab_voice, voiceBox)
        addTab(TAB_SETTINGS, "Settings", R.drawable.ic_tab_settings, settingsBox)

        ViewCompat.setOnApplyWindowInsetsListener(root) { v, ins ->
            val cut = ins.getInsets(WindowInsetsCompat.Type.displayCutout())
            val bars = ins.getInsets(WindowInsetsCompat.Type.systemBars())
            val ime = ins.getInsets(WindowInsetsCompat.Type.ime())
            val gest = ins.getInsets(WindowInsetsCompat.Type.mandatorySystemGestures())
            val imeOn = ins.isVisible(WindowInsetsCompat.Type.ime())
            v.setPadding(cut.left, maxOf(cut.top, bars.top), cut.right, if (imeOn) ime.bottom else 0)
            nav.visibility = if (imeOn) View.GONE else View.VISIBLE
            hair.visibility = nav.visibility
            nav.setPadding(0, dp(6), 0, dp(6) + maxOf(bars.bottom, gest.bottom / 2))
            WindowInsetsCompat.CONSUMED
        }
        lock = lockScreen()
        setContentView(FrameLayout(this).apply {
            addView(root, FrameLayout.LayoutParams(-1, -1))
            addView(lock, FrameLayout.LayoutParams(-1, -1))
        })
    }

    /** Back: a page closes its own sheet first, then web history, then Home. The arrow never leaves the app. */
    fun goBack(system: Boolean) {
        val w = current()
        val native = {
            when {
                w != null && w.canGoBack() -> w.goBack()
                tab != TAB_HOME -> show(TAB_HOME)
                system -> moveTaskToBack(true)
            }
        }
        if (w == null || w === home || w === voice) { native(); return }
        w.evaluateJavascript("(function(){try{return window.onNativeBack&&onNativeBack()?1:0}catch(e){return 0}})()") { r -> if (r != "1") native() }
    }

    private fun addBack() {
        val b = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER; isClickable = true; isFocusable = true
            contentDescription = "Back"
            setOnClickListener { performHapticFeedback(android.view.HapticFeedbackConstants.VIRTUAL_KEY); goBack(false) }
        }
        val ic = ImageView(this).apply { setImageResource(R.drawable.ic_back); alpha = 0.85f }
        val t = TextView(this).apply { text = "Back"; textSize = 11f; gravity = Gravity.CENTER; letterSpacing = 0.04f; setPadding(0, dp(3), 0, 0); setTextColor(0xFF8E8C88.toInt()) }
        b.addView(ic, LinearLayout.LayoutParams(dp(24), dp(24))); b.addView(t)
        nav.addView(b, LinearLayout.LayoutParams(0, dp(52), 0.8f))
    }

    private fun addTab(key: String, label: String, icon: Int, view: View) {
        val b = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            isClickable = true
            isFocusable = true
            contentDescription = label
            setOnClickListener { if (tab == key) reselect() else show(key) }
        }
        val ic = ImageView(this).apply { setImageResource(icon) }
        val t = TextView(this).apply {
            text = label; textSize = 11f; gravity = Gravity.CENTER; letterSpacing = 0.04f
            setPadding(0, dp(3), 0, 0)
        }
        b.addView(ic, LinearLayout.LayoutParams(dp(24), dp(24)))
        b.addView(t)
        nav.addView(b, LinearLayout.LayoutParams(0, dp(52), 1f))
        tabs[key] = view to b
    }

    /** Pull down to refresh. Only starts when the page (or the list under your finger) is at the top. */
    private fun pull(w: WebView): SwipeRefreshLayout = SwipeRefreshLayout(this).apply {
        addView(w, ViewGroup.LayoutParams(-1, -1))
        setColorSchemeColors(0xFFEFEDE8.toInt())
        setProgressBackgroundColorSchemeColor(0xFF1C1C1F.toInt())
        setOnChildScrollUpCallback { _, _ -> w.scrollY > 0 || atTop[w] == false }
        setOnRefreshListener { refresh(w) }
        swipes[w] = this
        w.addJavascriptInterface(object {
            @JavascriptInterface fun top(t: Boolean) { atTop[w] = t }
        }, "ConductorPage")
    }

    private fun refresh(w: WebView) {
        if (Net.signedIn()) Sync.now(this)
        if (w === home || w === voice) w.reload()
        else {
            w.evaluateJavascript("window.onNativeShow&&onNativeShow()", null)
            w.postDelayed({ swipes[w]?.isRefreshing = false }, 900)
        }
    }

    private fun refreshAll() {
        if (TAB_HOME in loaded) home.reload()
        if (TAB_VOICE in loaded) voice.reload()
        localViews().forEach { it.evaluateJavascript("window.onNativeShow&&onNativeShow()", null) }
    }

    private var tts: android.speech.tts.TextToSpeech? = null
    private var ttsReady = false
    /** Speak Conductor's answer, or stop speaking when text is null. */
    fun speak(text: String?) {
        if (text == null) { tts?.stop(); return }
        val say = { tts?.speak(text, android.speech.tts.TextToSpeech.QUEUE_FLUSH, null, "conductor") }
        if (tts != null && ttsReady) { say(); return }
        tts = android.speech.tts.TextToSpeech(this) { st ->
            ttsReady = st == android.speech.tts.TextToSpeech.SUCCESS
            if (ttsReady) { tts?.language = java.util.Locale.UK; say() }
        }
    }

    private fun reselect() {
        when (tab) {
            TAB_HOME, TAB_VOICE -> current()?.reload()
            else -> current()?.evaluateJavascript("window.onNativeReselect&&onNativeReselect()", null)
        }
    }

    fun show(target: String) {
        // "lists#agent" opens the lists agent's suggestions; "portal#email" opens that portal section
        val key = target.substringBefore('#').let { if (it == TAB_PORTAL) TAB_HOME else it }
        val frag = target.substringAfter('#', "").takeIf { Regex("^[a-z]{1,20}$").matches(it) } ?: ""
        val agent = key == TAB_LISTS && frag == "agent"
        val k = if (tabs.containsKey(key)) key else TAB_HOME
        tab = k
        tabs.forEach { (name, pair) ->
            val on = name == k
            pair.first.visibility = if (on) View.VISIBLE else View.GONE
            val ic = pair.second.getChildAt(0) as ImageView
            val t = pair.second.getChildAt(1) as TextView
            val col = if (on) 0xFFEFEDE8.toInt() else 0xFF8F8E8A.toInt()
            ic.setColorFilter(col); t.setTextColor(col)
            t.typeface = if (on) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
        }
        val w = current() ?: return
        val first = loaded.add(k)
        if (w === home && frag.isNotEmpty()) {
            if (first) w.loadUrl("$PORTAL/#$frag") else w.evaluateJavascript("location.hash=" + JSONObject.quote(frag), null)
        }
        else if (first) w.loadUrl((w.tag as String) + if (agent) "#agent" else "")
        else w.evaluateJavascript(if (agent) "window.onNativeOpenAgent&&onNativeOpenAgent()" else "window.onNativeShow&&onNativeShow()", null)
    }

    private fun current(): WebView? = when (tab) {
        TAB_HOME -> home; TAB_LISTS -> lists; TAB_VOICE -> voice; TAB_SETTINGS -> settings; else -> null
    }

    private fun fobStrip(): View {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(16), dp(12), dp(12), dp(12))
            background = GradientDrawable().apply { setColor(0xFF141416.toInt()); setStroke(1, 0x22EFEDE8) }
        }
        fobDot = View(this).apply { background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(0xFF555555.toInt()) } }
        row.addView(fobDot, LinearLayout.LayoutParams(dp(10), dp(10)).apply { rightMargin = dp(12) })
        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        fobText = TextView(this).apply { setTextColor(0xFFEFEDE8.toInt()); textSize = 15f; typeface = Typeface.DEFAULT_BOLD }
        fobDetail = TextView(this).apply { setTextColor(0xFFC9C7C2.toInt()); textSize = 13f }
        col.addView(fobText); col.addView(fobDetail)
        row.addView(col, LinearLayout.LayoutParams(0, -2, 1f))
        fobBtn = Button(this).apply {
            isAllCaps = false; textSize = 14f; setTextColor(0xFF09090A.toInt())
            background = GradientDrawable().apply { cornerRadius = dp(12).toFloat(); setColor(0xFFEFEDE8.toInt()) }
            setPadding(dp(16), 0, dp(16), 0); minHeight = dp(44); minimumHeight = dp(44)
            setOnClickListener { toggleFob() }
        }
        row.addView(fobBtn, LinearLayout.LayoutParams(-2, dp(44)).apply { leftMargin = dp(10) })
        return row
    }

    /** Hold to talk with the phone's own microphone: for when the fob isn't with you. */
    private fun micPanel(): View {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(16), dp(12), dp(12), dp(12))
            background = GradientDrawable().apply { setColor(0xFF111113.toInt()); setStroke(1, 0x22EFEDE8) }
        }
        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        micTitle = TextView(this).apply { setTextColor(0xFFEFEDE8.toInt()); textSize = 15f; typeface = Typeface.DEFAULT_BOLD; text = "Phone microphone" }
        micDetail = TextView(this).apply { setTextColor(0xFFC9C7C2.toInt()); textSize = 13f; text = "No fob? Hold the button and speak." }
        col.addView(micTitle); col.addView(micDetail)
        row.addView(col, LinearLayout.LayoutParams(0, -2, 1f))
        micBtn = Button(this).apply {
            isAllCaps = false; textSize = 14f; text = "Hold to talk"; setTextColor(0xFFEFEDE8.toInt())
            background = GradientDrawable().apply { cornerRadius = dp(12).toFloat(); setColor(0xFF1C1C1F.toInt()); setStroke(dp(1), 0x44EFEDE8) }
            setPadding(dp(16), 0, dp(16), 0); minHeight = dp(44); minimumHeight = dp(44)
        }
        mic = PhoneMic(this) { busy, title, detail ->
            micTitle.text = title; micDetail.text = detail
            micBtn.isEnabled = !mic.busy
            (micBtn.background as GradientDrawable).setColor(if (busy && title == "Listening…") 0xFFE5322B.toInt() else 0xFF1C1C1F.toInt())
            if (!busy && title == "Saved") voice.reload()
        }
        @SuppressLint("ClickableViewAccessibility")
        micBtn.setOnTouchListener { v, e ->
            when (e.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    if (!has(Manifest.permission.RECORD_AUDIO)) {
                        afterPerms = { if (has(Manifest.permission.RECORD_AUDIO)) { micTitle.text = "Ready"; micDetail.text = "Now hold the button and speak." } }
                        permLauncher.launch(arrayOf(Manifest.permission.RECORD_AUDIO))
                    } else { v.performHapticFeedback(android.view.HapticFeedbackConstants.VIRTUAL_KEY); mic.start() }
                    true
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> { mic.stop(); if (e.actionMasked == MotionEvent.ACTION_UP) v.performClick(); true }
                else -> true
            }
        }
        row.addView(micBtn, LinearLayout.LayoutParams(-2, dp(44)).apply { leftMargin = dp(10) })
        return row
    }

    private fun fobUi() {
        if (!::fobText.isInitialized) return
        val on = Prefs.of(this).getBoolean(Prefs.FOB_ON, false) && FobService.running
        fobText.text = "Fob · " + FobService.status
        fobDetail.text = FobService.detail
        fobBtn.text = if (on) "Disconnect" else "Connect fob"
        (fobDot.background as GradientDrawable).setColor(when {
            FobService.connected -> 0xFF3FB950.toInt()
            on -> 0xFFE3B341.toInt()
            else -> 0xFF555555.toInt()
        })
    }

    fun toggleFob() {
        if (Prefs.of(this).getBoolean(Prefs.FOB_ON, false) && FobService.running) { FobService.stop(this); fobUi(); return }
        val need = listOf(Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.POST_NOTIFICATIONS).filter { !has(it) }
        if (need.isEmpty()) { FobService.start(this); fobUi() }
        else { afterPerms = { if (FobService.hasPerms(this)) FobService.start(this); fobUi() }; permLauncher.launch(need.toTypedArray()) }
    }

    private fun firstRun() {
        val p = Prefs.of(this)
        if (p.getBoolean(Prefs.ONBOARDED, false)) return
        p.edit().putBoolean(Prefs.ONBOARDED, true).apply()
        val need = listOf(Manifest.permission.POST_NOTIFICATIONS, Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT).filter { !has(it) }
        if (need.isNotEmpty()) permLauncher.launch(need.toTypedArray())
    }

    /** Called from the Settings page. */
    fun askPermission(what: String) {
        when (what) {
            "notifications" -> if (!has(Manifest.permission.POST_NOTIFICATIONS)) permLauncher.launch(arrayOf(Manifest.permission.POST_NOTIFICATIONS)) else appSettings()
            "nearby" -> if (!FobService.hasPerms(this)) permLauncher.launch(arrayOf(Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT)) else appSettings()
            "location" -> if (!has(Manifest.permission.ACCESS_FINE_LOCATION)) permLauncher.launch(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)) else appSettings()
            "whatsapp" -> startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
            "walocked" -> startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
            "contacts" -> if (!has(Manifest.permission.READ_CONTACTS)) permLauncher.launch(arrayOf(Manifest.permission.READ_CONTACTS)) else appSettings()
            "alarms" -> startActivity(Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:$packageName")))
            "battery" -> startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
            "channels" -> startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName))
            else -> appSettings()
        }
    }

    private fun appSettings() = startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))

    fun signedOut() {
        CookieManager.getInstance().removeAllCookies { CookieManager.getInstance().flush() }
        loaded.remove(TAB_HOME); loaded.remove(TAB_VOICE)
        voice.loadUrl("$SITE/login"); loaded.add(TAB_VOICE); voice.clearHistory()
        show(TAB_VOICE)
    }

    fun openExternal(url: String) {
        try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE)) }
        catch (e: ActivityNotFoundException) { }
    }

    // ---- web views ----

    @SuppressLint("SetJavaScriptEnabled")
    private fun base(w: WebView) {
        w.setBackgroundColor(Color.parseColor("#09090A"))
        w.overScrollMode = View.OVER_SCROLL_NEVER
        w.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            setGeolocationEnabled(true)
            setSupportMultipleWindows(false)
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            userAgentString = userAgentString + " ConductorIO/" + BuildConfig.VERSION_NAME
        }
        w.webChromeClient = object : WebChromeClient() {
            override fun onGeolocationPermissionsShowPrompt(origin: String, cb: GeolocationPermissions.Callback) {
                if (!origin.startsWith(SITE)) { cb.invoke(origin, false, false); return }
                if (has(Manifest.permission.ACCESS_FINE_LOCATION) || has(Manifest.permission.ACCESS_COARSE_LOCATION)) cb.invoke(origin, true, false)
                else { geoPending = origin to cb; permLauncher.launch(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)) }
            }
            override fun onPermissionRequest(request: PermissionRequest) { request.deny() }
            override fun onShowFileChooser(v: WebView, cb: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                filePending?.onReceiveValue(null); filePending = cb
                return try { fileLauncher.launch(params.createIntent()); true } catch (e: Exception) { filePending = null; false }
            }
        }
    }

    private fun site(start: String): WebView = WebView(this).apply {
        tag = start
        base(this)
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(this, false)
        webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                val u = r.url
                val host = u.host ?: ""
                if (u.scheme == "https" && host == "traceytech.app") {
                    if (u.path?.startsWith("/connect/google") == true) { googleInChrome(); return true }
                    // traceytech.app's home page now redirects to the portal: after signing in, stay on Voice
                    if (u.path == "/" || u.path.isNullOrEmpty()) { bridge.changed(); v.loadUrl("$SITE/voice"); return true }
                    return false
                }
                if (u.scheme == "https" && host == PORTAL_HOST) { bridge.changed(); v.loadUrl("$SITE/voice"); return true }
                if (host == "accounts.google.com") { googleInChrome(); return true }
                // everything else (maps, links in email) opens in the browser or its own app
                try {
                    val i = if (u.scheme == "intent") Intent.parseUri(u.toString(), Intent.URI_INTENT_SCHEME) else Intent(Intent.ACTION_VIEW, u)
                    startActivity(i)
                } catch (e: Exception) {}
                return true
            }
            override fun onPageFinished(v: WebView, url: String) {
                swipes[v]?.isRefreshing = false
                if (url.startsWith(SITE)) v.evaluateJavascript(siteJs, null)
                if (v === voice) v.evaluateJavascript(
                    "(function(){var f=document.getElementById('fob');if(f)f.style.display='none';" +
                        "var a=document.querySelector('header a[href=\"/\"]');if(a)a.parentNode.style.display='none';})()", null)
                if (url.startsWith("$SITE/") && !url.startsWith("$SITE/login")) {
                    CookieManager.getInstance().flush()
                    if (Net.signedIn()) bridge.changed()
                }
            }
            override fun onRenderProcessGone(v: WebView, d: RenderProcessGoneDetail): Boolean { recreate(); return true }
        }
        setDownloadListener { url, _, _, _, _ -> openExternal(url) }
    }

    /** The portal. Links to other sites open in their own app or the browser. */
    private fun web(start: String): WebView = WebView(this).apply {
        tag = start
        base(this)
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(this, false)
        webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                val u = r.url
                val host = u.host ?: ""
                if (u.scheme == "https") when (host) {
                    PORTAL_HOST -> {
                        if (u.path?.startsWith("/connect/google") == true) { googleInChrome(); return true }
                        return false
                    }
                    "traceytech.app" -> if (u.path == "/voice") { show(TAB_VOICE); return true }
                    "accounts.google.com" -> { googleInChrome(); return true }
                }
                try {
                    val i = if (u.scheme == "intent") Intent.parseUri(u.toString(), Intent.URI_INTENT_SCHEME) else Intent(Intent.ACTION_VIEW, u)
                    startActivity(i)
                } catch (e: Exception) {}
                return true
            }
            override fun onPageFinished(v: WebView, url: String) {
                swipes[v]?.isRefreshing = false
                v.evaluateJavascript(TOP_JS, null)
                CookieManager.getInstance().flush()
            }
            override fun onRenderProcessGone(v: WebView, d: RenderProcessGoneDetail): Boolean { recreate(); return true }
        }
        setDownloadListener { url, _, _, _, _ -> openExternal(url) }
    }

    private fun local(page: String): WebView {
        val loader = WebViewAssetLoader.Builder().addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this)).build()
        return WebView(this).apply {
            tag = LOCAL + page
            base(this)
            addJavascriptInterface(bridge, "Native")
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse? = loader.shouldInterceptRequest(r.url)
                override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                    if (r.url.host == "appassets.androidplatform.net") return false
                    openExternal(r.url.toString()); return true
                }
                override fun onRenderProcessGone(v: WebView, d: RenderProcessGoneDetail): Boolean { recreate(); return true }
                override fun onPageFinished(v: WebView, url: String) {
                    v.evaluateJavascript("(function(){if(window.__ttTop)return;window.__ttTop=1;var P=window.ConductorPage;" +
                        "function r(){try{P&&P.top((window.scrollY||0)<=0&&!document.querySelector('.sheet.on'));}catch(e){}}" +
                        "addEventListener('scroll',r,{passive:true});addEventListener('touchstart',r,{passive:true,capture:true});})()", null)
                }
            }
        }
    }

    fun localViews() = listOf(lists, settings)

    private fun googleInChrome() {
        AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
            .setTitle("Connect Google in Chrome")
            .setMessage("Google does not allow its sign-in inside apps. Open the portal in Chrome, sign in there, and connect Google once. The app then uses the same connection.")
            .setPositiveButton("Open Chrome") { _, _ -> openExternal("$PORTAL/") }
            .setNegativeButton("Not now", null)
            .show()
    }
}
