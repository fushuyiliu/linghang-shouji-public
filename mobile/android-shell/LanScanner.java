package navigator.shell;

import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.zxing.integration.android.IntentIntegrator;

@CapacitorPlugin(name = "LanScanner")
public class LanScanner extends Plugin {
    @PluginMethod public void scan(PluginCall call) {
        IntentIntegrator scanner = new IntentIntegrator(getActivity());
        scanner.setDesiredBarcodeFormats(IntentIntegrator.QR_CODE);
        scanner.setPrompt("Scan the Navigator LAN pairing code");
        scanner.setBeepEnabled(false);
        startActivityForResult(call, scanner.createScanIntent(), "onScan");
    }
    @ActivityCallback private void onScan(PluginCall call, ActivityResult result) {
        if (call == null) return;
        var parsed = IntentIntegrator.parseActivityResult(IntentIntegrator.REQUEST_CODE,
                result.getResultCode(), result.getData());
        JSObject response = new JSObject();
        if (parsed != null && parsed.getContents() != null) response.put("code", parsed.getContents());
        call.resolve(response);
    }
}
