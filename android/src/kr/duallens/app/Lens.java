package kr.duallens.app;

import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.widget.ImageView;

/** 보던 화면 위에 뜨는 질문 창. 받은 그림을 먼저 깔아 화면이 멈춘 것처럼 보이게 하고, PC의 화면이 오면 그 위에 얹는다. */
public class Lens extends Screen {
  static Shot shot; private static Lens now; private Shot mine;

  /** 화면에 떠 있으면 닫는다. */
  static boolean shut() { if (now == null || !now.up) return false; now.finish(); return true; }

  @Override protected void onCreate(Bundle saved) {
    mine = shot; super.onCreate(saved); if (mine == null) { finish(); return; } now = this; // 휴대폰이 앱을 정리한 뒤 되살린 창에는 그림이 없다
    WindowManager.LayoutParams p = getWindow().getAttributes(); p.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS; getWindow().setAttributes(p);
    if (mine.picture != null) { ImageView back = new ImageView(this); back.setImageBitmap(mine.picture); back.setBackgroundColor(0xff031217); GradientDrawable frame = new GradientDrawable(); frame.setStroke(Math.round(3 * getResources().getDisplayMetrics().density), 0xff78cbe7); back.setForeground(frame); root.addView(back, 0); back.postDelayed(new Runnable() { @Override public void run() { hide(); } }, 200); } // 누른 순간 테두리부터 보인다
    else below.setBackgroundColor(getColor(R.color.sheet)); // 그림이 없으면 보던 앱이 그대로 비친다
    connect();
  }
  /** 그림 속 시계와 겹쳐 보이지 않게 위아래 줄을 숨긴다. 그림이 깔린 다음에 해야 아래 앱이 움직이는 게 보이지 않는다. */
  private void hide() { WindowInsetsController bars = getWindow().getInsetsController(); if (bars != null) { bars.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE); bars.hide(WindowInsets.Type.systemBars()); } }
  @Override protected void onDestroy() { if (now == this) { now = null; if (shot == mine) shot = null; } super.onDestroy(); }
  @Override public void finish() { super.finish(); overridePendingTransition(0, 0); }

  @Override String page() { return "?lens" + place; }
  @Override Shot shot() { return mine; }
  @Override boolean lens() { return true; }
  @Override void unpaired() { tell("none"); }
}
