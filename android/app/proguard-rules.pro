# Add project specific ProGuard / R8 rules here.
# Keep Capacitor bridge, native plugins, and WebView JavaScript interfaces intact under R8 minification.

-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod,SourceFile,LineNumberTable

# Capacitor Core & Official Plugins
-keep class com.getcapacitor.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keepclassmembers class * {
    @com.getcapacitor.PluginMethod <methods>;
    @android.webkit.JavascriptInterface <methods>;
}

# AndroidX SplashScreen & AppCompat
-keep class androidx.core.splashscreen.** { *; }
-keep class ng.sabi.jambcbt.MainActivity { *; }

# Keep WebView bridge callbacks
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
