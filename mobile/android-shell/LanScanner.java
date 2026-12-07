package navigator.shell;

import android.Manifest;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.zxing.BinaryBitmap;
import com.google.zxing.RGBLuminanceSource;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.integration.android.IntentIntegrator;
import com.google.zxing.qrcode.QRCodeReader;

@CapacitorPlugin(name = "LanScanner", permissions = {
    @Permission(alias = "camera", strings = {Manifest.permission.CAMERA})
})
public class LanScanner extends Plugin {
    @PluginMethod public void scan(PluginCall call) {
        PackageManager hardware = getContext().getPackageManager();
        if (!hardware.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)) {
            call.reject("此设备没有可用相机，请从相册识别二维码。");
            return;
        }
        if (getPermissionState("camera") != PermissionState.GRANTED) {
            requestPermissionForAlias("camera", call, "onCameraPermission");
            return;
        }
        openCamera(call);
    }

    @PermissionCallback private void onCameraPermission(PluginCall call) {
        if (getPermissionState("camera") == PermissionState.GRANTED) openCamera(call);
        else call.reject("未开启相机权限。请在系统设置中放行，或改用相册识别。");
    }

    private void openCamera(PluginCall call) {
        IntentIntegrator scanner = new IntentIntegrator(getActivity());
        scanner.setDesiredBarcodeFormats(IntentIntegrator.QR_CODE);
        scanner.setPrompt("请将电脑端二维码对准框内");
        scanner.setBeepEnabled(false);
        scanner.setOrientationLocked(false);
        scanner.setTimeout(90000);
        startActivityForResult(call, scanner.createScanIntent(), "onScan");
    }
    @ActivityCallback private void onScan(PluginCall call, ActivityResult result) {
        if (call == null) return;
        var parsed = IntentIntegrator.parseActivityResult(IntentIntegrator.REQUEST_CODE,
                result.getResultCode(), result.getData());
        if (result.getData() != null && result.getData().getBooleanExtra("TIMEOUT", false)) {
            call.reject("扫码超时，请对准电脑二维码重试，或从相册识别。");
            return;
        }
        JSObject response = new JSObject();
        if (parsed != null && parsed.getContents() != null) response.put("code", parsed.getContents());
        call.resolve(response);
    }

    @PluginMethod public void decodeImage(PluginCall call) {
        String image = call.getString("image", "");
        try {
            if (image.isEmpty() || image.length() > 12000000) throw new IllegalArgumentException();
            byte[] bytes = Base64.decode(image, Base64.DEFAULT);
            Bitmap bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
            if (bitmap == null) throw new IllegalArgumentException();
            int width = bitmap.getWidth(), height = bitmap.getHeight();
            int[] pixels = new int[width * height];
            bitmap.getPixels(pixels, 0, width, 0, 0, width, height);
            bitmap.recycle();
            var source = new RGBLuminanceSource(width, height, pixels);
            var result = new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(source)));
            JSObject response = new JSObject();
            response.put("code", result.getText());
            call.resolve(response);
        } catch (Exception error) {
            call.reject("图片里没有识别到二维码，请选择清晰完整的电脑配对二维码截图。");
        }
    }
}
