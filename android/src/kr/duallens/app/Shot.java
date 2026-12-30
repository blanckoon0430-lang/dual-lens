package kr.duallens.app;

import android.graphics.Bitmap;
import java.io.ByteArrayOutputStream;

/** 측면 버튼을 누른 순간의 화면이나 다른 앱이 공유한 그림. 메모리에만 두고 휴대폰에 파일로 남기지 않는다. */
final class Shot {
  final Bitmap picture;
  volatile String title = "", url = ""; // 보던 앱의 이름과, 브라우저라면 보던 주소
  final boolean off; // 휴대폰 설정에서 화면 이미지 사용을 꺼 둔 상태
  private byte[] jpeg;

  Shot(Bitmap picture, boolean off) { this.picture = picture; this.off = off; }

  synchronized byte[] bytes() {
    if (jpeg == null && picture != null) {
      Bitmap plain = picture.getConfig() == Bitmap.Config.HARDWARE ? picture.copy(Bitmap.Config.ARGB_8888, false) : picture;
      ByteArrayOutputStream out = new ByteArrayOutputStream(); plain.compress(Bitmap.CompressFormat.JPEG, 95, out); jpeg = out.toByteArray();
    }
    return jpeg;
  }
}
