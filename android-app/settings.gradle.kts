pluginManagement {
    repositories {
        google()
        // Official Google-hosted Maven Central mirror avoids shared-runner Central 429s.
        maven { url = uri("https://maven-central.storage-download.googleapis.com/maven2/") }
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        // Official Google-hosted Maven Central mirror avoids shared-runner Central 429s.
        maven { url = uri("https://maven-central.storage-download.googleapis.com/maven2/") }
        mavenCentral()
    }
}
rootProject.name = "NOVARA"
include(":app")
