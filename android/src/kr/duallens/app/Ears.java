package kr.duallens.app;

import android.content.Intent;
import android.os.RemoteException;
import android.speech.RecognitionService;
import android.speech.SpeechRecognizer;

/** 어시스턴트 앱이라면 적어야 하는 음성 인식 자리. Ambilens는 소리를 듣지 않아서 늘 거절한다. */
public class Ears extends RecognitionService {
  @Override protected void onStartListening(Intent intent, Callback back) { try { back.error(SpeechRecognizer.ERROR_CLIENT); } catch (RemoteException e) { /* 부른 쪽이 이미 없다 */ } }
  @Override protected void onCancel(Callback back) { }
  @Override protected void onStopListening(Callback back) { }
}
