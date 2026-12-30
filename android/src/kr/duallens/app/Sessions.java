package kr.duallens.app;

import android.app.KeyguardManager;
import android.app.assist.AssistContent;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.service.voice.VoiceInteractionSession;
import android.service.voice.VoiceInteractionSessionService;

/** 측면 버튼을 길게 누르면 휴대폰이 부른다. 그 순간의 화면을 받아 Lens에 넘기고 바로 물러난다. */
public class Sessions extends VoiceInteractionSessionService {
  @Override public VoiceInteractionSession onNewSession(Bundle args) { return new Session(this); }

  static final class Session extends VoiceInteractionSession {
    private final Handler later = new Handler(Looper.getMainLooper());
    private Shot shot; private String title = "", url = ""; private boolean waiting;
    private final Runnable late = new Runnable() { @Override public void run() { open(null); } };
    private final Runnable leave = new Runnable() { @Override public void run() { finish(); } };

    Session(Context c) { super(c); }

    @Override public void onPrepareShow(Bundle args, int flags) { setUiEnabled(false); } // 창은 Lens가 따로 띄운다

    @Override public void onShow(Bundle args, int flags) {
      super.onShow(args, flags); later.removeCallbacksAndMessages(null);
      if (Lens.shut() || getContext().getSystemService(KeyguardManager.class).isKeyguardLocked()) { later.post(leave); return; } // 이미 떠 있을 때 또 누르면 닫는다. 잠긴 화면에서는 뜨지 않는다
      shot = null; title = url = ""; waiting = true; later.postDelayed(late, (flags & SHOW_WITH_SCREENSHOT) == 0 ? 0 : 5000); // 그림이 끝내 안 와도 글로는 물어볼 수 있게 연다
    }

    /** 보던 앱의 이름과 주소. 그림보다 늦게 올 수도 있다. */
    @Override public void onHandleAssist(AssistState state) {
      if (state == null) return;
      AssistContent page = state.getAssistContent(); Uri at = page == null ? null : page.getWebUri();
      if (at != null && String.valueOf(at.getScheme()).startsWith("http")) url = at.toString();
      ComponentName app = state.getAssistStructure() == null ? null : state.getAssistStructure().getActivityComponent();
      if (app != null) try { PackageManager all = getContext().getPackageManager(); title = String.valueOf(all.getApplicationLabel(all.getApplicationInfo(app.getPackageName(), 0))); } catch (PackageManager.NameNotFoundException e) { /* 이름 없이 묻는다 */ }
      if (shot != null) { shot.title = title; shot.url = url; }
    }

    @Override public void onHandleScreenshot(Bitmap picture) { open(picture == null || dark(picture) ? null : picture); }

    /** 캡처를 막은 앱은 까만 그림으로 온다. 위아래 줄을 뺀 가운데가 모두 까맣면 못 본 것으로 친다. */
    private static boolean dark(Bitmap b) {
      Bitmap s = b.getConfig() == Bitmap.Config.HARDWARE ? b.copy(Bitmap.Config.ARGB_8888, false) : b; if (s == null) return false;
      int w = s.getWidth(), h = s.getHeight(), step = Math.max(1, Math.min(w, h) / 90); for (int y = h / 8; y < h * 7 / 8; y += step) for (int x = 0; x < w; x += step) if ((s.getPixel(x, y) & 0xffffff) != 0) return false;
      return true;
    }

    private void open(Bitmap picture) {
      if (!waiting) return;
      waiting = false; later.removeCallbacks(late);
      shot = new Shot(picture, (getUserDisabledShowContext() & SHOW_WITH_SCREENSHOT) != 0); shot.title = title; shot.url = url;
      Lens.shot = shot; Screen.box(getContext()).edit().putBoolean("used", true).apply();
      startAssistantActivity(new Intent(getContext(), Lens.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK | Intent.FLAG_ACTIVITY_NO_ANIMATION));
      later.postDelayed(leave, 1200); // 앱 이름과 주소가 뒤늦게 오는 것까지 받는다
    }
  }
}
