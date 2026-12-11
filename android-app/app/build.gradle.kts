plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "ir.navidclass.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "ir.novara.app"
        minSdk = 26
        targetSdk = 35
        versionCode = 15
        versionName = "2.1.10"
    }

    sourceSets.getByName("main").assets.srcDir(layout.buildDirectory.dir("generated/novaraWebAssets"))

    buildFeatures {
        buildConfig = true
    }

    flavorDimensions += "edition"
    productFlavors {
        create("creator") {
            dimension = "edition"
            applicationId = "ir.novara.creator"
            versionNameSuffix = "-creator"
            buildConfigField("String", "APP_EDITION", "\"creator\"")
            buildConfigField("String", "START_URL", "\"https://navidsad1391-boop.github.io/Class/#/dashboard/schools\"")
            manifestPlaceholders["appScheme"] = "novara-creator"
        }
        create("manager") {
            dimension = "edition"
            applicationId = "ir.novara.manager"
            versionNameSuffix = "-manager"
            buildConfigField("String", "APP_EDITION", "\"manager\"")
            buildConfigField("String", "START_URL", "\"https://navidsad1391-boop.github.io/Class/#/manager-gate\"")
            manifestPlaceholders["appScheme"] = "novara-manager"
        }
        create("teacher") {
            dimension = "edition"
            applicationId = "ir.novara.teacher"
            versionNameSuffix = "-teacher"
            buildConfigField("String", "APP_EDITION", "\"teacher\"")
            buildConfigField("String", "START_URL", "\"https://navidsad1391-boop.github.io/Class/#/teacher-gate\"")
            manifestPlaceholders["appScheme"] = "novara-teacher"
        }
        create("student") {
            dimension = "edition"
            applicationId = "ir.novara.student"
            versionNameSuffix = "-student"
            buildConfigField("String", "APP_EDITION", "\"student\"")
            buildConfigField("String", "START_URL", "\"https://navidsad1391-boop.github.io/Class/#/student-gate\"")
            manifestPlaceholders["appScheme"] = "novara-student"
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
}

// Never silently ship a network-only shell when the web build was skipped.
tasks.named("preBuild") {
    doFirst {
        check(layout.buildDirectory.file("generated/novaraWebAssets/index.html").get().asFile.isFile) {
            "Missing bundled UI. Run npm ci && npm run build:android:web from the repository root first."
        }
    }
}
