package com.kofeinik.club;

import android.content.ComponentName;
import android.content.SharedPreferences;
import android.nfc.cardemulation.HostApduService;
import android.os.Bundle;
import java.nio.charset.StandardCharsets;

public class NfcTransferService extends HostApduService {
    private static final byte[] SELECT_AID = new byte[] {
        (byte)0x00, (byte)0xA4, (byte)0x04, (byte)0x00, (byte)0x07,
        (byte)0xF0, (byte)0x39, (byte)0x43, (byte)0x4F, (byte)0x46, (byte)0x45, (byte)0x45
    };
    private static final byte[] OK = new byte[] {(byte)0x90, (byte)0x00};
    private static final byte[] UNKNOWN = new byte[] {(byte)0x6D, (byte)0x00};

    @Override public byte[] processCommandApdu(byte[] command, Bundle extras) {
        if (startsWith(command, SELECT_AID)) return OK;
        if (command != null && command.length >= 4 &&
            command[0] == (byte)0x80 && command[1] == (byte)0xCA) {
            SharedPreferences prefs = getSharedPreferences("kofeinik_nfc", MODE_PRIVATE);
            String code = prefs.getString("transfer_code", "");
            long expires = prefs.getLong("transfer_expires", 0L);
            if (code.isEmpty() || expires < System.currentTimeMillis()) return UNKNOWN;
            byte[] data = code.getBytes(StandardCharsets.UTF_8);
            byte[] response = new byte[data.length + 2];
            System.arraycopy(data, 0, response, 0, data.length);
            response[data.length] = (byte)0x90;
            response[data.length + 1] = (byte)0x00;
            return response;
        }
        return UNKNOWN;
    }

    private boolean startsWith(byte[] value, byte[] prefix) {
        if (value == null || value.length < prefix.length) return false;
        for (int i = 0; i < prefix.length; i++) if (value[i] != prefix[i]) return false;
        return true;
    }

    @Override public void onDeactivated(int reason) { }
}
