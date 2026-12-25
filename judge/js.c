// The JavaScript that a contest entry runs in: QuickJS-ng (MIT), compiled to WebAssembly by judge/build.sh.
// The code is the first argument. `input` is all of stdin, `readline()` its next line (null at the end), print() and
// console.log() write a line to stdout.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "quickjs.h"

static JSValue print(JSContext *c, JSValueConst self, int n, JSValueConst *v) {
  for (int i = 0; i < n; i++) {
    size_t len;
    const char *s = JS_ToCStringLen(c, &len, v[i]);
    if (!s) return JS_EXCEPTION;
    if (i) fputc(' ', stdout);
    fwrite(s, 1, len, stdout);
    JS_FreeCString(c, s);
  }
  fputc('\n', stdout);
  return JS_UNDEFINED;
}

static void complain(JSContext *c) {
  JSValue e = JS_GetException(c), stack = JS_GetPropertyStr(c, e, "stack");
  const char *s = JS_ToCString(c, e), *t = JS_IsUndefined(stack) ? NULL : JS_ToCString(c, stack);
  fprintf(stderr, "%s\n%s", s ? s : "error", t ? t : "");
  fflush(stdout);
  exit(1);
}

int main(int argc, char **argv) {
  if (argc < 2) return 2;
  size_t cap = 65536, len = 0, n;
  char *in = malloc(cap);
  while ((n = fread(in + len, 1, cap - len, stdin)) > 0) if ((len += n) == cap) in = realloc(in, cap *= 2);
  JSRuntime *rt = JS_NewRuntime();
  JS_SetMaxStackSize(rt, 700 * 1024);
  JSContext *c = JS_NewContext(rt);
  JSValue g = JS_GetGlobalObject(c), con = JS_NewObject(c);
  JS_SetPropertyStr(c, g, "input", JS_NewStringLen(c, in, len));
  JS_SetPropertyStr(c, g, "print", JS_NewCFunction(c, print, "print", 1));
  JS_SetPropertyStr(c, con, "log", JS_NewCFunction(c, print, "log", 1));
  JS_SetPropertyStr(c, g, "console", con);
  const char *pre = "{let l,i=0;globalThis.readline=()=>(l??=input.replace(/\\r?\\n$/,'').split(/\\r?\\n/),i<l.length?l[i++]:null)}";
  JS_FreeValue(c, JS_Eval(c, pre, strlen(pre), "<pre>", JS_EVAL_TYPE_GLOBAL));
  JSValue r = JS_Eval(c, argv[1], strlen(argv[1]), "code.js", JS_EVAL_TYPE_GLOBAL | JS_EVAL_FLAG_ASYNC);
  if (JS_IsException(r)) complain(c);
  JSContext *k;
  int more;
  while ((more = JS_ExecutePendingJob(rt, &k)) > 0) {}
  if (more < 0) complain(k);
  if (JS_IsPromise(r) && JS_PromiseState(c, r) == JS_PROMISE_REJECTED) { JS_Throw(c, JS_PromiseResult(c, r)); complain(c); }
  fflush(stdout);
  return 0; // the runtime goes with the process
}
