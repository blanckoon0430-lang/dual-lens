package kr.duallens.app;

import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.ImageDecoder;
import android.net.Uri;
import android.os.Bundle;
import android.widget.Toast;
import java.io.IOException;
import java.util.Collections;
import java.util.List;
import org.json.JSONException;
import org.json.JSONObject;

/** 아이콘으로 여는 대시보드. PC와 처음 연결하는 일과, 다른 앱이 공유한 그림을 받는 일도 여기서 한다. */
public class Main extends Screen {
  private static final int MOST = 6000; // 공유한 그림의 긴 쪽이 이보다 크면 줄인다
  private String code; private List<String> at; private Shot shared; private boolean fresh;

  @Override protected void onCreate(Bundle saved) {
    super.onCreate(saved); if (saved == null) take(getIntent()); else connect();
  }
  @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); take(i); }

  private void take(Intent i) {
    Uri link = i.getData();
    if (link != null && "duallens".equals(link.getScheme()) && link.getQueryParameter("code") != null && link.getQueryParameter("at") != null) { // 아무 사이트나 이 창을 부를 수 있어서, 연결은 꼭 물어보고 한다
      code = link.getQueryParameter("code"); at = Collections.singletonList(link.getQueryParameter("at")); detail = at.get(0); tell("ask"); return;
    }
    if (Intent.ACTION_SEND.equals(i.getAction())) { final Uri from = i.getParcelableExtra(Intent.EXTRA_STREAM); if (from != null) { read(from); return; } }
    String to = i.getStringExtra("hash"); if (base != null && to == null) return; // 이미 열려 있으면 보던 곳을 그대로 둔다
    if (to != null) place = to; if (base != null) web.loadUrl(base + "/" + place); else connect();
  }

  private void read(final Uri from) {
    new Thread(new Runnable() { @Override public void run() {
      Bitmap b = null;
      try {
        b = ImageDecoder.decodeBitmap(ImageDecoder.createSource(getContentResolver(), from), new ImageDecoder.OnHeaderDecodedListener() { @Override public void onHeaderDecoded(ImageDecoder d, ImageDecoder.ImageInfo info, ImageDecoder.Source s) {
          int w = info.getSize().getWidth(), h = info.getSize().getHeight(); float k = Math.min(1f, (float) MOST / Math.max(w, h)); d.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE); if (k < 1) d.setTargetSize(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
        } });
      } catch (IOException | RuntimeException e) { /* 아래에서 새 질문 화면만 연다 */ }
      final Bitmap got = b; runOnUiThread(new Runnable() { @Override public void run() {
        if (isDestroyed()) return;
        if (got == null) Toast.makeText(Main.this, "공유한 그림을 읽지 못했어요.", Toast.LENGTH_LONG).show();
        shared = new Shot(got, false); fresh = got != null; place = "?s=" + System.currentTimeMillis() + "#new"; if (base != null) web.loadUrl(base + "/" + place); else connect();
      } });
    } }).start();
  }

  /** QR로 받아 설치한 앱이면, 앱 파일에 적혀 온 번호로 바로 연결한다. */
  @Override void unpaired() { JSONObject n = pc.note(); if (n == null) { tell("none"); return; } try { code = n.getString("code"); at = Pc.list(n.getJSONArray("at")); agree(); } catch (JSONException e) { tell("none"); } }
  @Override void agree() {
    if (code == null) { connect(); return; }
    final String c = code; final List<String> places = at; tell("wait");
    new Thread(new Runnable() { @Override public void run() { final String why = pc.pair(c, places); runOnUiThread(new Runnable() { @Override public void run() {
      if (isDestroyed()) return;
      if (why != null) { detail = why; tell("fail"); return; }
      pc.spend(c); code = null; if (!fresh) place = new Door().assistant() ? "" : "#side"; connect();
    } }); } }).start();
  }

  @Override public void onBackPressed() { if (base != null && web.canGoBack()) web.goBack(); else moveTaskToBack(true); }
  @Override Shot shot() { return shared; }
  @Override boolean given() { boolean g = fresh; fresh = false; return g; }
  @Override boolean lens() { return false; }
}
