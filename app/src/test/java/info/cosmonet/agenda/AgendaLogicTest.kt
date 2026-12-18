package info.cosmonet.agenda

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.assertFalse
import org.junit.Test

class AgendaLogicTest {

    // Regressione crash 1.2.0: al primo avvio la selezione è null e la mappa
    // dei giorni è una TreeMap (toSortedMap), dove containsKey(null) lancia
    // NullPointerException e l'app si chiudeva subito all'apertura.
    @Test
    fun selezioneNullaAlPrimoAvvioNonCrash() {
        val giorni = mapOf(
            "2026-12-17" to listOf("a"),
            "2026-12-18" to listOf("b")
        ).toSortedMap()
        assertEquals("2026-12-17", scegliData(giorni, null, "2026-12-17"))
    }

    @Test
    fun selezioneValidaVieneRispettata() {
        val giorni = mapOf(
            "2026-12-17" to listOf("a"),
            "2026-12-18" to listOf("b")
        ).toSortedMap()
        assertEquals("2026-12-18", scegliData(giorni, "2026-12-18", "2026-12-17"))
    }

    @Test
    fun selezioneSparitaRicadeSulProssimoGiorno() {
        val giorni = mapOf(
            "2026-12-20" to listOf("a"),
            "2026-12-21" to listOf("b")
        ).toSortedMap()
        assertEquals("2026-12-20", scegliData(giorni, "2026-12-19", "2026-12-19"))
    }

    @Test
    fun nessunGiornoNessunaScelta() {
        assertNull(scegliData(emptyMap<String, List<String>>().toSortedMap(), null, "2026-12-17"))
    }

    @Test
    fun piattaformeRiconoscibili() {
        assertEquals("Facebook", etichettaPiattaforma("facebook"))
        assertEquals("Instagram", etichettaPiattaforma("instagram"))
        assertEquals("Threads", etichettaPiattaforma("threads"))
        assertEquals("f", simboloPiattaforma("facebook"))
        assertEquals("@", simboloPiattaforma("threads"))
        assertEquals("Altro canale", etichettaPiattaforma("sconosciuto"))
    }

    @Test
    fun statiCancellazione() {
        assertTrue(eCancellato("cancelled"))
        assertTrue(eCancellato("cancellation_requested"))
        assertFalse(eCancellato("scheduled"))
    }

    @Test
    fun urlCancellazioneDallIndirizzoSalvato() {
        assertEquals(
            "https://esempio.it/api/app-posts/fb-1/cancel",
            urlAzionePost("https://esempio.it/api/app-posts", "fb-1", "cancel")
        )
        assertEquals(
            "https://esempio.it/api/app-posts/ig-2/restore",
            urlAzionePost("https://esempio.it/api/posts/", "ig-2", "restore")
        )
    }

    @Test
    fun spiegazioneOnestaSeGiaSullaPiattaforma() {
        assertTrue(spiegazioneCancellazione("Facebook", true).contains("già programmato su Facebook"))
        assertTrue(spiegazioneCancellazione("Instagram", false).contains("non lo pubblica"))
    }
}
