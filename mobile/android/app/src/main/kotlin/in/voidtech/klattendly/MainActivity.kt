package `in`.voidtech.klattendly

import android.content.Context
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.view.Display
import android.view.WindowManager
import io.flutter.embedding.android.FlutterFragmentActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterFragmentActivity() {
    private val displayChannel = "in.voidtech.attendly/display"
    private var performanceMode = "auto"

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        applyRefreshRatePreference()
    }

    override fun onResume() {
        super.onResume()
        applyRefreshRatePreference()
    }

    override fun onPause() {
        super.onPause()
        clearHighRefreshRateOverride()
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, displayChannel)
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "setPerformanceMode" -> {
                        val mode = call.argument<String>("mode") ?: "auto"
                        if (mode == "auto" || mode == "high" || mode == "battery") {
                            performanceMode = mode
                            runOnUiThread { applyRefreshRatePreference() }
                        }
                        result.success(null)
                    }
                    "getDisplayRefreshHz" -> {
                        result.success(currentDisplayRefreshHz())
                    }
                    else -> result.notImplemented()
                }
            }
    }

    private fun currentDisplayRefreshHz(): Double {
        return try {
            val display: Display? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                display
            } else {
                @Suppress("DEPRECATION")
                windowManager.defaultDisplay
            }
            display?.refreshRate?.toDouble() ?: 60.0
        } catch (_: Exception) {
            60.0
        }
    }

    private fun clearHighRefreshRateOverride() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            val lp = window.attributes
            if (lp.preferredDisplayModeId != 0) {
                lp.preferredDisplayModeId = 0
                window.attributes = lp
            }
        }
    }

    private fun applyRefreshRatePreference() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return
        val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
        val isPowerSave = pm?.isPowerSaveMode == true
        if (isPowerSave || performanceMode == "battery") {
            clearHighRefreshRateOverride()
            return
        }

        val display: Display = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            display ?: return
        } else {
            @Suppress("DEPRECATION")
            windowManager.defaultDisplay ?: return
        }

        val bestHighMode = display.supportedModes.maxByOrNull { it.refreshRate }
        val lp: WindowManager.LayoutParams = window.attributes
        val targetId = if (bestHighMode != null && bestHighMode.refreshRate > 61f) {
            bestHighMode.modeId
        } else {
            0
        }
        if (lp.preferredDisplayModeId != targetId) {
            lp.preferredDisplayModeId = targetId
            window.attributes = lp
        }
    }
}
