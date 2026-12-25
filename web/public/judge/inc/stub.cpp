// Entries are compiled without exceptions; the library still mentions them. To throw is to stop.
#include <cstdlib>
extern "C" void *__cxa_allocate_exception(unsigned long) { std::abort(); }
extern "C" void __cxa_throw(void *, void *, void (*)(void *)) { std::abort(); }
