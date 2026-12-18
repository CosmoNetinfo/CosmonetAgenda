package info.cosmonet.agenda

/**
 * Sceglie il giorno da mostrare nella vista agenda.
 *
 * [giorni] arriva da `groupBy { it.data }.toSortedMap()`, cioè una TreeMap:
 * `containsKey(null)` su una TreeMap lancia NullPointerException. Per questo
 * la selezione (null al primo avvio) va controllata con `?.takeIf` prima di
 * cercare nella mappa: era il crash all'apertura della versione 1.2.0.
 */
fun <T> scegliData(
    giorni: Map<String, List<T>>,
    selezionata: String?,
    oggi: String
): String? =
    selezionata?.takeIf { it in giorni }
        ?: if (oggi in giorni) oggi
        else giorni.keys.firstOrNull { it >= oggi } ?: giorni.keys.lastOrNull()

/** Nome leggibile della piattaforma, per vederla a colpo d'occhio. */
fun etichettaPiattaforma(canale: String): String = when (canale.trim().lowercase()) {
    "facebook" -> "Facebook"
    "instagram" -> "Instagram"
    "threads" -> "Threads"
    "telegram" -> "Telegram"
    "whatsapp" -> "WhatsApp"
    "x" -> "X"
    "youtube" -> "YouTube"
    "tiktok" -> "TikTok"
    "blog" -> "Blog"
    else -> "Altro canale"
}

/** Simbolo nel cerchio colorato accanto al nome della piattaforma. */
fun simboloPiattaforma(canale: String): String = when (canale.trim().lowercase()) {
    "facebook" -> "f"
    "instagram" -> "◎"
    "threads" -> "@"
    "telegram" -> "✈"
    "whatsapp" -> "✆"
    "x" -> "X"
    "youtube" -> "▶"
    "tiktok" -> "♪"
    "blog" -> "✎"
    else -> "•"
}

/** Stati di cancellazione chiesta da Daniele dall'app. */
fun eCancellato(stato: String): Boolean =
    stato == "cancelled" || stato == "cancellation_requested"

/**
 * URL per cancellare/ripristinare un post dall'app.
 * L'indirizzo salvato punta di solito a .../api/app-posts: l'azione
 * sta sotto, es. .../api/app-posts/<agendaId>/cancel
 */
fun urlAzionePost(urlBackend: String, agendaId: String, azione: String): String {
    val base = urlBackend.trim().trimEnd('/')
    val radice = when {
        base.endsWith("/api/app-posts") -> base
        base.endsWith("/api/posts") -> base.removeSuffix("/api/posts") + "/api/app-posts"
        else -> "$base/api/app-posts"
    }
    return "$radice/$agendaId/$azione"
}

/**
 * Spiegazione onesta nella conferma di cancellazione: se il post è già
 * sulla piattaforma (externalId presente) l'app da sola non lo cancella
 * lì, deve farlo Cosmo; altrimenti basta l'annullamento in Agenda.
 */
fun spiegazioneCancellazione(piattaforma: String, giaSullaPiattaforma: Boolean): String =
    if (giaSullaPiattaforma) {
        "Questo post è già programmato su $piattaforma. " +
            "Confermando, in Agenda risulta «Cancellazione chiesta»: Cosmo lo vede, " +
            "lo cancella anche su $piattaforma e non lo fa uscire. " +
            "Finché Cosmo non conferma, su $piattaforma potrebbe ancora risultare programmato."
    } else {
        "Confermando, il post risulta «Cancellato da te» in Agenda. " +
            "Cosmo lo vede e non lo pubblica né lo programma su $piattaforma."
    }
