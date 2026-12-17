package info.cosmonet.agenda

import android.graphics.BitmapFactory
import android.os.Bundle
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.*
import org.json.JSONArray
import java.time.*
import java.time.format.DateTimeFormatter
import java.util.Locale

data class Post(val data:String,val ora:String,val rubrica:String,val id:String,val immagine:String,val testo:String){
 val quando:LocalDateTime get()=LocalDateTime.parse("${data}T$ora")
 val uscito:Boolean get()=quando.isBefore(LocalDateTime.now(ZoneId.of("Europe/Rome")))
}
val Blu=Color(0xFF07142E); val Carta=Color(0xFF10244D); val Azzurro=Color(0xFF38BDF8); val Verde=Color(0xFF34D399); val Giallo=Color(0xFFFBBF24)

class MainActivity:ComponentActivity(){override fun onCreate(b:Bundle?){super.onCreate(b);setContent{Agenda()}}}

@Composable fun Agenda(){
 val ctx=LocalContext.current
 val posts=remember{val s=ctx.assets.open("dati.json").bufferedReader().readText();val a=JSONArray(s);List(a.length()){val o=a.getJSONObject(it);Post(o.optString("data"),o.optString("ora"),o.optString("rubrica"),o.optString("id"),o.optString("immagine"),o.optString("testo"))}.sortedBy{it.quando}}
 var filtro by remember{mutableStateOf("Tutti")}; var sel by remember{mutableStateOf<Post?>(null)}; var stats by remember{mutableStateOf(false)}
 val rubriche=listOf("Tutti")+posts.map{it.rubrica}.distinct()
 val visibili=if(filtro=="Tutti")posts else posts.filter{it.rubrica==filtro}
 MaterialTheme(colorScheme=darkColorScheme(primary=Azzurro,background=Blu,surface=Carta,onBackground=Color.White,onSurface=Color.White)){
 Surface(Modifier.fillMaxSize(),color=Blu){
  if(sel!=null) Anteprima(sel!!){sel=null}
  else if(stats) Statistiche(posts){stats=false}
  else Column(Modifier.fillMaxSize().padding(16.dp)){
   Row(verticalAlignment=Alignment.CenterVertically){AssetImg("logo.png",Modifier.size(52.dp).clip(CircleShape));Spacer(Modifier.width(12.dp));Column{Text("Cosmonet Agenda",fontSize=26.sp,fontWeight=FontWeight.Bold);Text("Post programmati e usciti 👽",color=Azzurro)};Spacer(Modifier.weight(1f));Button(onClick={stats=true}){Text("Statistiche")}}
   Spacer(Modifier.height(12.dp))
   Row(Modifier.horizontalScroll(rememberScrollState())){rubriche.forEach{r->FilterChip(selected=filtro==r,onClick={filtro=r},label={Text(r)});Spacer(Modifier.width(8.dp))}}
   Text("${visibili.count{!it.uscito}} programmati · ${visibili.count{it.uscito}} usciti",color=Color.LightGray,modifier=Modifier.padding(vertical=8.dp))
   LazyColumn(verticalArrangement=Arrangement.spacedBy(14.dp)){
    visibili.groupBy{it.data}.forEach{(data,lista)->
     item{Text(giorno(data),fontSize=20.sp,fontWeight=FontWeight.Bold,color=Azzurro,modifier=Modifier.padding(top=8.dp))}
     items(lista){p->Card(Modifier.fillMaxWidth().clickable{sel=p},colors=CardDefaults.cardColors(containerColor=Carta),shape=RoundedCornerShape(20.dp)){
      if(p.immagine.isNotBlank())AssetImg("immagini/${p.immagine}",Modifier.fillMaxWidth(),intera=true)
      Column(Modifier.padding(16.dp)){
       Row{Text("${p.ora} · ${p.rubrica}",fontWeight=FontWeight.Bold);Spacer(Modifier.weight(1f));Badge(if(p.uscito)"Uscito" else "Programmato",if(p.uscito)Verde else Giallo)}
       Spacer(Modifier.height(8.dp));Text(p.testo,maxLines=5)
      }}}}
   }
  }
 }}}

@Composable fun Badge(t:String,c:Color){Surface(color=c,shape=RoundedCornerShape(50)){Text(t,color=Blu,fontWeight=FontWeight.Bold,modifier=Modifier.padding(horizontal=10.dp,vertical=4.dp),fontSize=12.sp)}}
@Composable fun AssetImg(path:String,mod:Modifier,intera:Boolean=false){val ctx=LocalContext.current;val bmp=remember(path){runCatching{val b=android.util.Base64.decode(ctx.assets.open("$path.b64").bufferedReader().readText(),android.util.Base64.DEFAULT);BitmapFactory.decodeByteArray(b,0,b.size)}.getOrNull()};if(bmp!=null){val m=if(intera)mod.aspectRatio(bmp.width.toFloat()/bmp.height.toFloat()) else mod;Image(bmp.asImageBitmap(),null,m,contentScale=if(intera)ContentScale.FillWidth else ContentScale.Crop)}else Box(mod.background(Carta),contentAlignment=Alignment.Center){Text("👽 CosmoNet",color=Azzurro)}}
fun giorno(d:String):String=LocalDate.parse(d).format(DateTimeFormatter.ofPattern("EEEE d MMMM yyyy",Locale.ITALIAN)).replaceFirstChar{it.uppercase()}

@Composable fun Anteprima(p:Post,indietro:()->Unit){
 Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)){
  Button(onClick=indietro){Text("← Agenda")};Spacer(Modifier.height(14.dp))
  Card(colors=CardDefaults.cardColors(containerColor=Color.White),shape=RoundedCornerShape(20.dp)){
   Column(Modifier.padding(16.dp)){
    Row(verticalAlignment=Alignment.CenterVertically){AssetImg("logo.png",Modifier.size(48.dp).clip(CircleShape));Spacer(Modifier.width(10.dp));Column{Text("Cosmonet.Info",color=Color.Black,fontWeight=FontWeight.Bold);Text("${giorno(p.data)} · ${p.ora} · 🌍",color=Color.Gray,fontSize=13.sp)}}
    Spacer(Modifier.height(12.dp));Text(p.testo,color=Color.Black)
   }
   if(p.immagine.isNotBlank())AssetImg("immagini/${p.immagine}",Modifier.fillMaxWidth(),intera=true)
   Row(Modifier.padding(16.dp)){Text("👍 Mi piace",color=Color.Gray);Spacer(Modifier.weight(1f));Text("💬 Commenta",color=Color.Gray);Spacer(Modifier.weight(1f));Text("↗ Condividi",color=Color.Gray)}
  }
  Spacer(Modifier.height(14.dp));Text("Rubrica: ${p.rubrica}");Text("Stato: ${if(p.uscito)"Uscito" else "Programmato"}");if(p.id.isNotBlank())Text("ID Facebook: ${p.id}",color=Color.LightGray,fontSize=13.sp)
 }
}

@Composable fun Statistiche(posts:List<Post>,indietro:()->Unit){
 val perRubrica=posts.groupingBy{it.rubrica}.eachCount().entries.sortedByDescending{it.value};val max=perRubrica.maxOfOrNull{it.value}?:1
 Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)){
  Button(onClick=indietro){Text("← Agenda")};Spacer(Modifier.height(14.dp));Text("Statistiche agenda",fontSize=26.sp,fontWeight=FontWeight.Bold)
  Spacer(Modifier.height(14.dp))
  Row(horizontalArrangement=Arrangement.spacedBy(10.dp)){Stat("Totale",posts.size,Modifier.weight(1f));Stat("Programmati",posts.count{!it.uscito},Modifier.weight(1f));Stat("Usciti",posts.count{it.uscito},Modifier.weight(1f))}
  Spacer(Modifier.height(20.dp));Text("Post per rubrica",fontSize=20.sp,fontWeight=FontWeight.Bold,color=Azzurro)
  perRubrica.forEach{(r,n)->Spacer(Modifier.height(10.dp));Row{Text(r,Modifier.weight(1f));Text("$n",fontWeight=FontWeight.Bold)};LinearProgressIndicator(progress={n.toFloat()/max},Modifier.fillMaxWidth().height(10.dp).clip(RoundedCornerShape(50)),color=Azzurro,trackColor=Carta)}
  Spacer(Modifier.height(20.dp));Text("Periodo: ${posts.minOf{it.data}} → ${posts.maxOf{it.data}}",color=Color.LightGray)
  Text("Le statistiche Facebook reali arrivano dal backend MCP quando collegato.",color=Color.LightGray)
 }
}
@Composable fun Stat(t:String,n:Int,mod:Modifier){Card(mod,colors=CardDefaults.cardColors(containerColor=Carta),shape=RoundedCornerShape(18.dp)){Column(Modifier.padding(16.dp),horizontalAlignment=Alignment.CenterHorizontally){Text("$n",fontSize=30.sp,fontWeight=FontWeight.Bold,color=Azzurro);Text(t)}}}
