package in.printhub.offline.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(PrintHubPrintPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
