// Room for two columns. The same number is in app.css. An unfolded iPhone Duo held sideways is 951 wide.
const q = matchMedia('(min-width: 880px)');
export const wide = $state({ now: q.matches });
q.addEventListener('change', () => { wide.now = q.matches; });
