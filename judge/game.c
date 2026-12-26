// The JavaScript that a game runs in: QuickJS-ng (MIT), compiled to WebAssembly by judge/build.sh. Unlike js.c it stays: the
// host calls it again and again, and everything the game knows is in this memory, which the host can copy out and put back.
#include <stdlib.h>
#include <string.h>
#include "quickjs.h"
#define SHOWN(name) __attribute__((export_name(name)))

static JSRuntime *rt;
static JSContext *c;
static JSValue fn, take;
static const char *out;
static size_t out_len;

static void give(JSValue v) {
  if (out) JS_FreeCString(c, out);
  out = JS_ToCStringLen(c, &out_len, v);
  if (!out) { JS_FreeValue(c, JS_GetException(c)); out_len = 0; }
  JS_FreeValue(c, v);
}
static int bad(void) {
  JSValue e = JS_GetException(c), s = JS_GetPropertyStr(c, e, "stack");
  const char *a = JS_ToCString(c, e), *b = JS_IsUndefined(s) ? NULL : JS_ToCString(c, s);
  size_t n = (a ? strlen(a) : 0) + (b ? strlen(b) : 0) + 2;
  char *t = malloc(n);
  if (t) { strcpy(t, a ? a : ""); strcat(t, "\n"); strcat(t, b ? b : ""); give(JS_NewString(c, t)); free(t); }
  return 1;
}
static int jobs(void) { JSContext *k; int n; while ((n = JS_ExecutePendingJob(rt, &k)) > 0) {} return n < 0; }

SHOWN("start") void start(void) {
  rt = JS_NewRuntime();
  JS_SetMaxStackSize(rt, 256 * 1024);
  JS_SetMemoryLimit(rt, 40 << 20);
  c = JS_NewContext(rt);
  fn = take = JS_UNDEFINED;
}
SHOWN("room") char *room(size_t n) { char *p = malloc(n + 1); if (p) p[n] = 0; return p; }
SHOWN("out") const char *out_at(void) { return out; }
SHOWN("out_len") size_t out_n(void) { return out_len; }

/** Run a script. 0: fine. 1: it threw, and out says what. */
SHOWN("script") int script(char *s, size_t n) {
  JSValue r = JS_Eval(c, s, n, "code.js", JS_EVAL_TYPE_GLOBAL);
  free(s);
  if (JS_IsException(r)) return bad();
  JS_FreeValue(c, r);
  return jobs() ? bad() : 0;
}
/** Hand an event to globalThis.__game, let what waits go on, and give back what globalThis.__take returns. */
SHOWN("event") int event(char *s, size_t n) {
  if (JS_IsUndefined(fn)) { JSValue g = JS_GetGlobalObject(c); fn = JS_GetPropertyStr(c, g, "__game"); take = JS_GetPropertyStr(c, g, "__take"); JS_FreeValue(c, g); }
  JSValue a = JS_NewStringLen(c, s, n);
  free(s);
  JSValue r = JS_Call(c, fn, JS_UNDEFINED, 1, &a);
  JS_FreeValue(c, a);
  if (JS_IsException(r)) return bad();
  JS_FreeValue(c, r);
  if (jobs()) JS_FreeValue(c, JS_GetException(c)); // told by game.js already, if it was the game's
  r = JS_Call(c, take, JS_UNDEFINED, 0, NULL);
  if (JS_IsException(r)) return bad();
  give(r);
  return 0;
}
