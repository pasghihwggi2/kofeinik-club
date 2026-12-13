package by.kofeinik.club

import android.graphics.Bitmap
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

private const val API_BASE = "https://kofeinik-club-pavelderevianko2013-1974.vercel.app/api/"
private val Coffee = Color(0xFF2B211B)
private val Cream = Color(0xFFF6F1E9)
private val Paper = Color(0xFFFFFDFA)
private val Muted = Color(0xFF82766C)
private val http = OkHttpClient.Builder().connectTimeout(20, TimeUnit.SECONDS).readTimeout(30, TimeUnit.SECONDS).build()

private data class Session(val token: String, val role: String, val nickname: String)
private data class HistoryItem(val reason: String, val delta: Int)
private data class Promo(val title: String, val discount: String, val description: String)
private data class Customer(val id: String, val nickname: String, val points: Int, val qr: String)
private data class Stats(val active: Int, val creditedToday: Int, val debitedToday: Int, val creditedAll: Int, val debitedAll: Int)

private object Api {
    suspend fun call(path: String, method: String = "GET", token: String? = null, body: JSONObject? = null): JSONObject =
        withContext(Dispatchers.IO) {
            val b = Request.Builder().url(API_BASE + path)
            if (token != null) b.header("Authorization", "Bearer $token")
            if (body != null) b.method(method, body.toString().toRequestBody("application/json; charset=utf-8".toMediaType()))
            else if (method != "GET") b.method(method, ByteArray(0).toRequestBody(null))
            val response = http.newCall(b.build()).execute()
            val raw = response.body?.string().orEmpty()
            val json = try { JSONObject(raw) } catch (_: Exception) { JSONObject() }
            if (!response.isSuccessful) error(json.optString("error", "Ошибка сервера (${response.code})"))
            json
        }
}

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = android.graphics.Color.rgb(246, 241, 233)
        window.navigationBarColor = android.graphics.Color.rgb(246, 241, 233)
        window.decorView.systemUiVisibility = android.view.View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or android.view.View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
        setContent { MaterialTheme(colorScheme = lightColorScheme(primary = Coffee, background = Cream, surface = Paper)) { KofeinikApp(this) } }
    }
}

@Composable
private fun KofeinikApp(activity: MainActivity) {
    val prefs = remember { activity.getSharedPreferences("kofeinik_native", 0) }
    var session by remember { mutableStateOf<Session?>(null) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    val scope = rememberCoroutineScope()
    LaunchedEffect(Unit) {
        val token = prefs.getString("token", null)
        val role = prefs.getString("role", null)
        val nick = prefs.getString("nickname", null)
        if (token != null && role != null && nick != null) {
            try { Api.call(if (role == "owner") "owner" else "me", token = token); session = Session(token, role, nick) }
            catch (_: Exception) { prefs.edit().clear().apply() }
        }
    }
    val logout = { prefs.edit().clear().apply(); session = null; error = "" }
    Surface(Modifier.fillMaxSize(), color = Cream) {
        val current = session
        if (current == null) {
            AuthScreen(busy, error) { nick, password, register ->
                scope.launch {
                    busy = true; error = ""
                    try {
                        val result = Api.call("auth", "POST", body = JSONObject().put("action", if (register) "register" else "login").put("nickname", nick).put("password", password))
                        val user = result.getJSONObject("user")
                        val next = Session(result.getString("token"), user.getString("role"), user.getString("nickname"))
                        prefs.edit().putString("token", next.token).putString("role", next.role).putString("nickname", next.nickname).apply()
                        session = next
                    } catch (e: Exception) { error = e.message ?: "Не удалось войти" }
                    finally { busy = false }
                }
            }
        } else if (current.role == "owner") OwnerScreen(current, logout)
        else CustomerScreen(current, logout)
    }
}

@Composable
private fun AuthScreen(busy: Boolean, error: String, onAuth: (String, String, Boolean) -> Unit) {
    var register by remember { mutableStateOf(false) }
    var nick by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    Column(Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.Center) {
        Text("КОФЕЙНИК", color = Muted, fontSize = 13.sp, fontWeight = FontWeight.Bold, letterSpacing = 3.sp)
        Spacer(Modifier.height(12.dp))
        Text("Твой кофе.\nТвои бонусы.", fontSize = 38.sp, lineHeight = 42.sp, fontWeight = FontWeight.ExtraBold, color = Coffee)
        Spacer(Modifier.height(26.dp))
        Card(colors = CardDefaults.cardColors(containerColor = Paper), shape = RoundedCornerShape(24.dp)) {
            Column(Modifier.padding(20.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(selected = !register, onClick = { register = false }, label = { Text("Войти") })
                    FilterChip(selected = register, onClick = { register = true }, label = { Text("Регистрация") })
                }
                OutlinedTextField(nick, { nick = it }, label = { Text("Ник") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(password, { password = it }, label = { Text("Пароль") }, singleLine = true, visualTransformation = PasswordVisualTransformation(), modifier = Modifier.fillMaxWidth())
                if (error.isNotBlank()) Text(error, color = Color(0xFFAA3328), modifier = Modifier.padding(vertical = 8.dp))
                Button(onClick = { onAuth(nick.trim(), password, register) }, enabled = !busy && nick.length >= 3 && password.length >= 8, modifier = Modifier.fillMaxWidth()) {
                    Text(if (busy) "Подождите…" else if (register) "Создать карту" else "Войти")
                }
                Text("Только ник и пароль. Email не нужен.", color = Muted, fontSize = 12.sp, modifier = Modifier.padding(top = 12.dp))
            }
        }
    }
}

@Composable
private fun CustomerScreen(session: Session, onLogout: () -> Unit) {
    var points by remember { mutableIntStateOf(0) }
    var qr by remember { mutableStateOf("") }
    var history by remember { mutableStateOf(listOf<HistoryItem>()) }
    var promos by remember { mutableStateOf(listOf<Promo>()) }
    var message by remember { mutableStateOf("Загружаем карту…") }
    val scope = rememberCoroutineScope()
    suspend fun refresh() {
        val me = Api.call("me", token = session.token)
        points = me.optInt("points")
        qr = me.getJSONObject("user").optString("qr_token")
        val h = me.optJSONArray("history") ?: JSONArray()
        history = (0 until h.length()).map { h.getJSONObject(it).let { x -> HistoryItem(x.optString("reason"), x.optInt("delta")) } }
        val p = Api.call("promos").optJSONArray("promotions") ?: JSONArray()
        promos = (0 until p.length()).map { p.getJSONObject(it).let { x -> Promo(x.optString("title"), x.optString("discount"), x.optString("description")) } }
        message = ""
    }
    LaunchedEffect(session.token) { try { refresh() } catch (e: Exception) { message = e.message ?: "Ошибка загрузки" } }
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 14.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Column { Text("КОФЕЙНИК", color = Muted, fontSize = 12.sp, fontWeight = FontWeight.Bold, letterSpacing = 2.sp); Text(session.nickname, color = Coffee, fontWeight = FontWeight.Bold, fontSize = 20.sp) }
            TextButton(onClick = onLogout) { Text("Выйти") }
        }
        LazyColumn(contentPadding = PaddingValues(horizontal = 16.dp, vertical = 4.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item {
                Card(colors = CardDefaults.cardColors(containerColor = Paper), shape = RoundedCornerShape(24.dp), modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.fillMaxWidth().padding(22.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        Text("МОЯ БОНУСНАЯ КАРТА", color = Muted, fontSize = 12.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.5.sp)
                        Text(points.toString(), color = Coffee, fontSize = 48.sp, fontWeight = FontWeight.ExtraBold)
                        Text("бонусов на счету", color = Muted)
                        Spacer(Modifier.height(12.dp))
                        val bitmap = remember(qr) { makeQr(qr) }
                        if (bitmap != null) Image(bitmap.asImageBitmap(), contentDescription = "QR-код карты", modifier = Modifier.size(210.dp))
                        Text("Покажи QR-код кассиру", color = Muted, fontSize = 13.sp)
                        if (message.isNotBlank()) Text(message, color = Color(0xFFAA3328), fontSize = 13.sp)
                        TextButton(onClick = { scope.launch { try { message = "Обновляем…"; refresh() } catch (e: Exception) { message = e.message ?: "Ошибка" } } }) { Text("Обновить") }
                    }
                }
            }
            item { Text("Акции и скидки", color = Coffee, fontSize = 21.sp, fontWeight = FontWeight.Bold) }
            if (promos.isEmpty()) item { Text("Скоро здесь появятся акции.", color = Muted) }
            items(promos) { p ->
                Card(colors = CardDefaults.cardColors(containerColor = Paper), shape = RoundedCornerShape(18.dp), modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(18.dp)) { Text(p.title, fontWeight = FontWeight.Bold, fontSize = 18.sp); if (p.discount.isNotBlank()) Text(p.discount, color = Coffee, fontWeight = FontWeight.Bold); Text(p.description, color = Muted) }
                }
            }
            item { Text("История бонусов", color = Coffee, fontSize = 21.sp, fontWeight = FontWeight.Bold) }
            items(history) { h ->
                Row(Modifier.fillMaxWidth().background(Paper, RoundedCornerShape(12.dp)).padding(14.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(h.reason, modifier = Modifier.weight(1f), color = Coffee)
                    Text((if (h.delta > 0) "+" else "") + h.delta, color = if (h.delta > 0) Color(0xFF28744A) else Color(0xFFAA3328), fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}

@Composable
private fun OwnerScreen(session: Session, onLogout: () -> Unit) {
    val context = LocalContext.current
    val scanner = remember { GmsBarcodeScanning.getClient(context) }
    var stats by remember { mutableStateOf<Stats?>(null) }
    var customers by remember { mutableStateOf(listOf<Customer>()) }
    var qrToken by remember { mutableStateOf("") }
    var delta by remember { mutableStateOf("10") }
    var reason by remember { mutableStateOf("Покупка в Кофейнике") }
    var message by remember { mutableStateOf("Загружаем панель…") }
    val scope = rememberCoroutineScope()
    suspend fun refresh() {
        val d = Api.call("owner", token = session.token)
        val s = d.getJSONObject("stats").getJSONObject("today")
        stats = Stats(s.optInt("active_today"), s.optInt("credited_today"), s.optInt("debited_today"), s.optInt("credited_all"), s.optInt("debited_all"))
        val arr = d.optJSONArray("customers") ?: JSONArray()
        customers = (0 until arr.length()).map { arr.getJSONObject(it).let { c -> Customer(c.optString("id"), c.optString("nickname"), c.optInt("points"), c.optString("qr_token")) } }
        message = ""
    }
    LaunchedEffect(session.token) { try { refresh() } catch (e: Exception) { message = e.message ?: "Ошибка" } }
    Column(Modifier.fillMaxSize().padding(18.dp)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Column { Text("КОФЕЙНИК · ВЛАДЕЛЕЦ", color = Muted, fontSize = 12.sp, fontWeight = FontWeight.Bold); Text("Управление", fontSize = 26.sp, color = Coffee, fontWeight = FontWeight.ExtraBold) }
            TextButton(onClick = onLogout) { Text("Выйти") }
        }
        if (message.isNotBlank()) Text(message, color = Muted, modifier = Modifier.padding(vertical = 8.dp))
        LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            item { Text("Статистика", color = Coffee, fontSize = 20.sp, fontWeight = FontWeight.Bold) }
            item {
                stats?.let { s ->
                    Card(colors = CardDefaults.cardColors(containerColor = Paper)) {
                        Column(Modifier.padding(16.dp)) {
                            Text("Активных сегодня: ${s.active}")
                            Text("Начислено сегодня: +${s.creditedToday}")
                            Text("Списано сегодня: −${s.debitedToday}")
                            Text("Всего начислено: +${s.creditedAll}")
                            Text("Всего списано: −${s.debitedAll}")
                        }
                    }
                }
            }
            item { Button(onClick = { scope.launch { try { message = "Обновляем…"; refresh() } catch (e: Exception) { message = e.message ?: "Ошибка" } } }, modifier = Modifier.fillMaxWidth()) { Text("Обновить статистику и клиентов") } }
            item { Text("Сканирование и бонусы", color = Coffee, fontSize = 20.sp, fontWeight = FontWeight.Bold) }
            item {
                OutlinedButton(onClick = {
                    scanner.startScan().addOnSuccessListener { barcode -> qrToken = barcode.rawValue.orEmpty() }
                        .addOnFailureListener { message = it.message ?: "Не удалось открыть сканер" }
                }, modifier = Modifier.fillMaxWidth()) { Text("Сканировать QR клиента") }
                OutlinedTextField(qrToken, { qrToken = it }, label = { Text("QR-токен клиента") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(delta, { delta = it }, label = { Text("Бонусы: + начислить, − списать") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.fillMaxWidth())
                OutlinedTextField(reason, { reason = it }, label = { Text("Комментарий") }, modifier = Modifier.fillMaxWidth())
                Button(onClick = {
                    scope.launch {
                        try {
                            val result = Api.call("owner", "POST", session.token, JSONObject().put("qrToken", qrToken.trim()).put("delta", delta.toInt()).put("reason", reason))
                            message = "Готово! Баланс клиента: ${result.optInt("points")} бонусов"
                            qrToken = ""; refresh()
                        } catch (e: Exception) { message = e.message ?: "Операция не выполнена" }
                    }
                }, enabled = qrToken.isNotBlank() && delta.toIntOrNull()?.let { it != 0 && kotlin.math.abs(it) <= 10000 } == true, modifier = Modifier.fillMaxWidth()) { Text("Применить операцию") }
            }
            item { Text("Клиенты", color = Coffee, fontSize = 20.sp, fontWeight = FontWeight.Bold) }
            items(customers) { c ->
                Card(colors = CardDefaults.cardColors(containerColor = Paper), modifier = Modifier.fillMaxWidth()) {
                    Row(Modifier.padding(14.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                        Column(Modifier.weight(1f)) { Text(c.nickname, color = Coffee, fontWeight = FontWeight.Bold); Text("${c.points} бонусов", color = Muted) }
                        TextButton(onClick = { qrToken = c.qr; delta = "10" }) { Text("Выбрать") }
                    }
                }
            }
        }
    }
}

private fun makeQr(value: String): Bitmap? {
    if (value.isBlank()) return null
    return try {
        val matrix = QRCodeWriter().encode(value, BarcodeFormat.QR_CODE, 640, 640)
        Bitmap.createBitmap(640, 640, Bitmap.Config.ARGB_8888).also { bitmap ->
            for (x in 0 until 640) for (y in 0 until 640) bitmap.setPixel(x, y, if (matrix[x, y]) android.graphics.Color.BLACK else android.graphics.Color.WHITE)
        }
    } catch (_: Exception) { null }
}
