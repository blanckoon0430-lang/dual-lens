// 단축키를 누른 순간 모니터에 보이는 창들의 구성요소(버튼, 글, 입력 칸 등)를 읽어 내보낸다.
// 윈도우가 화면 읽기 프로그램에 내주는 정보(UI Automation)를 읽기만 하고, 누르거나 바꾸지 않는다.
//
// 실행: elements.exe 가로 세로 질문창 [wait]
//   가로 세로는 읽을 모니터 안의 한 점(실제 픽셀), 질문창은 빼고 읽을 창의 번호다.
//   wait를 붙이면 창 목록만 내보내고, 표준 입력으로 한 줄이 올 때까지 기다렸다가 읽는다.
// 표준 입력: 마우스가 움직이면 한 줄에 "왼쪽 위"(모니터 왼쪽 위에서 잰 실제 픽셀)를 적어 준다. 그 자리에 있는 것부터 읽는다.
// 결과: 한 줄에 하나씩 JSON. 자리(rect)는 모니터 왼쪽 위에서 잰 [왼쪽, 위, 너비, 높이]다.
//   {"size":[너비,높이],"windows":[{"rect":[...],"title":"...","front":1,"thin":1}, ...]}
//     위에 있는 창부터. front는 쓰고 있던 창, thin은 뒤가 비칠 수 있어서 그 아래까지 찾아봐야 하는 창
//   {"win":0,"parts":[{"id":2,"up":1,"type":50000,"rect":[...],"name":"...","text":"...","key":"...","head":1,"over":1,"page":1}, ...]}
//     up은 부모(형제는 화면에 놓인 차례대로 온다), type은 UI Automation의 종류 번호, text는 적힌 글, head는 제목, over는 대화 상자, page는 웹페이지 안에 있는 것
//     너비와 높이가 0이면 스스로는 보이지 않고 안에 든 것만 보이는 것이다(위로 밀려 올라간 폴더, 숨겨 둔 맨 윗가지 등)
//   {"win":0,"again":1,"parts":[...]}   이 창을 처음부터 다시 읽는다. 앞에 보낸 것은 버리고 여기서부터 새로 모은다
//   {"win":0,"gone":1}   읽는 사이에 닫힌 창(메뉴, 말풍선 등)이다. 그림에는 남아 있으니 뒤가 비치지 않는 창으로 친다
//   {"win":0,"read":1}   이 창은 다 읽었다. 더 올 것이 없다
//   {"done":1}
#include <windows.h>
#include <dwmapi.h>
#include <uiautomation.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static const int MOST_WINDOWS = 24, MOST_PARTS = 5000, MOST_DEPTH = 100;
static const DWORD LIMIT = 8000; // 읽는 데 쓰는 시간(밀리초). 질문 창을 닫으면 그 전에도 끝난다

/* ---------- 내보내기 ---------- */

static CRITICAL_SECTION door;
static void out(const char *text, size_t size) {
  EnterCriticalSection(&door);
  for (DWORD did; size && WriteFile(GetStdHandle(STD_OUTPUT_HANDLE), text, (DWORD)size, &did, NULL) && did; text += did, size -= did) {}
  LeaveCriticalSection(&door);
}

struct Text {
  char *at = NULL; size_t size = 0, room = 0;
  ~Text() { free(at); }
  void add(const char *s, size_t n) {
    if (size + n > room) { size_t more = (size + n) * 2 + 1024; char *next = (char *)realloc(at, more); if (!next) return; at = next; room = more; }
    memcpy(at + size, s, n); size += n;
  }
  void add(const char *s) { add(s, strlen(s)); }
  void number(const char *before, long v) { char s[64]; add(s, snprintf(s, sizeof s, "%s%ld", before, v)); }
  void rect(const RECT &r, const RECT &from) { char s[96]; add(s, snprintf(s, sizeof s, "\"rect\":[%ld,%ld,%ld,%ld]", r.left - from.left, r.top - from.top, r.right - r.left, r.bottom - r.top)); }
  // 글을 JSON 글자열로 넣는다. 길면 most 글자에서 자른다.
  void quote(const wchar_t *s, int most) {
    int n = s ? (int)wcslen(s) : 0; if (n > most) { n = most; if (IS_HIGH_SURROGATE(s[n - 1])) n--; }
    char *utf = (char *)malloc(n * 3 + 1); int m = n && utf ? WideCharToMultiByte(CP_UTF8, 0, s, n, utf, n * 3, NULL, NULL) : 0;
    add("\"", 1);
    for (int i = 0; i < m; i++) {
      unsigned char c = utf[i];
      if (c == '"' || c == '\\') { add("\\", 1); add(utf + i, 1); } else if (c == '\n' || c == '\r') add("\\n", 2); else if (c < 32) add(" ", 1); else add(utf + i, 1);
    }
    add("\"", 1); free(utf);
  }
};

/* ---------- 보이는 창 고르기 ---------- */

struct Window { HWND hwnd; RECT rect; bool thin, shut; }; // shut은 캡처를 막아 둔 창
static Window windows[MOST_WINDOWS];
static int count = 0;
static RECT screen; // 읽는 모니터
static HWND lens;
static HRGN bare; // 아직 어떤 창도 덮지 않은 자리
static HWND front; // 쓰고 있던 창

// 눈에 보이는 창인지. 다른 바탕 화면에 있거나 쉬고 있는 앱의 창은 열려 있어도 보이지 않는다.
static bool shown(HWND h) { DWORD hidden = 0; return IsWindowVisible(h) && (FAILED(DwmGetWindowAttribute(h, DWMWA_CLOAKED, &hidden, sizeof hidden)) || !hidden); }

static BOOL CALLBACK each(HWND h, LPARAM) {
  if (h == lens || !shown(h) || IsIconic(h)) return TRUE;
  LONG style = GetWindowLongW(h, GWL_EXSTYLE); bool solid = true;
  if (style & WS_EX_TRANSPARENT) return TRUE; // 마우스가 그대로 지나가는 창
  if (style & WS_EX_LAYERED) {
    BYTE alpha = 255; DWORD flags = 0;
    if (!GetLayeredWindowAttributes(h, NULL, &alpha, &flags)) solid = false; else if (flags & LWA_ALPHA) { if (!alpha) return TRUE; solid = alpha == 255; }
    if (flags & LWA_COLORKEY) solid = false;
  }
  // 화면을 덮고 있어도 눈에는 보이지 않는 창이 있다(게임 오버레이 등). 이름도 없이 떠 있는 창, 도구 창, 가운데가 뚫린 창(녹화 틀 등)은 뒤가 비친다고 본다.
  wchar_t kind[64] = L"", name[8] = L""; GetClassNameW(h, kind, 64);
  if (wcscmp(kind, L"Shell_TrayWnd") && wcscmp(kind, L"Shell_SecondaryTrayWnd")) {
    HRGN shape = CreateRectRgn(0, 0, 0, 0); RECT all; bool hollow = GetWindowRgn(h, shape) == COMPLEXREGION && GetWindowRect(h, &all) && !PtInRegion(shape, (all.right - all.left) / 2, (all.bottom - all.top) / 2); DeleteObject(shape);
    if ((style & WS_EX_TOOLWINDOW) || (h != front && !InternalGetWindowText(h, name, 8)) || hollow) solid = false;
  }
  // 캡처를 막아 둔 창은 그림에 까맣게 찍힌다. 막은 뜻에 맞게 글도 읽지 않는다. 캡처에서 아예 빠지는 창은 없는 셈 친다.
  DWORD guard = WDA_NONE; if (!GetWindowDisplayAffinity(h, &guard)) guard = WDA_NONE;
  if (guard == WDA_EXCLUDEFROMCAPTURE) return TRUE;
  if (guard != WDA_NONE) solid = true;
  RECT r; if (FAILED(DwmGetWindowAttribute(h, DWMWA_EXTENDED_FRAME_BOUNDS, &r, sizeof r)) && !GetWindowRect(h, &r)) return TRUE;
  if (!IntersectRect(&r, &r, &screen)) return TRUE;
  HRGN mine = CreateRectRgnIndirect(&r), seen = CreateRectRgn(0, 0, 0, 0);
  if (CombineRgn(seen, mine, bare, RGN_AND) > NULLREGION) { windows[count].hwnd = h; windows[count].rect = r; windows[count].shut = guard != WDA_NONE; windows[count++].thin = !solid; } // 위의 창들에 다 가려진 창은 넘긴다
  if (solid) CombineRgn(bare, bare, mine, RGN_DIFF);
  DeleteObject(mine); DeleteObject(seen);
  return count < MOST_WINDOWS;
}

static void listWindows() {
  front = GetForegroundWindow(); bare = CreateRectRgnIndirect(&screen); EnumWindows(each, 0); DeleteObject(bare); Text t;
  t.number("{\"size\":[", screen.right - screen.left); t.number(",", screen.bottom - screen.top); t.add("],\"windows\":[");
  for (int i = 0; i < count; i++) {
    wchar_t title[300] = L""; InternalGetWindowText(windows[i].hwnd, title, 300);
    t.add(i ? ",{" : "{"); t.rect(windows[i].rect, screen); t.add(",\"title\":"); t.quote(title, 300); if (windows[i].hwnd == front) t.add(",\"front\":1"); if (windows[i].thin) t.add(",\"thin\":1"); t.add("}");
  }
  t.add("]}\n"); out(t.at, t.size);
}

/* ---------- 한 창의 구성요소 읽기 ---------- */

static ULONGLONG until; // 이때까지만 읽는다
static volatile LONGLONG mouse; // 지금 마우스가 있는 자리. 두 수를 한 번에 바꾸려고 하나로 묶어 둔다
static LONG lastId = 0;

static void moveTo(POINT p) { InterlockedExchange64(&mouse, ((LONGLONG)p.y << 32) | (DWORD)p.x); }
static POINT pointer() { LONGLONG m = InterlockedCompareExchange64(&mouse, 0, 0); POINT p = { (LONG)(DWORD)m, (LONG)(m >> 32) }; return p; }

template <class T> static void drop(T *&p) { if (p) p->Release(); p = NULL; }

// 미리 받아 둔 정보에서 하나를 꺼낸다. 없거나 모르는 것이면 비어 있다.
struct Value {
  VARIANT v;
  Value(IUIAutomationElement *e, PROPERTYID id) { VariantInit(&v); if (FAILED(e->GetCachedPropertyValueEx(id, TRUE, &v))) VariantClear(&v); }
  ~Value() { VariantClear(&v); }
  bool yes() const { return v.vt == VT_BOOL && v.boolVal; }
  long number() const { return v.vt == VT_I4 ? v.lVal : 0; }
  const wchar_t *text() const { return v.vt == VT_BSTR && v.bstrVal ? v.bstrVal : L""; }
};

// 글을 적는 곳에서 화면에 보이는 만큼만 가져온다. 문서 전체는 가져오지 않는다.
static bool visibleText(IUIAutomationElement *e, Text &t) {
  IUIAutomationTextPattern *pattern = NULL; IUIAutomationTextRangeArray *ranges = NULL; int n = 0; wchar_t all[4001]; int used = 0;
  if (FAILED(e->GetCurrentPatternAs(UIA_TextPatternId, IID_IUIAutomationTextPattern, (void **)&pattern)) || !pattern) return false;
  if (SUCCEEDED(pattern->GetVisibleRanges(&ranges)) && ranges) ranges->get_Length(&n);
  for (int i = 0; i < n && i < 200 && used < 4000; i++) {
    IUIAutomationTextRange *range = NULL; BSTR s = NULL;
    if (SUCCEEDED(ranges->GetElement(i, &range)) && range && SUCCEEDED(range->GetText(4000 - used, &s)) && s) { int m = SysStringLen(s); if (m > 4000 - used) m = 4000 - used; memcpy(all + used, s, m * sizeof(wchar_t)); used += m; }
    SysFreeString(s); drop(range);
  }
  drop(ranges); drop(pattern); all[used] = 0; if (!used) return false;
  t.add(",\"text\":"); t.quote(all, 4000); return true;
}
static void value(IUIAutomationElement *e, Text &t) {
  VARIANT v; VariantInit(&v);
  if (SUCCEEDED(e->GetCurrentPropertyValueEx(UIA_ValueValuePropertyId, TRUE, &v)) && v.vt == VT_BSTR && SysStringLen(v.bstrVal)) { t.add(",\"text\":"); t.quote(v.bstrVal, 4000); }
  VariantClear(&v);
}

struct Node { IUIAutomationElement *e; long id; int type, depth; RECT clip, seen; bool web, page, whole; }; // seen은 화면에 보이는 자리, web은 브라우저가 그린 것, page는 웹페이지 안에 있는 것, whole은 안에 든 글이 이름에 다 들어 있는 것

struct Reader {
  int win; bool browser = false; Text t; IUIAutomation *ui = NULL; IUIAutomationCacheRequest *plain = NULL, *cells = NULL, *raw = NULL; IUIAutomationCondition *any = NULL;
  Node *stack = NULL; int size = 0, room = 0, parts = 0, inPage = 0, asked = 0; bool started = false, again = false, hold = false, late = false; ULONGLONG sent = 0; // hold는 다 읽은 뒤에 한 번에 내보내는 것
  struct Page { RECT rect; wchar_t name[64]; } pages[16]; int seen = 0; // 읽은 웹페이지. 브라우저는 같은 페이지를 두 갈래로 내줄 때가 있다

  bool open() {
    if (FAILED(CoCreateInstance(CLSID_CUIAutomation8, NULL, CLSCTX_INPROC_SERVER, IID_IUIAutomation, (void **)&ui)) && FAILED(CoCreateInstance(CLSID_CUIAutomation, NULL, CLSCTX_INPROC_SERVER, IID_IUIAutomation, (void **)&ui))) return false;
    IUIAutomation2 *more = NULL; // 대답이 느린 창을 오래 기다리지 않는다
    if (SUCCEEDED(ui->QueryInterface(IID_IUIAutomation2, (void **)&more)) && more) { more->put_AutoSetFocus(FALSE); more->put_ConnectionTimeout(1000); more->put_TransactionTimeout(LIMIT); drop(more); }
    if (FAILED(ui->CreateTrueCondition(&any)) || FAILED(ui->CreateCacheRequest(&plain)) || FAILED(ui->CreateCacheRequest(&cells)) || FAILED(ui->CreateCacheRequest(&raw))) return false;
    static const PROPERTYID want[] = { UIA_BoundingRectanglePropertyId, UIA_ControlTypePropertyId, UIA_NamePropertyId, UIA_IsOffscreenPropertyId, UIA_AutomationIdPropertyId, UIA_FrameworkIdPropertyId, UIA_IsPasswordPropertyId, UIA_NativeWindowHandlePropertyId, UIA_IsScrollPatternAvailablePropertyId, UIA_ClassNamePropertyId, UIA_HeadingLevelPropertyId, UIA_IsDialogPropertyId };
    for (PROPERTYID id : want) { plain->AddProperty(id); cells->AddProperty(id); raw->AddProperty(id); } // 예전 윈도우가 모르는 것은 그냥 빠진다
    cells->AddProperty(UIA_ValueValuePropertyId); // 표의 칸은 값이 글이다
    IUIAutomationCondition *whole = NULL; if (SUCCEEDED(ui->get_RawViewCondition(&whole)) && whole) raw->put_TreeFilter(whole); // 웹페이지는 문단 같은 묶음까지 봐야 글이 조각나지 않는다
    drop(whole);
    return true;
  }
  void close() { while (size) drop(stack[--size].e); free(stack); drop(any); drop(plain); drop(cells); drop(raw); drop(ui); }

  void begin() { t.size = 0; t.number("{\"win\":", win); t.add(again ? ",\"again\":1,\"parts\":[" : ",\"parts\":["); started = false; }
  void send() { if (started || again) { t.add("]}\n"); out(t.at, t.size); again = false; begin(); } sent = GetTickCount64(); }

  bool twice(const RECT &r, const wchar_t *name) {
    for (int i = 0; i < seen; i++) if (EqualRect(&pages[i].rect, &r) && !wcsncmp(pages[i].name, name, 63)) return true;
    if (seen < 16) { pages[seen].rect = r; wcsncpy(pages[seen].name, name, 63); pages[seen++].name[63] = 0; }
    return false;
  }
  // 화면 밖에 있어도 안에 든 것은 보일 수 있는지. 폴더 목록에서 위로 밀려 올라간 폴더나 숨겨 둔 맨 윗가지가 그렇다. 접혀 있으면 안에 든 것도 보이지 않는다.
  // 하나씩 물어봐야 해서 너무 많으면 그만둔다. only는 형제 없이 혼자 있는 것
  bool holder(IUIAutomationElement *e, int type, const Node &up, bool only) {
    if (type == UIA_GroupControlTypeId) return !up.page && (up.type == UIA_ListControlTypeId || up.type == UIA_TreeControlTypeId || up.type == UIA_DataGridControlTypeId);
    if (type != UIA_TreeItemControlTypeId || ++asked > 600) return false;
    VARIANT v; VariantInit(&v); long state = SUCCEEDED(e->GetCurrentPropertyValueEx(UIA_ExpandCollapseExpandCollapseStatePropertyId, TRUE, &v)) && v.vt == VT_I4 ? v.lVal : -1; VariantClear(&v);
    return (state != ExpandCollapseState_Collapsed && state != ExpandCollapseState_LeafNode) || (only && up.type == UIA_TreeControlTypeId); // 대답이 없으면 안을 들여다본다
  }
  // 구성요소 하나를 적는다. 화면에 보이지 않으면 false
  bool take(IUIAutomationElement *e, const Node &up, bool cell, bool only, Node &node) {
    int type = Value(e, UIA_ControlTypePropertyId).number(); RECT r = {}, seen = up.clip; e->get_CachedBoundingRectangle(&r); bool sized = r.right > r.left && r.bottom > r.top;
    if (Value(e, UIA_IsOffscreenPropertyId).yes() || (sized && !IntersectRect(&seen, &r, &up.clip))) { if (!holder(e, type, up, only)) return false; sized = false; }
    if (!sized && type == UIA_TextControlTypeId) return false; // 크기가 없는 글은 줄바꿈 같은 것이다
    Value name(e, UIA_NamePropertyId), key(e, UIA_AutomationIdPropertyId), from(e, UIA_FrameworkIdPropertyId);
    node.web = !wcscmp(from.text(), L"Chrome") || !wcscmp(from.text(), L"Gecko"); node.page = up.page || (browser && type == UIA_DocumentControlTypeId);
    if (up.page) inPage++; else if (node.page && twice(r, name.text())) return false;
    node.e = e; node.id = InterlockedIncrement(&lastId); node.type = type; node.depth = up.depth + 1;
    // 넘친 만큼 잘려 보이는 묶음 안에서는 그 자리 밖으로 나가지 못한다. 크기가 없는 묶음은 안에 든 것만 본다.
    node.clip = sized && (type == UIA_DocumentControlTypeId || Value(e, UIA_NativeWindowHandlePropertyId).number() || Value(e, UIA_IsScrollPatternAvailablePropertyId).yes()) ? seen : up.clip;
    if (!sized) { node.seen = up.seen; SetRect(&seen, screen.left, screen.top, screen.left, screen.top); } else node.seen = seen; // 자리가 없으면 부모의 자리 어디에나 있을 수 있다고 본다

    t.number(started ? ",{\"id\":" : "{\"id\":", node.id); started = true; t.number(",\"up\":", up.id); t.number(",\"type\":", type); t.add(","); t.rect(seen, screen);
    if (*name.text()) { t.add(",\"name\":"); t.quote(name.text(), 1500); }
    if (*key.text()) { t.add(",\"key\":"); t.quote(key.text(), 80); }
    long level = Value(e, UIA_HeadingLevelPropertyId).number(); bool head = level > 80050 && level < 80060; if (head) t.add(",\"head\":1"); // 제목 1부터 9까지
    static const int leaves[] = { UIA_TextControlTypeId, UIA_ImageControlTypeId, UIA_ButtonControlTypeId, UIA_CheckBoxControlTypeId, UIA_RadioButtonControlTypeId, UIA_SeparatorControlTypeId };
    node.whole = type == UIA_ScrollBarControlTypeId; if (node.web && *name.text() && !head) for (int leaf : leaves) if (type == leaf) node.whole = true;
    if (Value(e, UIA_IsDialogPropertyId).yes()) t.add(",\"over\":1");
    if (node.page) t.add(",\"page\":1");
    if (!Value(e, UIA_IsPasswordPropertyId).yes()) { // 비밀번호는 읽지 않는다
      bool field = type == UIA_EditControlTypeId || type == UIA_ComboBoxControlTypeId || type == UIA_SpinnerControlTypeId;
      bool paper = !node.web && !node.page && (type == UIA_EditControlTypeId || type == UIA_DocumentControlTypeId || !wcscmp(Value(e, UIA_ClassNamePropertyId).text(), L"TermControl")); // 메모장, 워드, 명령 창처럼 글이 가득한 곳
      if (cell) { Value v(e, UIA_ValueValuePropertyId); if (*v.text()) { t.add(",\"text\":"); t.quote(v.text(), 1500); } }
      else if (!(paper && visibleText(e, t)) && field) value(e, t); // 웹페이지의 값은 주소라서 읽지 않는다
    }
    t.add("}"); parts++;
    return true;
  }
  void push(const Node &n) {
    if (size == room) { int more = room * 2 + 256; Node *next = (Node *)realloc(stack, more * sizeof(Node)); if (!next) { IUIAutomationElement *e = n.e; drop(e); return; } stack = next; room = more; }
    stack[size++] = n;
  }
  bool over() { return GetTickCount64() > until || parts >= MOST_PARTS; }

  void children(const Node &up) {
    IUIAutomationElementArray *all = NULL; int n = 0; bool cell = !up.page && (up.type == UIA_TableControlTypeId || up.type == UIA_DataGridControlTypeId);
    if (FAILED(up.e->FindAllBuildCache(TreeScope_Children, any, cell ? cells : up.page ? raw : plain, &all)) || !all) return;
    all->get_Length(&n); int first = size; if (!n && up.page && up.type == UIA_DocumentControlTypeId) late = true; // 아직 비어 있는 웹페이지
    for (int i = 0; i < n && !over(); i++) { IUIAutomationElement *e = NULL; Node node; if (FAILED(all->GetElement(i, &e)) || !e) continue; if (take(e, up, cell, n == 1, node) && node.depth < MOST_DEPTH) push(node); else drop(e); }
    drop(all);
    for (int a = first, b = size - 1; a < b; a++, b--) { Node x = stack[a]; stack[a] = stack[b]; stack[b] = x; } // 쌓은 것은 뒤에서부터 꺼낸다
  }
  // 다음에 안을 읽을 것. 마우스가 있는 자리를 담은 것 가운데 가장 작은 것부터, 없으면 앞에 있는 것부터 읽는다.
  Node next() {
    POINT at = pointer(); int best = size - 1; LONGLONG least = MAXLONGLONG;
    for (int i = size - 1; i >= 0; i--) { const RECT &r = stack[i].seen; LONGLONG area = (LONGLONG)(r.right - r.left) * (r.bottom - r.top); if (area < least && PtInRect(&r, at)) { best = i; least = area; } }
    Node n = stack[best]; memmove(stack + best, stack + best + 1, (size - best - 1) * sizeof(Node)); size--; return n;
  }

  void read(HWND h) {
    IUIAutomationElement *bareRoot = NULL, *root = NULL; Node top = { NULL, 0, 0, 0, windows[win].rect, windows[win].rect, false, false, false }, node;
    parts = inPage = seen = asked = 0; late = false;
    if (FAILED(ui->ElementFromHandle((UIA_HWND)h, &bareRoot)) || !bareRoot) return;
    if (SUCCEEDED(bareRoot->BuildUpdatedCache(plain, &root)) && root) { if (take(root, top, false, false, node)) push(node); else drop(root); }
    drop(bareRoot);
    while (size && !over()) {
      Node n = next(); if (!n.whole) children(n); drop(n.e);
      if (!hold && (t.size > 32000 || GetTickCount64() - sent > 80)) send();
    }
    while (size) drop(stack[--size].e);
  }
};

// 웹페이지를 담은 창인지 본다. 크롬과 엣지, 그 엔진으로 만든 프로그램, 파이어폭스가 여기에 든다.
static BOOL CALLBACK eachChild(HWND h, LPARAM found) {
  wchar_t name[64] = L""; GetClassNameW(h, name, 64);
  if (IsWindowVisible(h) && (!wcscmp(name, L"Chrome_RenderWidgetHostHWND") || !wcscmp(name, L"MozillaWindowClass"))) { *(bool *)found = true; return FALSE; }
  return TRUE;
}

static void say(int win, const char *what) { Text t; t.number("{\"win\":", win); t.add(",\""); t.add(what); t.add("\":1}\n"); out(t.at, t.size); }

// 창마다 따로 읽어서, 대답이 느린 창이 다른 창을 붙잡지 않게 한다.
static DWORD WINAPI readWindow(void *arg) {
  Reader r; r.win = (int)(INT_PTR)arg; HWND h = windows[r.win].hwnd;
  if (windows[r.win].shut || IsHungAppWindow(h)) { say(r.win, "read"); return 0; }
  if (eachChild(h, (LPARAM)&r.browser)) EnumChildWindows(h, eachChild, (LPARAM)&r.browser);
  CoInitializeEx(NULL, COINIT_MULTITHREADED);
  // 브라우저는 처음 물어볼 때에야 웹페이지의 정보를 만들기 시작한다. 비어 있으면 조금씩 기다리며 처음부터 다시 읽는다.
  // 페이지 안의 틀(광고 등) 하나만 비어 있으면 세 번까지만 더 읽고, 이미 보여 준 것이 깜빡이지 않게 다 읽은 뒤에 바꾼다.
  if (r.open()) for (DWORD rest = 100, more = 0;; rest *= 2) {
    r.begin(); r.read(h); r.send(); bool filled = r.inPage > 0;
    if (!r.browser || !shown(h) || (filled && (!r.late || ++more > 3)) || GetTickCount64() + rest > until) break;
    Sleep(rest); r.again = true; r.hold = filled;
  }
  r.close(); CoUninitialize();
  if (!shown(h)) say(r.win, "gone"); // 메뉴나 말풍선은 질문 창이 뜨면 닫힌다. 그 자리에서 뒤에 있던 것을 고르지 않게 알린다
  say(r.win, "read");
  return 0;
}

// 표준 입력으로 온 마지막 줄의 두 수를 마우스의 자리로 삼는다. 들어온 것이 없으면 기다리고, 끊기면 false
static bool hear() {
  char s[512]; DWORD n = 0; if (!ReadFile(GetStdHandle(STD_INPUT_HANDLE), s, sizeof s - 1, &n, NULL) || !n) return false;
  s[n] = 0; while (n && s[n - 1] != '\n') s[--n] = 0; // 덜 온 줄은 버린다. 다음 줄이 곧 온다
  if (n) s[n - 1] = 0;
  const char *line = strrchr(s, '\n'); char *end; line = line ? line + 1 : s;
  long x = strtol(line, &end, 10); if (end == line) return true; line = end; long y = strtol(line, &end, 10); if (end == line) return true;
  POINT p = { screen.left + x, screen.top + y }; moveTo(p); return true;
}
static DWORD WINAPI follow(void *) { while (hear()) {} return 0; }

int WINAPI wWinMain(HINSTANCE, HINSTANCE, LPWSTR, int) {
  MSG m; PostThreadMessageW(GetCurrentThreadId(), WM_NULL, 0, 0); GetMessageW(&m, NULL, 0, 0); // 마우스 모양이 기다리는 표시로 바뀌지 않게 바로 준비됐다고 알린다
  if (__argc < 4) return 1;
  POINT now = {}; until = GetTickCount64() + LIMIT; InitializeCriticalSection(&door); GetCursorPos(&now); moveTo(now);
  POINT at = { _wtoi(__wargv[1]), _wtoi(__wargv[2]) }; lens = (HWND)(INT_PTR)_wtoi64(__wargv[3]);
  MONITORINFO info; info.cbSize = sizeof info; if (!GetMonitorInfoW(MonitorFromPoint(at, MONITOR_DEFAULTTONEAREST), &info)) return 1;
  screen = info.rcMonitor; listWindows();
  if (__argc > 4) { if (!hear()) return 0; until = GetTickCount64() + LIMIT; }
  if (HANDLE ear = CreateThread(NULL, 0, follow, NULL, 0, NULL)) CloseHandle(ear);
  HANDLE threads[MOST_WINDOWS]; int n = 0;
  for (int i = 0; i < count; i++) if (HANDLE one = CreateThread(NULL, 0, readWindow, (void *)(INT_PTR)i, 0, NULL)) threads[n++] = one;
  if (n) WaitForMultipleObjects(n, threads, TRUE, LIMIT + 1000);
  out("{\"done\":1}\n", 11);
  TerminateProcess(GetCurrentProcess(), 0); // 아직 대답을 기다리는 창이 있어도 여기서 끝낸다
  return 0;
}
