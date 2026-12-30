package kr.duallens.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.provider.Settings;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.Proxy;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CompletionService;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorCompletionService;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** 연결해 둔 PC. 주소가 여러 개이거나 바뀌어도, 열쇠를 아는 진짜 그 PC만 골라낸다. */
final class Pc {
  private final Context context; private final SharedPreferences box;
  volatile boolean cut; // 대답은 하는데 이 휴대폰을 모른다고 한 PC가 있었다

  Pc(Context c) { context = c.getApplicationContext(); box = Screen.box(context); }

  String token() { return box.getString("token", null); }
  boolean paired() { return token() != null; }
  void forget() { box.edit().remove("token").remove("id").remove("at").apply(); }

  private List<String> places() { String s = box.getString("at", ""); return s.isEmpty() ? new ArrayList<String>() : new ArrayList<String>(Arrays.asList(s.split("\n"))); }
  /** 마지막으로 닿았던 주소를 맨 앞에, 그다음에 PC가 알려 준 주소를 둔다. 예전 주소도 몇 개는 남긴다. */
  private void remember(String first, List<String> more) {
    LinkedHashSet<String> all = new LinkedHashSet<String>(); if (first != null) all.add(first); all.addAll(more); all.addAll(places());
    List<String> keep = new ArrayList<String>(all); box.edit().putString("at", String.join("\n", keep.subList(0, Math.min(12, keep.size())))).apply();
  }
  void know(String json) { try { List<String> l = list(new JSONArray(json)), now = places(); remember(now.isEmpty() ? null : now.get(0), l); } catch (JSONException e) { /* 다음에 다시 알려 준다 */ } }
  static List<String> list(JSONArray a) throws JSONException { List<String> l = new ArrayList<String>(); for (int i = 0; i < a.length(); i++) if (a.getString(i).matches("[\\w.-]+:\\d{1,5}")) l.add(a.getString(i)); return l; }

  /** 연결 번호로 짝을 짓는다. 잘되면 null, 아니면 사람에게 보일 까닭을 돌려준다. */
  String pair(String code, List<String> at) {
    String place = first(at, false, 4000); if (place == null) return "PC에 닿지 못했어요. 휴대폰을 PC와 같은 와이파이에 연결하고 다시 해 주세요. 윈도우가 방화벽을 물으면 허용해 주세요.";
    try {
      String name = Settings.Global.getString(context.getContentResolver(), "device_name");
      JSONObject got = talk(place, "/api/pair", new JSONObject().put("code", code).put("name", (name == null ? Build.MODEL : name) + " 앱"), 8000);
      if (!got.has("token") || !got.has("id")) return got.optString("error", "PC의 Ambilens를 새 버전으로 바꿔 주세요.");
      box.edit().putString("token", got.getString("token")).putString("id", got.getString("id")).remove("at").apply(); remember(place, list(got.optJSONArray("at") == null ? new JSONArray() : got.getJSONArray("at"))); return null;
    } catch (IOException | JSONException e) { return "PC와 이야기하다 끊겼어요. 다시 해 주세요."; }
  }

  /** 지금 닿는 PC의 주소. 아는 주소를 한꺼번에 두드려 먼저 증명한 곳을 쓴다. 못 찾으면 null. */
  String find() {
    cut = false; List<String> at = places(); String hit = first(at, true, 5000); if (hit == null && !cut) hit = sweep(at);
    if (hit != null) remember(hit, Collections.<String>emptyList());
    return hit;
  }

  /** 공유기가 PC의 주소를 바꿨을 때를 위해 같은 와이파이 안을 한 번 훑는다. PC가 있던 곳과 같은 망일 때만 한다. */
  private String sweep(List<String> at) {
    try {
      for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
        if (!n.getName().matches("s?wlan\\d+|eth\\d+")) continue; // 통신사 망은 훑지 않는다
        for (InetAddress a : Collections.list(n.getInetAddresses())) {
          if (!(a instanceof Inet4Address) || !a.isSiteLocalAddress()) continue;
          String net = a.getHostAddress().substring(0, a.getHostAddress().lastIndexOf('.') + 1), door = null; for (String p : at) if (p.startsWith(net)) door = p.substring(p.indexOf(':'));
          if (door == null) continue;
          List<String> all = new ArrayList<String>(); for (int i = 1; i < 255; i++) if (!(net + i).equals(a.getHostAddress()) && !at.contains(net + i + door)) all.add(net + i + door);
          String hit = first(all, true, 800); if (hit != null) return hit;
        }
      }
    } catch (IOException e) { /* 망을 읽지 못하면 넘어간다 */ }
    return null;
  }

  private String first(List<String> places, final boolean prove, final int wait) {
    if (places.isEmpty()) return null;
    ExecutorService crew = Executors.newFixedThreadPool(Math.min(64, places.size())); CompletionService<String> done = new ExecutorCompletionService<String>(crew);
    for (final String p : places) done.submit(new Callable<String>() { @Override public String call() { return answers(p, prove, wait) ? p : null; } });
    try { for (int i = 0; i < places.size(); i++) { String p = done.take().get(); if (p != null) return p; } } catch (InterruptedException | ExecutionException e) { /* 못 찾은 것으로 본다 */ } finally { crew.shutdownNow(); }
    return null;
  }

  /** 아무 숫자를 보내고, 열쇠를 아는 PC만 만들 수 있는 답이 오는지 본다. 화면과 열쇠는 이걸 통과한 곳에만 보낸다. */
  private boolean answers(String place, boolean prove, int wait) {
    try {
      byte[] any = new byte[16]; new SecureRandom().nextBytes(any); String n = hex(any);
      JSONObject got = talk(place, "/api/who?d=" + box.getString("id", "") + "&n=" + n, null, wait); if (!got.has("proof")) return false;
      if (!prove) return true;
      if (got.isNull("proof")) { cut = true; return false; }
      Mac mac = Mac.getInstance("HmacSHA256"); mac.init(new SecretKeySpec(hex(MessageDigest.getInstance("SHA-256").digest(token().getBytes(StandardCharsets.UTF_8))).getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
      return MessageDigest.isEqual(hex(mac.doFinal(n.getBytes(StandardCharsets.UTF_8))).getBytes(StandardCharsets.UTF_8), got.getString("proof").getBytes(StandardCharsets.UTF_8));
    } catch (IOException | JSONException | GeneralSecurityException | RuntimeException e) { return false; }
  }

  private static JSONObject talk(String place, String path, JSONObject body, int wait) throws IOException, JSONException {
    HttpURLConnection c = (HttpURLConnection) new URL("http://" + place + path).openConnection(Proxy.NO_PROXY);
    try {
      c.setConnectTimeout(wait); c.setReadTimeout(wait); c.setInstanceFollowRedirects(false); c.setUseCaches(false);
      if (body != null) { c.setDoOutput(true); c.setRequestProperty("Content-Type", "application/json"); try (OutputStream o = c.getOutputStream()) { o.write(body.toString().getBytes(StandardCharsets.UTF_8)); } }
      try (InputStream in = c.getResponseCode() < 400 ? c.getInputStream() : c.getErrorStream()) {
        ByteArrayOutputStream all = new ByteArrayOutputStream(); byte[] part = new byte[8192]; for (int n; in != null && (n = in.read(part)) > 0 && all.size() < 65536; ) all.write(part, 0, n);
        return new JSONObject(all.toString("UTF-8"));
      }
    } finally { c.disconnect(); }
  }
  private static String hex(byte[] b) { StringBuilder s = new StringBuilder(); for (byte x : b) s.append(Character.forDigit(x >> 4 & 15, 16)).append(Character.forDigit(x & 15, 16)); return s.toString(); }

  /** PC가 앱 파일에 적어 준 연결 정보. QR로 받아 설치한 앱에만 있다. 한 번 쓴 것은 다시 쓰지 않는다. */
  JSONObject note() {
    try (RandomAccessFile f = new RandomAccessFile(context.getPackageCodePath(), "r")) {
      byte[] all = new byte[(int) f.length()]; f.readFully(all); String s = new String(all, StandardCharsets.ISO_8859_1), mark = "DUALLENS" + "-PAIR:"; int at = s.lastIndexOf(mark); if (at < 0) return null;
      int from = at + mark.length(), to = s.indexOf('\0', from); if (to <= from) return null;
      JSONObject got = new JSONObject(s.substring(from, to)); if (got.getString("code").equals(box.getString("spent", ""))) return null;
      return got;
    } catch (IOException | JSONException e) { return null; }
  }
  void spend(String code) { box.edit().putString("spent", code).apply(); }
}
