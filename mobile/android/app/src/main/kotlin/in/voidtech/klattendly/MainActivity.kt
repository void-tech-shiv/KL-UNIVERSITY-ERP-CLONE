package `in`.voidtech.klattendly

import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.os.StatFs
import android.provider.Settings
import android.view.Display
import android.view.WindowManager
import androidx.core.content.FileProvider
import io.flutter.embedding.android.FlutterFragmentActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.File
import java.security.MessageDigest

class MainActivity : FlutterFragmentActivity() {
    private val displayChannel = "in.voidtech.attendly/display"
    private val updaterChannel = "in.voidtech.attendly/updater"
    private val pushChannel = "in.voidtech.attendly/push"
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

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, pushChannel)
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "getPushStatus" -> {
                        result.success(
                            mapOf(
                                "fcmAvailable" to isFirebaseMessagingConfigured(),
                                "token" to ""
                            )
                        )
                    }
                    else -> result.notImplemented()
                }
            }

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, updaterChannel)
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "getDeviceInfo" -> {
                        result.success(
                            mapOf(
                                "packageName" to packageName,
                                "abis" to Build.SUPPORTED_ABIS.toList(),
                                "availableCacheBytes" to availableCacheBytes(),
                                "installedSignerSha256" to installedSigningSha256()
                            )
                        )
                    }
                    "inspectApk" -> {
                        val path = call.argument<String>("filePath")
                        if (path.isNullOrBlank()) {
                            result.error("INVALID_PATH", "Missing APK path", null)
                            return@setMethodCallHandler
                        }
                        Thread {
                            val metadata = inspectApkArchive(path)
                            runOnUiThread {
                                if (metadata == null) {
                                    result.error("INVALID_APK", "Could not inspect downloaded APK archive", null)
                                } else {
                                    result.success(metadata)
                                }
                            }
                        }.start()
                    }
                    "canRequestPackageInstalls" -> {
                        val allowed = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            packageManager.canRequestPackageInstalls()
                        } else {
                            true
                        }
                        result.success(allowed)
                    }
                    "openUnknownSourcesSettings" -> {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            val intent = Intent(
                                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                Uri.parse("package:$packageName")
                            ).apply {
                                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            }
                            startActivity(intent)
                        }
                        result.success(null)
                    }
                    "installApk" -> {
                        val path = call.argument<String>("filePath")
                        if (path.isNullOrBlank()) {
                            result.error("INVALID_PATH", "Missing APK file path", null)
                            return@setMethodCallHandler
                        }
                        try {
                            val apkFile = File(path)
                            if (!apkFile.exists()) {
                                result.error("MISSING_APK", "Downloaded APK file does not exist", null)
                                return@setMethodCallHandler
                            }
                            val apkUri = FileProvider.getUriForFile(
                                this,
                                "$packageName.fileprovider",
                                apkFile
                            )
                            val intent = Intent(Intent.ACTION_VIEW).apply {
                                setDataAndType(apkUri, "application/vnd.android.package-archive")
                                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                            }
                            startActivity(intent)
                            result.success(true)
                        } catch (e: Exception) {
                            result.error("INSTALL_ERROR", e.message ?: "Failed to launch installer", null)
                        }
                    }
                    "cleanupApkCache" -> {
                        Thread {
                            cleanupUpdatesDir()
                            runOnUiThread { result.success(null) }
                        }.start()
                    }
                    else -> result.notImplemented()
                }
            }
    }

    private fun availableCacheBytes(): Long {
        return try {
            val dir = File(cacheDir, "apk_updates").apply { mkdirs() }
            StatFs(dir.absolutePath).availableBytes
        } catch (_: Exception) {
            -1L
        }
    }

    private fun cleanupUpdatesDir() {
        try {
            val dir = File(cacheDir, "apk_updates")
            if (dir.exists()) {
                dir.listFiles()?.forEach { it.delete() }
            }
        } catch (_: Exception) {
        }
    }

    @Suppress("DEPRECATION")
    private fun extractSignerSha256(info: PackageInfo?): String {
        if (info == null) return ""
        val bytes: ByteArray? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            val signingInfo = info.signingInfo
            val signers = if (signingInfo?.hasMultipleSigners() == true) {
                signingInfo.apkContentsSigners
            } else {
                signingInfo?.signingCertificateHistory
            }
            signers?.firstOrNull()?.toByteArray()
        } else {
            info.signatures?.firstOrNull()?.toByteArray()
        }
        if (bytes == null) return ""
        val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
        return digest.joinToString("") { "%02x".format(it) }
    }

    @Suppress("DEPRECATION")
    private fun installedSigningSha256(): String {
        return try {
            val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                PackageManager.GET_SIGNING_CERTIFICATES
            } else {
                PackageManager.GET_SIGNATURES
            }
            val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                packageManager.getPackageInfo(
                    packageName,
                    PackageManager.PackageInfoFlags.of(flags.toLong())
                )
            } else {
                packageManager.getPackageInfo(packageName, flags)
            }
            extractSignerSha256(info)
        } catch (_: Exception) {
            ""
        }
    }

    @Suppress("DEPRECATION")
    private fun inspectApkArchive(filePath: String): Map<String, Any>? {
        return try {
            val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                PackageManager.GET_SIGNING_CERTIFICATES
            } else {
                PackageManager.GET_SIGNATURES
            }
            val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                packageManager.getPackageArchiveInfo(
                    filePath,
                    PackageManager.PackageInfoFlags.of(flags.toLong())
                )
            } else {
                packageManager.getPackageArchiveInfo(filePath, flags)
            } ?: return null
            val vCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                info.longVersionCode
            } else {
                info.versionCode.toLong()
            }
            mapOf(
                "packageName" to (info.packageName ?: ""),
                "versionCode" to vCode,
                "versionName" to (info.versionName ?: ""),
                "signerSha256" to extractSignerSha256(info)
            )
        } catch (_: Exception) {
            null
        }
    }

    private fun isFirebaseMessagingConfigured(): Boolean {
        return try {
            val appClass = Class.forName("com.google.firebase.FirebaseApp")
            val getApps = appClass.getMethod("getApps", Context::class.java)
            val apps = getApps.invoke(null, applicationContext) as? List<*>
            apps != null && apps.isNotEmpty()
        } catch (_: Exception) {
            false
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
