plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "br.multihunt.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "br.multihunt.app"
        minSdk = 26
        targetSdk = 35
        val v = (project.findProperty("mhVersion") as String?) ?: "1.2.34"
        val parts = v.split(".").map { it.toIntOrNull() ?: -1 }
        require(parts.size in 3..4 && parts[0] in 0..20 && parts.drop(1).all { it in 0..99 }) {
            "Versão inválida: $v"
        }
        versionCode = parts[0] * 1000000 + parts[1] * 10000 + parts[2] * 100 + parts.getOrElse(3) { 0 }
        versionName = v
    }
    buildFeatures {
        buildConfig = true
    }

    // Assinatura de release: usa a sua chave se as variáveis existirem
    // (no GitHub: secrets MULTIHUNT_KEYSTORE_BASE64, MULTIHUNT_KEYSTORE_PASSWORD,
    // MULTIHUNT_KEY_ALIAS, MULTIHUNT_KEY_PASSWORD). Sem elas, assina com a chave de debug.
    val ksPath = System.getenv("MULTIHUNT_KEYSTORE_PATH")
    if (project.findProperty("mhTester") == "true") {
        require(ksPath != null && file(ksPath).exists()) {
            "APK tester exige a mesma chave de assinatura da produção"
        }
    }
    signingConfigs {
        if (ksPath != null && file(ksPath).exists()) {
            create("release") {
                storeFile = file(ksPath)
                storePassword = System.getenv("MULTIHUNT_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("MULTIHUNT_KEY_ALIAS")
                keyPassword = System.getenv("MULTIHUNT_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            // R8 encolhe e embaralha o código (proteção básica contra cópia)
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    lint {
        abortOnError = false
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.recyclerview:recyclerview:1.3.2")
    implementation("androidx.drawerlayout:drawerlayout:1.2.0")
    // Perfis de WebView: cada conta com cookies/armazenamento isolados
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("com.journeyapps:zxing-android-embedded:4.3.0")
    // conferência da licença assinada (Ed25519) — o R8 mantém só o que é usado
    implementation("org.bouncycastle:bcprov-jdk18on:1.78.1")
}


