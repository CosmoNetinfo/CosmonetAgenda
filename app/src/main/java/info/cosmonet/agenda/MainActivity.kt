package info.cosmonet.agenda

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.graphics.BitmapFactory
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.LruCache
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.*
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.*
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.time.*
import java.time.format.DateTimeFormatter
import java.util.Locale
import java.util.concurrent.Executors

// Indirizzo precompilato del backend: modificabile dalla schermata Collegamento.
// Il token NON sta nel codice: lo inserisce Daniele una volta e resta nelle
// SharedPreferences private dell'app.
const val URL_BACKEND_PREDEFINITO = "https://cosmonet-agenda-backend.vercel.app/api/app-posts"

// Controllo aggiornamenti gratuito: l'app chiede a GitHub l'ultima
// release pubblica e, se è più nuova, avvisa e apre il download dell'APK.
// L'installazione la conferma sempre Android (fuori dal Play Store non
// esiste installazione silenziosa per un'app normale).
const val URL_ULTIMA_RELEASE =
    "https://api.github.com/repos/CosmoNetinfo/CosmonetAgenda/releases/latest"
private const val PREFS = "cosmonet_agenda"
private const val CHIAVE_URL = "backend_url"
private const val CHIAVE_TOKEN = "read_token"
private const val CHIAVE_AGGIORNAMENTO_RIMANDATO = "aggiornamento_rimandato"
private const val FILE_CACHE = "ultimi-post.json"

data class Aggiornamento(val versione: String, val urlApk: String)

data class Post(
    val data: String,
    val ora: String,
    val rubrica: String,
    val id: String,
    val immagine: String,
    val testo: String,
    val imageUrl: String = "",
    val status: String = "",
    val canale: String = "altro",
    val agendaId: String = "",
    val externalId: String = "",
    val titolo: String = ""
) {
    val piattaforma: String get() = etichettaPiattaforma(canale)
    val cancellato: Boolean get() = eCancellato(status)
    val giaSullaPiattaforma: Boolean get() = externalId.isNotBlank()
    val programmato: Boolean
        get() = when (status) {
            "scheduled", "draft" -> true
            "published", "archived", "cancelled", "cancellation_requested" -> false
            else -> !uscito
        }
    val quando: LocalDateTime get() = LocalDateTime.parse("${data}T$ora")
    val uscito: Boolean
        get() = when (status) {
            "published" -> true
            "scheduled", "draft", "archived", "cancelled", "cancellation_requested" -> false
            else -> quando.isBefore(LocalDateTime.now(ZoneId.of("Europe/Rome")))
        }
    val statoEtichetta: String
        get() = when (status) {
            "published" -> "Uscito"
            "scheduled" -> "Programmato"
            "draft" -> "Bozza"
            "archived" -> "Archiviato"
            "cancelled" -> "Cancellato da te"
            "cancellation_requested" -> "Cancellazione chiesta"
            else -> if (uscito) "Uscito" else "Programmato"
        }
    val statoColore: Color
        get() = when (status) {
            "published" -> Verde
            "scheduled" -> Giallo
            "draft" -> Azzurro
            "archived" -> Color.Gray
            "cancelled" -> Rosso
            "cancellation_requested" -> Arancio
            else -> if (uscito) Verde else Giallo
        }
}

val Blu = Color(0xFF07142E)
val Carta = Color(0xFF10244D)
val Azzurro = Color(0xFF38BDF8)
val Verde = Color(0xFF34D399)
val Giallo = Color(0xFFFBBF24)
val Rosso = Color(0xFFF87171)
val Arancio = Color(0xFFFB923C)

// Lavoro di rete fuori dal thread principale, risultati riportati sulla UI.
private val esecutoreRete = Executors.newSingleThreadExecutor()
private val esecutoreImmagini = Executors.newCachedThreadPool()
private val gestorePrincipale = Handler(Looper.getMainLooper())

class MainActivity : ComponentActivity() {
    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        setContent { Agenda() }
    }
}

@Composable
fun Agenda() {
    val ctx = LocalContext.current
    val prefs = remember { ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE) }
    var backendUrl by remember { mutableStateOf(prefs.getString(CHIAVE_URL, null)?.takeIf { it.isNotBlank() } ?: URL_BACKEND_PREDEFINITO) }
    var token by remember { mutableStateOf(prefs.getString(CHIAVE_TOKEN, "") ?: "") }

    // All'avvio: ultima risposta salvata (cache), altrimenti dati inclusi nell'app.
    val iniziali = remember { caricaCache(ctx) }
    var posts by remember { mutableStateOf(iniziali ?: caricaAsset(ctx)) }
    var fonte by remember { mutableStateOf(if (iniziali != null) "Cache" else "Offline") }
    var messaggio by remember {
        mutableStateOf(
            if (iniziali != null) "Ultimi dati salvati sul telefono."
            else "Dati inclusi nell'app. Collega il backend per aggiornarli."
        )
    }
    var caricamento by remember { mutableStateOf(false) }
    var filtro by remember { mutableStateOf("Tutti") }
    var sel by remember { mutableStateOf<Post?>(null) }
    var stats by remember { mutableStateOf(false) }
    var collegamento by remember { mutableStateOf(false) }
    var vistaGiorno by remember { mutableStateOf(true) }
    var dataSelezionata by remember { mutableStateOf<String?>(null) }
    var aggiornamento by remember { mutableStateOf<Aggiornamento?>(null) }
    var postDaCancellare by remember { mutableStateOf<Post?>(null) }
    var azioneInCorso by remember { mutableStateOf(false) }
    val versioneApp = remember { versioneInstallata(ctx) }

    fun aggiorna(urlDaUsare: String, tokenDaUsare: String) {
        if (caricamento) return
        if (tokenDaUsare.isBlank()) {
            messaggio = "Manca il token: inseriscilo in Collegamento."
            collegamento = true
            return
        }
        if (!urlValido(urlDaUsare)) {
            messaggio = "Indirizzo backend non valido: deve iniziare con https://"
            collegamento = true
            return
        }
        caricamento = true
        messaggio = "Aggiorno dal backend…"
        esecutoreRete.execute {
            val esito = runCatching {
                val json = scaricaPost(urlDaUsare.trim(), tokenDaUsare.trim())
                val nuovi = analizzaPost(json)
                if (nuovi.isEmpty()) throw IllegalStateException("Il backend non ha restituito post.")
                // Cache dell'ultimo JSON valido, per ripartire anche senza rete.
                runCatching { salvaCache(ctx, json) }
                nuovi
            }
            gestorePrincipale.post {
                caricamento = false
                esito.onSuccess { nuovi ->
                    posts = nuovi
                    fonte = "Online"
                    sel = null
                    messaggio = "Aggiornato dal backend: ${nuovi.size} post."
                }.onFailure { errore ->
                    fonte = if (File(ctx.filesDir, FILE_CACHE).exists()) "Cache" else "Offline"
                    messaggio = errore.message ?: "Connessione non riuscita."
                }
            }
        }
    }

    // Cancella/ripristina un post dal backend: la decisione resta scritta
    // in Agenda (stato cancelled/cancellation_requested), così Cosmo la
    // vede e non pubblica il post. Non è un nascondi locale.
    fun azionePost(post: Post, azione: String) {
        if (azioneInCorso) return
        if (post.agendaId.isBlank() || token.isBlank()) {
            messaggio = "Per cancellare dall'app serve il collegamento online: tocca Aggiorna e riprova."
            return
        }
        azioneInCorso = true
        messaggio = if (azione == "cancel") "Cancello il post…" else "Ripristino il post…"
        esecutoreRete.execute {
            val esito = runCatching {
                val nuovoStato = inviaAzionePost(backendUrl, token, post.agendaId, azione)
                // Rilegge l'elenco vero dal backend e aggiorna la cache:
                // così anche riaprendo l'app senza rete il post resta cancellato.
                val json = scaricaPost(backendUrl.trim(), token.trim())
                val nuovi = analizzaPost(json)
                runCatching { salvaCache(ctx, json) }
                nuovoStato to nuovi
            }
            gestorePrincipale.post {
                azioneInCorso = false
                postDaCancellare = null
                esito.onSuccess { (nuovoStato, nuovi) ->
                    posts = nuovi
                    fonte = "Online"
                    sel = nuovi.firstOrNull { it.agendaId == post.agendaId }
                    messaggio = when {
                        azione == "restore" -> "Post ripristinato in Agenda."
                        nuovoStato == "cancellation_requested" ->
                            "Cancellazione chiesta: Cosmo la vede e lo cancella anche su ${post.piattaforma}."
                        else -> "Post cancellato: Cosmo lo vede in Agenda e non lo pubblicherà."
                    }
                }.onFailure { errore ->
                    messaggio = errore.message ?: "Cancellazione non riuscita: riprova."
                }
            }
        }
    }

    // Se il collegamento è già salvato, prova subito ad aggiornare all'apertura.
    LaunchedEffect(Unit) { if (token.isNotBlank()) aggiorna(backendUrl, token) }

    // Controllo aggiornamenti all'apertura, in silenzio: se GitHub non
    // risponde o non c'è nulla di nuovo, non succede niente. Se Daniele
    // rimanda una versione, quella non viene più riproposta.
    LaunchedEffect(Unit) {
        esecutoreRete.execute {
            val trovato = runCatching { cercaAggiornamento(versioneApp) }.getOrNull()
            if (trovato != null &&
                prefs.getString(CHIAVE_AGGIORNAMENTO_RIMANDATO, null) != trovato.versione
            ) {
                gestorePrincipale.post { aggiornamento = trovato }
            }
        }
    }

    val rubriche = listOf("Tutti") + posts.map { it.rubrica }.distinct()
    val filtroEffettivo = if (filtro in rubriche) filtro else "Tutti"
    val visibili = if (filtroEffettivo == "Tutti") posts else posts.filter { it.rubrica == filtroEffettivo }
    val giorni = visibili.groupBy { it.data }.toSortedMap()
    val oggi = LocalDate.now(ZoneId.of("Europe/Rome")).toString()
    // Attenzione: giorni è una TreeMap (toSortedMap) e containsKey(null)
    // lancia NullPointerException. La selezione va controllata prima con
    // ?.takeIf, mai con "dataSelezionata in giorni" quando può essere null:
    // era il crash all'avvio della 1.2.0.
    val dataEffettiva = scegliData(giorni, dataSelezionata, oggi)
    val postGiorno = dataEffettiva?.let { giorni[it].orEmpty() }.orEmpty()
    val daMostrare = if (vistaGiorno) postGiorno else visibili

    MaterialTheme(
        colorScheme = darkColorScheme(
            primary = Azzurro, background = Blu, surface = Carta,
            onBackground = Color.White, onSurface = Color.White
        )
    ) {
        Surface(Modifier.fillMaxSize(), color = Blu) {
            when {
                sel != null -> Anteprima(
                    p = sel!!,
                    azioneInCorso = azioneInCorso,
                    indietro = { sel = null },
                    onCancella = { postDaCancellare = it },
                    onRipristina = { azionePost(it, "restore") }
                )
                stats -> Statistiche(posts) { stats = false }
                collegamento -> Collegamento(
                    urlIniziale = backendUrl,
                    tokenIniziale = token,
                    fonte = fonte,
                    messaggio = messaggio,
                    onIndietro = { collegamento = false },
                    onSalva = { nuovoUrl, nuovoToken, aggiornaDopo ->
                        prefs.edit()
                            .putString(CHIAVE_URL, nuovoUrl)
                            .putString(CHIAVE_TOKEN, nuovoToken)
                            .apply()
                        backendUrl = nuovoUrl
                        token = nuovoToken
                        collegamento = false
                        messaggio = "Collegamento salvato sul telefono."
                        if (aggiornaDopo) aggiorna(nuovoUrl, nuovoToken)
                    },
                    onCancellaToken = {
                        prefs.edit().remove(CHIAVE_TOKEN).apply()
                        token = ""
                        messaggio = "Token cancellato dal telefono."
                    }
                )
                else -> Column(Modifier.fillMaxSize().padding(16.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        AssetImg("logo.png", Modifier.size(52.dp).clip(CircleShape))
                        Spacer(Modifier.width(12.dp))
                        Column {
                            Text("Cosmonet Agenda", fontSize = 26.sp, fontWeight = FontWeight.Bold)
                            Text("Post programmati e usciti 👽 · v$versioneApp", color = Azzurro)
                        }
                    }
                    Spacer(Modifier.height(10.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Badge(
                            "● $fonte",
                            when (fonte) {
                                "Online" -> Verde
                                "Cache" -> Giallo
                                else -> Color.LightGray
                            }
                        )
                        Spacer(Modifier.width(10.dp))
                        Text(messaggio, color = Color.LightGray, fontSize = 13.sp, modifier = Modifier.weight(1f))
                    }
                    Spacer(Modifier.height(10.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(
                            onClick = { aggiorna(backendUrl, token) },
                            enabled = !caricamento,
                            modifier = Modifier.weight(1f),
                            contentPadding = PaddingValues(horizontal = 8.dp, vertical = 8.dp)
                        ) { Text(if (caricamento) "Aggiorno…" else "Aggiorna", fontSize = 13.sp) }
                        Button(
                            onClick = { collegamento = true },
                            modifier = Modifier.weight(1f),
                            contentPadding = PaddingValues(horizontal = 8.dp, vertical = 8.dp)
                        ) { Text("Collegamento", fontSize = 13.sp) }
                        Button(
                            onClick = { stats = true },
                            modifier = Modifier.weight(1f),
                            contentPadding = PaddingValues(horizontal = 8.dp, vertical = 8.dp)
                        ) { Text("Statistiche", fontSize = 13.sp) }
                    }
                    aggiornamento?.let { nuovo ->
                        Spacer(Modifier.height(12.dp))
                        Card(
                            colors = CardDefaults.cardColors(containerColor = Carta),
                            shape = RoundedCornerShape(18.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(Modifier.padding(14.dp)) {
                                Text(
                                    "⬆️ Nuova versione ${nuovo.versione} disponibile",
                                    fontWeight = FontWeight.Bold, color = Verde
                                )
                                Spacer(Modifier.height(4.dp))
                                Text(
                                    "Hai la v$versioneApp. Tocca Scarica APK: si apre il " +
                                        "download ufficiale su GitHub e Android ti chiederà " +
                                        "di confermare l'installazione sopra questa versione. " +
                                        "I dati e il collegamento restano.",
                                    color = Color.LightGray, fontSize = 13.sp
                                )
                                Spacer(Modifier.height(8.dp))
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Button(
                                        onClick = {
                                            runCatching {
                                                ctx.startActivity(
                                                    Intent(Intent.ACTION_VIEW, Uri.parse(nuovo.urlApk))
                                                )
                                            }
                                        },
                                        modifier = Modifier.weight(1f)
                                    ) { Text("Scarica APK", fontSize = 13.sp) }
                                    OutlinedButton(
                                        onClick = {
                                            prefs.edit()
                                                .putString(CHIAVE_AGGIORNAMENTO_RIMANDATO, nuovo.versione)
                                                .apply()
                                            aggiornamento = null
                                        },
                                        modifier = Modifier.weight(1f)
                                    ) { Text("Più tardi", fontSize = 13.sp) }
                                }
                            }
                        }
                    }
                    Spacer(Modifier.height(12.dp))
                    Row(Modifier.horizontalScroll(rememberScrollState())) {
                        rubriche.forEach { r ->
                            FilterChip(selected = filtroEffettivo == r, onClick = { filtro = r }, label = { Text(r) })
                            Spacer(Modifier.width(8.dp))
                        }
                    }
                    Spacer(Modifier.height(10.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(
                            selected = vistaGiorno,
                            onClick = { vistaGiorno = true },
                            label = { Text("📅 Giorno") },
                            modifier = Modifier.weight(1f)
                        )
                        FilterChip(
                            selected = !vistaGiorno,
                            onClick = { vistaGiorno = false },
                            label = { Text("☰ Tutti i giorni") },
                            modifier = Modifier.weight(1f)
                        )
                    }
                    if (vistaGiorno) {
                        Spacer(Modifier.height(10.dp))
                        Row(Modifier.horizontalScroll(rememberScrollState())) {
                            giorni.forEach { (data, lista) ->
                                FilterChip(
                                    selected = data == dataEffettiva,
                                    onClick = { dataSelezionata = data },
                                    label = { Text("${giornoBreve(data)} · ${lista.size}") }
                                )
                                Spacer(Modifier.width(8.dp))
                            }
                        }
                        Spacer(Modifier.height(10.dp))
                        Card(
                            Modifier.fillMaxWidth(),
                            colors = CardDefaults.cardColors(containerColor = Carta),
                            shape = RoundedCornerShape(20.dp)
                        ) {
                            Column(Modifier.padding(16.dp)) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    val dateList = giorni.keys.toList()
                                    val indice = dateList.indexOf(dataEffettiva)
                                    Button(
                                        onClick = { dataSelezionata = dateList.getOrNull(indice - 1) },
                                        enabled = indice > 0,
                                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp)
                                    ) { Text("←") }
                                    Column(
                                        Modifier.weight(1f),
                                        horizontalAlignment = Alignment.CenterHorizontally
                                    ) {
                                        Text(
                                            dataEffettiva?.let { giorno(it) } ?: "Nessun giorno",
                                            fontSize = 19.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = Azzurro
                                        )
                                        Text(
                                            "${postGiorno.size} post in questo giorno",
                                            fontSize = 24.sp,
                                            fontWeight = FontWeight.Bold
                                        )
                                        Text(
                                            "${postGiorno.count { it.programmato }} programmati · ${postGiorno.count { it.uscito }} usciti" + if (postGiorno.any { it.cancellato }) " · ${postGiorno.count { it.cancellato }} cancellati" else "",
                                            color = Color.LightGray
                                        )
                                    }
                                    Button(
                                        onClick = { dataSelezionata = dateList.getOrNull(indice + 1) },
                                        enabled = indice >= 0 && indice < dateList.lastIndex,
                                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp)
                                    ) { Text("→") }
                                }
                                if (oggi in giorni && dataEffettiva != oggi) {
                                    Spacer(Modifier.height(8.dp))
                                    Button(
                                        onClick = { dataSelezionata = oggi },
                                        modifier = Modifier.fillMaxWidth()
                                    ) { Text("Vai a oggi") }
                                }
                            }
                        }
                    } else {
                        Text(
                            "${visibili.count { it.programmato }} programmati · ${visibili.count { it.uscito }} usciti · ${giorni.size} giorni",
                            color = Color.LightGray,
                            modifier = Modifier.padding(vertical = 8.dp)
                        )
                    }
                    Spacer(Modifier.height(12.dp))
                    LazyColumn(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                        if (daMostrare.isEmpty()) {
                            item { Text("Nessun post da mostrare.", color = Color.LightGray) }
                        }
                        daMostrare.groupBy { it.data }.forEach { (data, lista) ->
                            if (!vistaGiorno) item {
                                Text(
                                    "${giorno(data)} · ${lista.size} post", fontSize = 20.sp, fontWeight = FontWeight.Bold,
                                    color = Azzurro, modifier = Modifier.padding(top = 8.dp)
                                )
                            }
                            items(lista) { p ->
                                Card(
                                    Modifier.fillMaxWidth().clickable { sel = p },
                                    colors = CardDefaults.cardColors(containerColor = Carta),
                                    shape = RoundedCornerShape(20.dp)
                                ) {
                                    PostImg(p, Modifier.fillMaxWidth())
                                    Column(Modifier.padding(16.dp)) {
                                        Row(verticalAlignment = Alignment.CenterVertically) {
                                            PiattaformaBadge(p.canale)
                                            Spacer(Modifier.weight(1f))
                                            Badge(p.statoEtichetta, p.statoColore)
                                        }
                                        Spacer(Modifier.height(8.dp))
                                        Text("${p.ora} · ${p.rubrica}", fontWeight = FontWeight.Bold)
                                        Spacer(Modifier.height(8.dp))
                                        Text(
                                            p.testo, maxLines = 5,
                                            color = if (p.cancellato) Color.Gray else Color.White
                                        )
                                        Spacer(Modifier.height(10.dp))
                                        if (p.cancellato) {
                                            OutlinedButton(
                                                onClick = { azionePost(p, "restore") },
                                                enabled = !azioneInCorso && p.agendaId.isNotBlank(),
                                                modifier = Modifier.fillMaxWidth()
                                            ) { Text("↩ Ripristina post") }
                                        } else if (p.status != "archived") {
                                            OutlinedButton(
                                                onClick = { postDaCancellare = p },
                                                enabled = !azioneInCorso,
                                                colors = ButtonDefaults.outlinedButtonColors(contentColor = Rosso),
                                                modifier = Modifier.fillMaxWidth()
                                            ) { Text("🗑 Cancella post") }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
            postDaCancellare?.let { post ->
                AlertDialog(
                    onDismissRequest = { if (!azioneInCorso) postDaCancellare = null },
                    title = { Text("Cancellare questo post?") },
                    text = {
                        Column {
                            PiattaformaBadge(post.canale)
                            Spacer(Modifier.height(10.dp))
                            Text(
                                "${giorno(post.data)} · ${post.ora} · ${post.rubrica}",
                                fontWeight = FontWeight.Bold
                            )
                            if (post.titolo.isNotBlank()) {
                                Spacer(Modifier.height(4.dp))
                                Text(post.titolo)
                            }
                            Spacer(Modifier.height(10.dp))
                            Text(spiegazioneCancellazione(post.piattaforma, post.giaSullaPiattaforma))
                            Spacer(Modifier.height(8.dp))
                            Text("Se cambi idea, dopo puoi toccare Ripristina.", color = Color.Gray)
                        }
                    },
                    confirmButton = {
                        Button(
                            onClick = { azionePost(post, "cancel") },
                            enabled = !azioneInCorso,
                            colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFB91C1C))
                        ) { Text(if (azioneInCorso) "Cancello…" else "Sì, cancella") }
                    },
                    dismissButton = {
                        OutlinedButton(
                            onClick = { postDaCancellare = null },
                            enabled = !azioneInCorso
                        ) { Text("No, lascialo") }
                    }
                )
            }
        }
    }
}

@Composable
fun Collegamento(
    urlIniziale: String,
    tokenIniziale: String,
    fonte: String,
    messaggio: String,
    onIndietro: () -> Unit,
    onSalva: (String, String, Boolean) -> Unit,
    onCancellaToken: () -> Unit
) {
    var url by remember(urlIniziale) { mutableStateOf(urlIniziale) }
    var token by remember(tokenIniziale) { mutableStateOf(tokenIniziale) }
    var errore by remember { mutableStateOf("") }

    fun salva(aggiornaDopo: Boolean) {
        val u = url.trim()
        val t = token.trim()
        errore = when {
            !urlValido(u) -> "L'indirizzo deve iniziare con https:// ed essere completo."
            t.isBlank() -> "Inserisci il token app."
            else -> ""
        }
        if (errore.isEmpty()) onSalva(u, t, aggiornaDopo)
    }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
        Button(onClick = onIndietro) { Text("← Agenda") }
        Spacer(Modifier.height(14.dp))
        Text("Collegamento backend", fontSize = 26.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(8.dp))
        Text(
            "L'app legge i post futuri dal backend e con lo stesso token può solo " +
                "cancellare o ripristinare un post quando lo chiedi tu. Il token si inserisce " +
                "una volta sola e resta salvato in privato su questo telefono: non è scritto nel codice dell'app.",
            color = Color.LightGray
        )
        Spacer(Modifier.height(10.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Badge(
                "● $fonte",
                when (fonte) {
                    "Online" -> Verde
                    "Cache" -> Giallo
                    else -> Color.LightGray
                }
            )
            Spacer(Modifier.width(10.dp))
            Text(messaggio, color = Color.LightGray, fontSize = 13.sp)
        }
        Spacer(Modifier.height(18.dp))
        OutlinedTextField(
            value = url,
            onValueChange = { url = it },
            label = { Text("Indirizzo backend") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )
        Spacer(Modifier.height(14.dp))
        OutlinedTextField(
            value = token,
            onValueChange = { token = it },
            label = { Text("Token app (lettura e cancellazione)") },
            singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            modifier = Modifier.fillMaxWidth()
        )
        if (errore.isNotEmpty()) {
            Spacer(Modifier.height(10.dp))
            Text(errore, color = Color(0xFFF87171))
        }
        Spacer(Modifier.height(20.dp))
        Button(onClick = { salva(true) }, modifier = Modifier.fillMaxWidth()) {
            Text("Salva e aggiorna")
        }
        Spacer(Modifier.height(10.dp))
        OutlinedButton(onClick = { salva(false) }, modifier = Modifier.fillMaxWidth()) {
            Text("Salva senza aggiornare")
        }
        if (tokenIniziale.isNotBlank()) {
            Spacer(Modifier.height(10.dp))
            OutlinedButton(onClick = onCancellaToken, modifier = Modifier.fillMaxWidth()) {
                Text("Cancella token dal telefono")
            }
        }
        Spacer(Modifier.height(16.dp))
        Text(
            "Senza rete l'app mostra l'ultimo elenco scaricato (Cache); " +
                "se non ha mai scaricato nulla, usa i dati inclusi nell'app (Offline).",
            color = Color.LightGray, fontSize = 13.sp
        )
    }
}

// ---------- Dati: rete, cache, asset ----------

fun urlValido(u: String): Boolean =
    u.trim().startsWith("https://") &&
        runCatching { URL(u.trim()).host.isNotBlank() }.getOrDefault(false)

fun scaricaPost(url: String, token: String): String {
    val connessione = URL(url).openConnection() as HttpURLConnection
    try {
        connessione.requestMethod = "GET"
        connessione.connectTimeout = 10_000
        connessione.readTimeout = 15_000
        connessione.setRequestProperty("Authorization", "Bearer $token")
        connessione.setRequestProperty("Accept", "application/json")
        val codice = connessione.responseCode
        if (codice == 401 || codice == 403) {
            throw IllegalStateException("Token non accettato dal backend (HTTP $codice). Controllalo in Collegamento.")
        }
        if (codice != 200) {
            throw IllegalStateException("Backend non raggiungibile correttamente (HTTP $codice).")
        }
        return connessione.inputStream.bufferedReader(Charsets.UTF_8).readText()
    } catch (e: IllegalStateException) {
        throw e
    } catch (e: Exception) {
        throw IllegalStateException("Connessione non riuscita: controllo rete o indirizzo backend.")
    } finally {
        connessione.disconnect()
    }
}

// Invia cancel/restore al backend con il token app e ritorna il nuovo stato.
fun inviaAzionePost(urlBackend: String, token: String, agendaId: String, azione: String): String {
    val url = urlAzionePost(urlBackend, agendaId, azione)
    val connessione = URL(url).openConnection() as HttpURLConnection
    try {
        connessione.requestMethod = "POST"
        connessione.connectTimeout = 10_000
        connessione.readTimeout = 15_000
        connessione.doOutput = true
        connessione.setRequestProperty("Authorization", "Bearer $token")
        connessione.setRequestProperty("Content-Type", "application/json")
        connessione.setRequestProperty("Accept", "application/json")
        connessione.outputStream.use { it.write("{}".toByteArray(Charsets.UTF_8)) }
        val codice = connessione.responseCode
        if (codice == 401 || codice == 403) {
            throw IllegalStateException("Token non accettato dal backend (HTTP $codice). Controllalo in Collegamento.")
        }
        if (codice != 200) {
            throw IllegalStateException("Cancellazione non riuscita (HTTP $codice): il post non è stato cancellato.")
        }
        val risposta = JSONObject(connessione.inputStream.bufferedReader(Charsets.UTF_8).readText())
        return risposta.optString("status")
    } catch (e: IllegalStateException) {
        throw e
    } catch (e: Exception) {
        throw IllegalStateException("Connessione non riuscita: il post non è stato cancellato. Riprova con rete attiva.")
    } finally {
        connessione.disconnect()
    }
}

// ---------- Aggiornamenti da GitHub Releases ----------

fun versioneInstallata(ctx: Context): String = runCatching {
    @Suppress("DEPRECATION")
    ctx.packageManager.getPackageInfo(ctx.packageName, 0).versionName ?: "0"
}.getOrDefault("0")

// Confronto numerico pezzo per pezzo: "1.2.0" > "1.1.1", "v1.2" = "1.2.0".
fun versionePiuNuova(candidata: String, installata: String): Boolean {
    fun pezzi(v: String) = v.trim().removePrefix("v").removePrefix("V")
        .split(".").map { it.takeWhile { c -> c.isDigit() }.toIntOrNull() ?: 0 }
    val a = pezzi(candidata)
    val b = pezzi(installata)
    for (i in 0 until maxOf(a.size, b.size)) {
        val x = a.getOrElse(i) { 0 }
        val y = b.getOrElse(i) { 0 }
        if (x != y) return x > y
    }
    return false
}

// Chiede l'ultima release pubblica; ritorna l'aggiornamento solo se è più
// nuovo e contiene un APK scaricabile da github.com. Altrimenti null.
fun cercaAggiornamento(versioneApp: String): Aggiornamento? {
    val connessione = URL(URL_ULTIMA_RELEASE).openConnection() as HttpURLConnection
    try {
        connessione.requestMethod = "GET"
        connessione.connectTimeout = 10_000
        connessione.readTimeout = 15_000
        connessione.setRequestProperty("Accept", "application/vnd.github+json")
        connessione.setRequestProperty("User-Agent", "CosmonetAgenda-Android")
        if (connessione.responseCode != 200) return null
        val release = JSONObject(
            connessione.inputStream.bufferedReader(Charsets.UTF_8).readText()
        )
        if (release.optBoolean("draft") || release.optBoolean("prerelease")) return null
        val versione = release.optString("tag_name").trim().removePrefix("v")
        if (versione.isBlank() || !versionePiuNuova(versione, versioneApp)) return null
        val assets = release.optJSONArray("assets") ?: return null
        for (i in 0 until assets.length()) {
            val asset = assets.optJSONObject(i) ?: continue
            val nome = asset.optString("name")
            val url = asset.optString("browser_download_url")
            val host = runCatching { URL(url).host }.getOrNull()
            if (nome.endsWith(".apk", ignoreCase = true) &&
                url.startsWith("https://") && host == "github.com"
            ) {
                return Aggiornamento(versione, url)
            }
        }
        return null
    } finally {
        connessione.disconnect()
    }
}

fun salvaCache(ctx: Context, json: String) {
    val tmp = File(ctx.filesDir, "$FILE_CACHE.tmp")
    tmp.writeText(json, Charsets.UTF_8)
    val destinazione = File(ctx.filesDir, FILE_CACHE)
    if (!tmp.renameTo(destinazione)) {
        destinazione.writeText(json, Charsets.UTF_8)
        tmp.delete()
    }
}

fun caricaCache(ctx: Context): List<Post>? = runCatching {
    val f = File(ctx.filesDir, FILE_CACHE)
    if (!f.exists()) return null
    analizzaPost(f.readText(Charsets.UTF_8)).takeIf { it.isNotEmpty() }
}.getOrNull()

fun caricaAsset(ctx: Context): List<Post> = runCatching {
    analizzaPost(ctx.assets.open("dati.json").bufferedReader().readText())
}.getOrDefault(emptyList())

// Accetta sia un elenco JSON diretto sia un oggetto con chiave posts/items/data,
// e sia i campi italiani dell'app sia quelli inglesi del backend.
fun analizzaPost(json: String): List<Post> {
    val testo = json.trim()
    val elenco: JSONArray = if (testo.startsWith("[")) {
        JSONArray(testo)
    } else {
        val oggetto = JSONObject(testo)
        oggetto.optJSONArray("posts")
            ?: oggetto.optJSONArray("items")
            ?: oggetto.optJSONArray("data")
            ?: JSONArray()
    }
    val posts = mutableListOf<Post>()
    for (i in 0 until elenco.length()) {
        val o = elenco.optJSONObject(i) ?: continue
        val (data, ora) = dataOra(o)
        if (data.isBlank() || ora.isBlank()) continue
        if (runCatching { LocalDateTime.parse("${data}T$ora") }.isFailure) continue

        var immagine = stringa(o, "immagine").ifBlank { stringa(o, "image") }
            .ifBlank { stringa(o, "imageName") }
        var imageUrl = stringa(o, "imageUrl").ifBlank { stringa(o, "image_url") }
        if (imageUrl.isBlank() && immagine.startsWith("http")) {
            imageUrl = immagine
            immagine = ""
        }

        val titolo = stringa(o, "title")
        val corpo = stringa(o, "testo").ifBlank { stringa(o, "body") }.ifBlank { stringa(o, "text") }
        val testoPost = when {
            corpo.isNotBlank() && titolo.isNotBlank() && !corpo.startsWith(titolo) -> "$titolo\n\n$corpo"
            corpo.isNotBlank() -> corpo
            else -> titolo
        }
        val rubrica = stringa(o, "rubrica")
            .ifBlank { stringa(o, "channel") }
            .ifBlank { stringa(o, "category") }
            .ifBlank { "Post" }
            .replaceFirstChar { it.uppercase() }

        posts += Post(
            data = data,
            ora = ora,
            rubrica = rubrica,
            id = stringa(o, "id"),
            immagine = immagine,
            testo = testoPost,
            imageUrl = imageUrl,
            status = stringa(o, "status").ifBlank { stringa(o, "stato") }.trim().lowercase(),
            canale = stringa(o, "channel").ifBlank { stringa(o, "canale") }
                .trim().lowercase().ifBlank { "altro" },
            agendaId = stringa(o, "agendaId"),
            externalId = stringa(o, "externalId"),
            titolo = titolo
        )
    }
    return posts.sortedBy { it.quando }
}

// optString su un campo JSON null restituisce la parola "null", non "":
// senza questo controllo un post archiviato senza data o senza immagine
 // viene letto con valori finti. Qui null e assente valgono entrambi "".
private fun stringa(o: JSONObject, chiave: String): String =
    if (o.isNull(chiave)) "" else o.optString(chiave)

private fun dataOra(o: JSONObject): Pair<String, String> {
    var data = stringa(o, "data").ifBlank { stringa(o, "date") }
    var ora = normalizzaOra(stringa(o, "ora").ifBlank { stringa(o, "time") })
    if (data.isBlank() || ora.isBlank()) {
        val quando = stringa(o, "scheduledAt")
            .ifBlank { stringa(o, "scheduled_at") }
            .ifBlank { stringa(o, "datetime") }
        if (quando.isNotBlank()) {
            val roma = ZoneId.of("Europe/Rome")
            val locale: LocalDateTime? =
                runCatching { OffsetDateTime.parse(quando).atZoneSameInstant(roma).toLocalDateTime() }.getOrNull()
                    ?: runCatching { Instant.parse(quando).atZone(roma).toLocalDateTime() }.getOrNull()
                    ?: runCatching { LocalDateTime.parse(quando) }.getOrNull()
            if (locale != null) {
                if (data.isBlank()) data = locale.toLocalDate().toString()
                if (ora.isBlank()) ora = locale.format(DateTimeFormatter.ofPattern("HH:mm"))
            }
        }
    }
    return data to ora
}

private fun normalizzaOra(grezza: String): String {
    val t = grezza.trim()
    if (t.length < 4) return ""
    val corta = t.substring(0, minOf(5, t.length))
    return if (corta.length == 4 && corta[1] == ':') "0$corta" else corta
}

// ---------- Immagini ----------

// Cache in memoria delle immagini remote: niente riscaricamenti scorrendo l'elenco.
private object CacheImmagini {
    private val cache = object : LruCache<String, Bitmap>(16 * 1024) {
        override fun sizeOf(chiave: String, bitmap: Bitmap): Int = bitmap.byteCount / 1024
    }

    fun get(url: String): Bitmap? = cache.get(url)
    fun put(url: String, bitmap: Bitmap) {
        cache.put(url, bitmap)
    }
}

@Composable
fun PostImg(p: Post, mod: Modifier) {
    when {
        p.imageUrl.startsWith("https://") -> RemoteImg(p.imageUrl, mod)
        p.immagine.isNotBlank() -> AssetImg("immagini/${p.immagine}", mod, intera = true)
    }
}

@Composable
fun RemoteImg(url: String, mod: Modifier) {
    var bmp by remember(url) { mutableStateOf<Bitmap?>(CacheImmagini.get(url)) }
    var fallita by remember(url) { mutableStateOf(false) }
    LaunchedEffect(url) {
        if (bmp == null) {
            esecutoreImmagini.execute {
                val scaricata = scaricaBitmap(url)
                if (scaricata != null) CacheImmagini.put(url, scaricata)
                gestorePrincipale.post {
                    bmp = scaricata
                    fallita = scaricata == null
                }
            }
        }
    }
    val attuale = bmp
    if (attuale != null) {
        Image(
            attuale.asImageBitmap(), null,
            if (attuale.width > 0 && attuale.height > 0) {
                mod.aspectRatio(attuale.width.toFloat() / attuale.height.toFloat())
            } else mod,
            contentScale = ContentScale.FillWidth
        )
    } else {
        Box(mod.aspectRatio(16f / 9f).background(Carta), contentAlignment = Alignment.Center) {
            Text(if (fallita) "Immagine non disponibile" else "Carico immagine…", color = Azzurro)
        }
    }
}

fun scaricaBitmap(url: String): Bitmap? {
    if (!url.startsWith("https://")) return null
    val connessione = try {
        URL(url).openConnection() as HttpURLConnection
    } catch (e: Exception) {
        return null
    }
    return try {
        connessione.connectTimeout = 10_000
        connessione.readTimeout = 15_000
        if (connessione.responseCode != 200) {
            null
        } else {
            // Lettura con tetto di sicurezza, poi decodifica ridimensionata se enorme.
            val massimo = 20 * 1024 * 1024
            val flusso = connessione.inputStream
            val buffer = ByteArray(16 * 1024)
            val uscita = java.io.ByteArrayOutputStream()
            var totale = 0
            while (true) {
                val letti = flusso.read(buffer)
                if (letti < 0) break
                totale += letti
                if (totale > massimo) return null
                uscita.write(buffer, 0, letti)
            }
            val byte = uscita.toByteArray()
            val confini = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(byte, 0, byte.size, confini)
            var campione = 1
            while (confini.outWidth / campione > 1600 || confini.outHeight / campione > 1600) {
                campione *= 2
            }
            BitmapFactory.decodeByteArray(
                byte, 0, byte.size,
                BitmapFactory.Options().apply { inSampleSize = campione }
            )
        }
    } catch (e: Exception) {
        null
    } finally {
        connessione.disconnect()
    }
}

// Simbolo piattaforma grande e riconoscibile a colpo d'occhio:
// cerchio colorato col simbolo del canale + nome scritto accanto.
@Composable
fun PiattaformaBadge(canale: String, grande: Boolean = false) {
    val nome = etichettaPiattaforma(canale)
    val diametro = if (grande) 44.dp else 36.dp
    val sfondo: Brush = when (canale.trim().lowercase()) {
        "facebook" -> Brush.linearGradient(listOf(Color(0xFF1877F2), Color(0xFF1877F2)))
        "instagram" -> Brush.linearGradient(
            listOf(Color(0xFFFEDA75), Color(0xFFFA7E1E), Color(0xFFD62976), Color(0xFF962FBF), Color(0xFF4F5BD5))
        )
        "threads" -> Brush.linearGradient(listOf(Color.Black, Color.Black))
        "telegram" -> Brush.linearGradient(listOf(Color(0xFF229ED9), Color(0xFF229ED9)))
        "whatsapp" -> Brush.linearGradient(listOf(Color(0xFF25D366), Color(0xFF25D366)))
        "x" -> Brush.linearGradient(listOf(Color.Black, Color.Black))
        "youtube" -> Brush.linearGradient(listOf(Color(0xFFFF0000), Color(0xFFFF0000)))
        "tiktok" -> Brush.linearGradient(listOf(Color.Black, Color.Black))
        "blog" -> Brush.linearGradient(listOf(Azzurro, Azzurro))
        else -> Brush.linearGradient(listOf(Color.Gray, Color.Gray))
    }
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier.semantics { contentDescription = "Piattaforma: $nome" }
    ) {
        Box(
            Modifier.size(diametro).clip(CircleShape).background(sfondo)
                .border(1.5.dp, Color.White.copy(alpha = 0.85f), CircleShape),
            contentAlignment = Alignment.Center
        ) {
            Text(
                simboloPiattaforma(canale),
                color = Color.White,
                fontWeight = FontWeight.Bold,
                fontSize = if (grande) 24.sp else 20.sp
            )
        }
        Spacer(Modifier.width(8.dp))
        Text(nome, fontWeight = FontWeight.Bold, fontSize = if (grande) 19.sp else 16.sp)
    }
}

@Composable
fun Badge(t: String, c: Color) {
    Surface(color = c, shape = RoundedCornerShape(50)) {
        Text(
            t, color = Blu, fontWeight = FontWeight.Bold,
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp), fontSize = 12.sp
        )
    }
}

@Composable
fun AssetImg(path: String, mod: Modifier, intera: Boolean = false) {
    val ctx = LocalContext.current
    val bmp = remember(path) {
        runCatching {
            val b = android.util.Base64.decode(
                ctx.assets.open("$path.b64").bufferedReader().readText(),
                android.util.Base64.DEFAULT
            )
            BitmapFactory.decodeByteArray(b, 0, b.size)
        }.getOrNull()
    }
    if (bmp != null) {
        val m = if (intera && bmp.width > 0 && bmp.height > 0) {
            mod.aspectRatio(bmp.width.toFloat() / bmp.height.toFloat())
        } else mod
        Image(bmp.asImageBitmap(), null, m, contentScale = if (intera) ContentScale.FillWidth else ContentScale.Crop)
    } else {
        Box(mod.background(Carta), contentAlignment = Alignment.Center) { Text("👽 CosmoNet", color = Azzurro) }
    }
}

fun giorno(d: String): String = runCatching {
    LocalDate.parse(d)
        .format(DateTimeFormatter.ofPattern("EEEE d MMMM yyyy", Locale.ITALIAN))
        .replaceFirstChar { it.uppercase() }
}.getOrDefault(d)

fun giornoBreve(d: String): String = runCatching {
    LocalDate.parse(d)
        .format(DateTimeFormatter.ofPattern("EEE d MMM", Locale.ITALIAN))
        .replaceFirstChar { it.uppercase() }
}.getOrDefault(d)

@Composable
fun Anteprima(
    p: Post,
    azioneInCorso: Boolean,
    indietro: () -> Unit,
    onCancella: (Post) -> Unit,
    onRipristina: (Post) -> Unit
) {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
        Button(onClick = indietro) { Text("← Agenda") }
        Spacer(Modifier.height(14.dp))
        Card(colors = CardDefaults.cardColors(containerColor = Color.White), shape = RoundedCornerShape(20.dp)) {
            Column(Modifier.padding(16.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    AssetImg("logo.png", Modifier.size(48.dp).clip(CircleShape))
                    Spacer(Modifier.width(10.dp))
                    Column {
                        Text("Cosmonet.Info", color = Color.Black, fontWeight = FontWeight.Bold)
                        Text("${giorno(p.data)} · ${p.ora} · ${p.piattaforma}", color = Color.Gray, fontSize = 13.sp)
                    }
                }
                Spacer(Modifier.height(12.dp))
                Text(p.testo, color = Color.Black)
            }
            PostImg(p, Modifier.fillMaxWidth())
            Row(Modifier.padding(16.dp)) {
                Text("👍 Mi piace", color = Color.Gray)
                Spacer(Modifier.weight(1f))
                Text("💬 Commenta", color = Color.Gray)
                Spacer(Modifier.weight(1f))
                Text("↗ Condividi", color = Color.Gray)
            }
        }
        Spacer(Modifier.height(14.dp))
        PiattaformaBadge(p.canale, grande = true)
        Spacer(Modifier.height(10.dp))
        Text("Rubrica: ${p.rubrica}")
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Stato: ")
            Badge(p.statoEtichetta, p.statoColore)
        }
        if (p.cancellato) {
            Spacer(Modifier.height(8.dp))
            Text(
                if (p.status == "cancellation_requested")
                    "Hai chiesto la cancellazione: Cosmo la vede e lo cancella anche su ${p.piattaforma}."
                else "Cancellato da te: Cosmo lo vede in Agenda e non lo pubblicherà.",
                color = Rosso
            )
            Spacer(Modifier.height(10.dp))
            OutlinedButton(
                onClick = { onRipristina(p) },
                enabled = !azioneInCorso && p.agendaId.isNotBlank(),
                modifier = Modifier.fillMaxWidth()
            ) { Text("↩ Ripristina post") }
        } else if (p.status != "archived") {
            Spacer(Modifier.height(12.dp))
            Button(
                onClick = { onCancella(p) },
                enabled = !azioneInCorso,
                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFB91C1C)),
                modifier = Modifier.fillMaxWidth()
            ) { Text("🗑 Cancella questo post") }
            Spacer(Modifier.height(6.dp))
            Text(
                "Ti chiederò conferma prima di cancellarlo. Cosmo vedrà la cancellazione in Agenda.",
                color = Color.LightGray, fontSize = 13.sp
            )
        }
        if (p.id.isNotBlank()) {
            Spacer(Modifier.height(10.dp))
            Text("ID: ${p.id}", color = Color.LightGray, fontSize = 13.sp)
        }
    }
}

@Composable
fun Statistiche(posts: List<Post>, indietro: () -> Unit) {
    val perRubrica = posts.groupingBy { it.rubrica }.eachCount().entries.sortedByDescending { it.value }
    val max = perRubrica.maxOfOrNull { it.value } ?: 1
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
        Button(onClick = indietro) { Text("← Agenda") }
        Spacer(Modifier.height(14.dp))
        Text("Statistiche agenda", fontSize = 26.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(14.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Stat("Totale", posts.size, Modifier.weight(1f))
            Stat("Programmati", posts.count { it.programmato }, Modifier.weight(1f))
            Stat("Usciti", posts.count { it.uscito }, Modifier.weight(1f))
        }
        if (posts.any { it.cancellato }) {
            Spacer(Modifier.height(10.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Stat("Cancellati da te", posts.count { it.cancellato }, Modifier.weight(1f))
            }
        }
        Spacer(Modifier.height(20.dp))
        Text("Post per piattaforma", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = Azzurro)
        posts.groupingBy { it.piattaforma }.eachCount().entries
            .sortedByDescending { it.value }.forEach { (nome, n) ->
                Spacer(Modifier.height(10.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    val canale = posts.first { it.piattaforma == nome }.canale
                    PiattaformaBadge(canale)
                    Spacer(Modifier.weight(1f))
                    Text("$n", fontWeight = FontWeight.Bold)
                }
            }
        Spacer(Modifier.height(20.dp))
        Text("Post per rubrica", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = Azzurro)
        perRubrica.forEach { (r, n) ->
            Spacer(Modifier.height(10.dp))
            Row {
                Text(r, Modifier.weight(1f))
                Text("$n", fontWeight = FontWeight.Bold)
            }
            LinearProgressIndicator(
                progress = { n.toFloat() / max },
                Modifier.fillMaxWidth().height(10.dp).clip(RoundedCornerShape(50)),
                color = Azzurro, trackColor = Carta
            )
        }
        if (posts.isNotEmpty()) {
            Spacer(Modifier.height(20.dp))
            Text("Periodo: ${posts.minOf { it.data }} → ${posts.maxOf { it.data }}", color = Color.LightGray)
        }
    }
}

@Composable
fun Stat(t: String, n: Int, mod: Modifier) {
    Card(mod, colors = CardDefaults.cardColors(containerColor = Carta), shape = RoundedCornerShape(18.dp)) {
        Column(Modifier.padding(16.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Text("$n", fontSize = 30.sp, fontWeight = FontWeight.Bold, color = Azzurro)
            Text(t)
        }
    }
}
