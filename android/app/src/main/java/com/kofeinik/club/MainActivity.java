package com.kofeinik.club;

import android.app.Activity;
import android.nfc.NfcAdapter;
import android.nfc.Tag;
import android.nfc.tech.IsoDep;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.nio.charset.StandardCharsets;

public class MainActivity extends Activity implements NfcAdapter.ReaderCallback {
    private static final String APP_URL = "https://kofeinik-club-pavelderevianko2013-1974.vercel.app/";
    private static final byte[] SELECT = new byte[] {
        (byte)0x00,(byte)0xA4,(byte)0x04,(byte)0x00,(byte)0x07,
        (byte)0xF0,(byte)0x39,(byte)0x43,(byte)0x4F,(byte)0x46,(byte)0x45,(byte)0x45
    };
    private static final byte[] READ = new byte[] {(byte)0x80,(byte)0xCA,(byte)0x00,(byte)0x00,(byte)0x00};
    private NfcAdapter nfc;
    private WebView web;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        nfc = NfcAdapter.getDefaultAdapter(this);
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.setWebViewClient(new WebViewClient());
        web.setWebChromeClient(new WebChromeClient());
        web.addJavascriptInterface(new NfcBridge(), "KofeinikNfc");
        setContentView(web);
        web.loadUrl(APP_URL);
    }

    private class NfcBridge {
        @JavascriptInterface public void publishTransferCode(String code, long expiresAt) {
            if (code == null || code.length() < 20 || code.length() > 100) return;
            getSharedPreferences("kofeinik_nfc", MODE_PRIVATE).edit().putString("transfer_code", code).putLong("transfer_expires", expiresAt).apply();
        }
        @JavascriptInterface public void clearTransferCode() {
            getSharedPreferences("kofeinik_nfc", MODE_PRIVATE).edit().remove("transfer_code").apply();
        }
        @JavascriptInterface public void startReader() {
            runOnUiThread(() -> {
                if (nfc == null || !nfc.isEnabled()) {
                    callJs("window.onKofeinikNfcError && window.onKofeinikNfcError('На телефоне нет активного NFC')");
                    return;
                }
                nfc.enableReaderMode(MainActivity.this, MainActivity.this,
                    NfcAdapter.FLAG_READER_NFC_A | NfcAdapter.FLAG_READER_SKIP_NDEF_CHECK |
                    NfcAdapter.FLAG_READER_NO_PLATFORM_SOUNDS, null);
                callJs("window.onKofeinikNfcReady && window.onKofeinikNfcReady()");
            });
        }
        @JavascriptInterface public void stopReader() {
            runOnUiThread(() -> { if (nfc != null) nfc.disableReaderMode(MainActivity.this); });
        }
    }

    @Override public void onTagDiscovered(Tag tag) {
        IsoDep iso = IsoDep.get(tag);
        if (iso == null) return;
        try {
            iso.connect();
            iso.setTimeout(3000);
            byte[] selected = iso.transceive(SELECT);
            if (!statusOk(selected)) throw new Exception("Телефон не поддерживает передачу Кофейника");
            byte[] response = iso.transceive(READ);
            if (!statusOk(response) || response.length <= 2) throw new Exception("На втором телефоне не подготовлен перевод");
            String code = new String(response, 0, response.length - 2, StandardCharsets.UTF_8);
            callJs("window.onKofeinikNfcCode && window.onKofeinikNfcCode('" + code + "')");
        } catch (Exception e) {
            String safe = e.getMessage() == null ? "Не удалось прочитать NFC" : e.getMessage().replace("'", "");
            callJs("window.onKofeinikNfcError && window.onKofeinikNfcError('" + safe + "')");
        } finally {
            try { iso.close(); } catch (Exception ignored) { }
        }
    }

    private boolean statusOk(byte[] response) {
        return response != null && response.length >= 2 &&
            response[response.length - 2] == (byte)0x90 && response[response.length - 1] == (byte)0x00;
    }
    private void callJs(String script) { runOnUiThread(() -> web.evaluateJavascript(script, null)); }
    @Override protected void onPause() {
        super.onPause();
        if (nfc != null) nfc.disableReaderMode(this);
    }
    @Override protected void onResume() {
        super.onResume();
    }
    @Override public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack(); else super.onBackPressed();
    }
}
