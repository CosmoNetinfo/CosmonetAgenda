plugins { id("com.android.application"); id("org.jetbrains.kotlin.android"); id("org.jetbrains.kotlin.plugin.compose") }
android {
    namespace = "info.cosmonet.agenda"; compileSdk = 35
    defaultConfig { applicationId = "info.cosmonet.agenda"; minSdk = 26; targetSdk = 35; versionCode = 7; versionName = "1.3.0" }
    buildTypes { release { isMinifyEnabled = false; signingConfig = signingConfigs.getByName("debug") } }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures { compose = true }
}
dependencies {
    val bom = platform("androidx.compose:compose-bom:2024.12.01")
    implementation(bom); implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.compose.material3:material3"); implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.foundation:foundation")
    testImplementation("junit:junit:4.13.2")
}
// La CI compila solo assembleRelease: collegando i test unitari a quel task,
// un crash di logica come quello della 1.2.0 blocca la build invece di
// arrivare sul telefono. Se un test fallisce, l'APK non viene prodotto.
tasks.matching { it.name == "assembleRelease" }.configureEach { dependsOn("testReleaseUnitTest") }
