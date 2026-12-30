package kr.duallens.app;

import android.app.Activity;
import android.app.role.RoleManager;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Bundle;
import android.os.SystemClock;
import android.provider.MediaStore;
import android.provider.Settings;
import android.service.voice.VoiceInteractionService;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import java.io.ByteArrayInputStream;
import org.json.JSONException;
import org.json.JSONObject;

/** PC가 내보내는 화면을 담는 창. 앱에는 PC를 찾는 일, 그림을 건네는 일, 휴대폰 설정을 여는 일만 두어서, PC만 새 버전으로 바꿔도 화면이 함께 새로워진다. */
abstract class Screen extends Activity {
  private static final String HERE = "file:///android_asset/start.html"; // PC에 닿기 전에 보일 화면
  static SharedPreferences box(Context c) { return c.getSharedPreferences("pc", Context.MODE_PRIVATE); }

  Pc pc; WebView web; FrameLayout root;
  volatile String base; // 지금 이야기하는 PC의 주소. 이 밖으로는 나가지 않는다
  volatile String detail = ""; // start.html에 보일 까닭이나 주소
  volatile String place = ""; // 보던 곳. 다시 연결하거나 창을 새로 만들어도 여기로 돌아온다
  private volatile boolean dressed; private boolean wide; private int top, bottom, typed; // dressed는 지금 화면이 테마를 알려 왔는지, wide는 화면이 휴대폰의 위아래 줄 밑까지 다 쓰는지
  boolean up; private boolean idle; private long fell;
  View below; private LinearLayout column; private View above; private int turn; private volatile boolean seeking; private ValueCallback<Uri[]> picking;

  /** 열 화면. PC 주소의 빗금 뒤에 붙는다. */
  String page() { return place; }
  abstract Shot shot();
  abstract boolean lens();
  /** 아직 연결한 PC가 없을 때 할 일. */
  abstract void unpaired();
  void agree() { }
  boolean given() { return false; }

  @Override protected void onCreate(Bundle saved) {
    super.onCreate(saved); pc = new Pc(this); if (saved != null) place = saved.getString("place", "");
    root = new FrameLayout(this); column = new LinearLayout(this); column.setOrientation(LinearLayout.VERTICAL); above = new View(this); below = new View(this);
    column.addView(above, new LinearLayout.LayoutParams(-1, 0)); column.addView(below, new LinearLayout.LayoutParams(-1, 0)); root.addView(column); setContentView(root); make();
    getWindow().setDecorFitsSystemWindows(false); if (!lens()) { getWindow().setNavigationBarContrastEnforced(false); getWindow().setNavigationBarColor(Color.TRANSPARENT); ground(dark(), paper()); } // 색을 정해 두지 않으면 안드로이드가 창 배경만 보고 아래 버튼을 어둡게 칠한다
    root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() { @Override public WindowInsets onApplyWindowInsets(View v, WindowInsets all) {
      Insets bars = all.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout()), keys = all.getInsets(WindowInsets.Type.ime());
      top = bars.top; bottom = bars.bottom; typed = keys.bottom; fit(); if (!lens()) column.setPadding(bars.left, 0, bars.right, 0);
      return WindowInsets.CONSUMED;
    } });
  }
  private void make() {
    web = new WebView(this); web.setBackgroundColor(lens() ? Color.TRANSPARENT : paper()); column.addView(web, 1, new LinearLayout.LayoutParams(-1, 0, 1));
    WebSettings s = web.getSettings(); s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setAllowFileAccess(false); web.setOverScrollMode(View.OVER_SCROLL_NEVER);
    web.addJavascriptInterface(new Door(), "phoneApp"); web.setWebViewClient(new Guard()); web.setWebChromeClient(new WebChromeClient() {
      @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> back, FileChooserParams ask) { if (picking != null) picking.onReceiveValue(null); picking = back; try { startActivityForResult(ask.createIntent(), 1); return true; } catch (ActivityNotFoundException e) { picking = null; return false; } }
    });
  }
  private static void tall(View v, int height) { if (v.getLayoutParams().height != height) { v.getLayoutParams().height = height; v.requestLayout(); } }
  @Override protected void onActivityResult(int ask, int result, Intent data) { if (picking != null) { picking.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data)); picking = null; } }
  @Override protected void onStart() { super.onStart(); up = true; if (idle) { idle = false; connect(); } }
  @Override protected void onStop() { up = false; super.onStop(); }
  @Override protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); b.putString("place", place); }
  @Override protected void onDestroy() { turn++; root.removeAllViews(); web.destroy(); super.onDestroy(); }
  private boolean dark() { return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES; }

  /** 진짜 내 PC인지 확인한 뒤에만 화면을 연다. 금방 찾으면 기다리라는 말은 보이지 않는다. */
  void connect() {
    final int mine = ++turn; base = null; if (!pc.paired()) { unpaired(); return; }
    web.postDelayed(new Runnable() { @Override public void run() { if (mine == turn && base == null) tell("wait"); } }, 700);
    new Thread(new Runnable() { @Override public void run() { final String at = pc.find(); runOnUiThread(new Runnable() { @Override public void run() {
      if (mine != turn || isDestroyed()) return;
      turn++; if (at == null) tell(pc.cut ? "cut" : "off"); else { base = "http://" + at; web.loadUrl(base + "/" + page()); }
    } }); } }).start();
  }
  void tell(String what) { base = null; web.loadUrl(HERE + (lens() ? "?lens" : "") + "#" + what); }
  /** 지난번 테마의 바탕색. 자동인데 그사이 휴대폰의 밝기가 바뀌었으면 처음 색을 쓴다. */
  private int paper() { SharedPreferences b = box(this); return b.contains("paper") && (!b.getBoolean("auto", true) || b.getBoolean("night", false) == dark()) ? b.getInt("paper", 0) : getColor(R.color.paper); }
  /** 화면이 테마를 알려 왔으면 그림이 휴대폰의 위아래 줄 밑까지 이어진다. 그만큼 글을 비켜 놓게 화면에 알려 준다. 예전 PC의 화면은 그럴 줄 몰라서 줄을 따로 칠한다. */
  private void fit() {
    boolean typing = typed > bottom; tall(above, lens() || wide ? 0 : top); tall(below, typing ? typed : wide && !lens() ? 0 : bottom);
    if (wide && !lens()) { float k = getResources().getDisplayMetrics().density; web.evaluateJavascript("document.documentElement.style.setProperty('--above','" + top / k + "px');document.documentElement.style.setProperty('--under','" + (typing ? 0 : bottom / k) + "px')", null); }
  }
  /** 휴대폰의 위아래 줄을 화면의 바탕과 이어진 색으로 맞춘다. */
  private void ground(boolean night, int paper) {
    int light = night ? 0 : WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
    above.setBackgroundColor(paper); below.setBackgroundColor(paper); web.setBackgroundColor(paper); WindowInsetsController bars = getWindow().getInsetsController(); if (bars != null) bars.setSystemBarsAppearance(light, WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);
  }
  void out(Uri at) { try { startActivity(new Intent(Intent.ACTION_VIEW, at)); } catch (ActivityNotFoundException e) { /* 열 앱이 없다 */ } }

  /** PC의 화면만 열리게 지킨다. 바깥 링크는 브라우저로 보내고, 그림은 휴대폰 안에서 건넨다. */
  private final class Guard extends WebViewClient {
    private boolean fresh;
    private boolean ours(Uri u) { String at = base, s = u.toString(); return at != null && s.startsWith(at + "/"); }
    @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { if (ours(r.getUrl())) return false; if (String.valueOf(r.getUrl().getScheme()).matches("https?") && r.hasGesture()) out(r.getUrl()); return true; }
    @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
      Uri u = r.getUrl(); if (u.toString().startsWith("file:///android_asset/")) return null;
      if (!ours(u)) return new WebResourceResponse("text/plain", "utf-8", 403, "Blocked", null, new ByteArrayInputStream(new byte[0]));
      if (!"/shot.jpg".equals(u.getPath())) return null;
      Shot s = shot(); byte[] b = s == null ? null : s.bytes(); return b == null ? new WebResourceResponse("text/plain", "utf-8", 404, "None", null, new ByteArrayInputStream(new byte[0])) : new WebResourceResponse("image/jpeg", null, new ByteArrayInputStream(b));
    }
    @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) { if (r.isForMainFrame() && base != null) tell("off"); }
    @Override public void onPageStarted(WebView v, String url, Bitmap icon) { fresh = true; dressed = false; }
    @Override public void onPageFinished(WebView v, String url) { if (fresh) v.clearHistory(); fresh = false; if (wide != dressed) { wide = dressed; fit(); } } // 뒤로 가도 기다리던 화면이 다시 나오지 않게 한다
    @Override public void doUpdateVisitedHistory(WebView v, String url, boolean again) { if (ours(Uri.parse(url))) place = url.indexOf('#') < 0 ? "" : url.substring(url.indexOf('#')); }
    /** 화면을 그리는 부품은 메모리가 모자라면 안드로이드가 끄기도 한다. 새것으로 바꾸고 보던 곳을 다시 연다. 열자마자 또 죽으면 그만둔다. */
    @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
      if (v != web) return true;
      long was = fell; fell = SystemClock.elapsedRealtime(); turn++; base = null; picking = null; column.removeView(web); web.destroy(); make();
      if (was > 0 && fell - was < 10000) finish(); else if (up) connect(); else idle = true; return true;
    }
  }

  /** 화면이 앱에 부탁할 수 있는 일들. 웹 쪽에서는 phoneApp이라고 부른다. */
  final class Door {
    @JavascriptInterface public String token() { return base == null ? null : pc.token(); }
    @JavascriptInterface public String detail() { return detail; }
    @JavascriptInterface public int version() { try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionCode; } catch (android.content.pm.PackageManager.NameNotFoundException e) { return 0; } }
    @JavascriptInterface public String shot() { Shot s = Screen.this.shot(); try { return new JSONObject().put("picture", s != null && s.picture != null).put("off", s != null && s.off).put("title", s == null ? "" : s.title).put("url", s == null ? "" : s.url).toString(); } catch (JSONException e) { return "{}"; } }
    @JavascriptInterface public boolean given() { return Screen.this.given(); }
    /** 지난번에 고른 테마. 화면이 PC에 닿기 전부터 입는다. */
    @JavascriptInterface public String worn() { return box(Screen.this).getString("worn", "null"); }
    /** 화면이 입은 테마(look은 고른 그대로의 JSON)와 바탕색. */
    @JavascriptInterface public void wear(final String look, final boolean night, final String paper) {
      dressed = true; runOnUiThread(new Runnable() { @Override public void run() {
        if (isDestroyed()) return; int c; try { c = Color.parseColor(paper); } catch (IllegalArgumentException e) { return; }
        if (lens()) { Shot s = Screen.this.shot(); if (s == null || s.picture == null) below.setBackgroundColor(c); box(Screen.this).edit().putString("worn", look).apply(); return; }
        box(Screen.this).edit().putString("worn", look).putBoolean("night", night).putBoolean("auto", look.contains("\"auto\"")).putInt("paper", c).apply();
        ground(night, c); wide = true; fit();
      } });
    }
    @JavascriptInterface public void know(String at) { pc.know(at); }
    @JavascriptInterface public boolean assistant() { return chosen() && VoiceInteractionService.isActiveService(Screen.this, new ComponentName(Screen.this, Assist.class)); }
    /** 설정에는 Ambilens로 되어 있는데 휴대폰이 부르지 않는 상태. 다른 앱으로 바꿨다가 다시 골라야 풀린다. */
    @JavascriptInterface public boolean stuck() { return chosen() && !assistant(); }
    private boolean chosen() { return getSystemService(RoleManager.class).isRoleHeld(RoleManager.ROLE_ASSISTANT); }
    @JavascriptInterface public boolean used() { return box(Screen.this).getBoolean("used", false); }
    /** 디지털 어시스턴트 앱을 고르는 휴대폰 설정. 없으면 기본 앱 설정이나 전체 설정을 연다. */
    @JavascriptInterface public void choose() { for (String a : new String[] { Settings.ACTION_VOICE_INPUT_SETTINGS, Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS, Settings.ACTION_SETTINGS }) try { startActivity(new Intent(a)); return; } catch (ActivityNotFoundException | SecurityException e) { /* 다음 것을 연다 */ } }
    @JavascriptInterface public void camera() { try { startActivity(new Intent(MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA)); } catch (ActivityNotFoundException e) { /* 카메라가 없다 */ } }
    @JavascriptInterface public void update() { if (base != null) out(Uri.parse(base + "/dual-lens.apk")); }
    @JavascriptInterface public void open(String hash) { startActivity(new Intent(Screen.this, Main.class).putExtra("hash", hash).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); if (lens()) finish(); }
    @JavascriptInterface public void close() { runOnUiThread(new Runnable() { @Override public void run() { if (lens()) finish(); else moveTaskToBack(true); } }); }
    @JavascriptInterface public void forget() { pc.forget(); retry(); }
    @JavascriptInterface public void lost() { runOnUiThread(new Runnable() { @Override public void run() { if (pc.paired()) tell("cut"); else connect(); } }); }
    @JavascriptInterface public void retry() { runOnUiThread(new Runnable() { @Override public void run() { connect(); } }); }
    /** 연결이 끊긴 채면 PC의 새 주소를 찾아, 보던 곳을 그 주소로 다시 연다. */
    @JavascriptInterface public void again(final String hash) {
      final String was = base; if (was == null || seeking) return; seeking = true;
      new Thread(new Runnable() { @Override public void run() { final String at = pc.find(); runOnUiThread(new Runnable() { @Override public void run() { seeking = false; if (at == null || !was.equals(base) || isDestroyed() || was.equals("http://" + at)) return; base = "http://" + at; place = hash; web.loadUrl(base + "/" + page()); } }); } }).start();
    }
    @JavascriptInterface public void agree() { runOnUiThread(new Runnable() { @Override public void run() { Screen.this.agree(); } }); }
  }
}
