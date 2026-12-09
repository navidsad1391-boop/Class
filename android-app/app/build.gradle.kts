plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "ir.navidclass.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "ir.navidclass.app"
        minSdk = 26
        targetSdk = 35
        versionCode = 3
        versionName = "2.1.0"
    }

    buildFeatures {
        buildConfig = true
    }

    flavorDimensions += "edition"
    productFlavors {
        create("creator") {
            dimension = "edition"
            applicationId = "ir.navidclass.creator"
            versionNameSuffix = "-creator"
            buildConfigField("String", "APP_EDITION", "\"creator\"")
            buildConfigField("String", "START_URL", "\"https://navidsad1391-boop.github.io/Class/#/dashboard/rooms\"")
            manifestPlaceholders["appScheme"] = "navidclass-creator"
        }
        create("manager") {
            dimension = "edition"
            applicationId = "ir.navidclass.manager"
            versionNameSuffix = "-manager"
            buildConfigField("String", "APP_EDITION", "\"manager\"")
            buildConfigField("String", "START_URL", "\"https://navidsad1391-boop.github.io/Class/#/dashboard/schools\"")
            manifestPlaceholders["appScheme"] = "navidclass-manager"
        }
        create("teacher") {
            dimension = "edition"
            applicationId = "ir.navidclass.teacher"
            versionNameSuffix = "-teacher"
            buildConfigField("String", "APP_EDITION", "\"teacher\"")
            buildConfigField("String", "START_URL", "\"https://navidsad1391-boop.github.io/Class/#/teacher-gate\"")
            manifestPlaceholders["appScheme"] = "navidclass-teacher"
        }
        create("student") {
            dimension = "edition"
            applicationId = "ir.navidclass.student"
            versionNameSuffix = "-student"
            buildConfigField("String", "APP_EDITION", "\"student\"")
            buildConfigField("String", "START_URL", "\"https://navidsad1391-boop.github.io/Class/#/student-gate\"")
            manifestPlaceholders["appScheme"] = "navidclass-student"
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
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
}
