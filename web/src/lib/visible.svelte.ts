// Is anybody looking? In a hidden tab the browser stops animations but not timers, so anything that
// changes on a timer and leaves by animation piles up. Such timers wait for this.
export const page = $state({ visible: !document.hidden });
document.addEventListener('visibilitychange', () => { page.visible = !document.hidden; });
