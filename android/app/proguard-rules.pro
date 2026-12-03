# MultiHunt — regras do R8
# Mantém as classes usadas pela interface JavaScript dos WebViews (quando forem adicionadas).
-keepclassmembers class * { @android.webkit.JavascriptInterface <methods>; }
# androidx.webkit (perfis de WebView)
-keep class androidx.webkit.** { *; }
-dontwarn androidx.webkit.**

-dontwarn org.bouncycastle.**
-dontwarn javax.naming.**
