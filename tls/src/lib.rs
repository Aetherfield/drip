//! TLS for the Worker's own connection to Postgres. Cloudflare's startTls() trusts public CAs only, and Supabase signs
//! its poolers with its own. So the handshake is done in here, by rustls, with Supabase's two roots and nothing else.
//! No I/O: bytes go in and out through one buffer, worker/tls.ts moves them.
#![allow(deprecated)] // ring lacks post-quantum key exchange, which Supabase does not speak either.
use rustls::{pki_types::{pem::PemObject, CertificateDer, ServerName}, ClientConfig, ClientConnection, RootCertStore};
use std::{cell::RefCell, collections::HashMap, io::{Read, Write}, sync::Arc};

struct S { next: u32, config: Option<Arc<ClientConfig>>, conns: HashMap<u32, ClientConnection>, buf: Vec<u8>, why: String }
thread_local! { static ST: RefCell<S> = RefCell::new(S { next: 1, config: None, conns: HashMap::new(), buf: Vec::new(), why: String::new() }); }

fn config(extra: &[u8]) -> Result<Arc<ClientConfig>, String> {
    let mut roots = RootCertStore::empty();
    for pem in [include_bytes!("supabase-2021.pem").as_slice(), include_bytes!("supabase-2025.pem"), extra] {
        for c in CertificateDer::pem_slice_iter(pem) { roots.add(c.map_err(|e| format!("{e:?}"))?).map_err(|e| e.to_string())?; }
    }
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let c = ClientConfig::builder_with_provider(provider).with_protocol_versions(&[&rustls::version::TLS13]).map_err(|e| e.to_string())?
        .with_root_certificates(roots).with_no_client_auth();
    Ok(Arc::new(c))
}
fn fail(s: &mut S, why: impl ToString) -> i32 { s.why = why.to_string(); -1 }
/// Room for `n` bytes of the caller's; also where the answers are.
#[no_mangle] pub extern "C" fn buffer(n: usize) -> *mut u8 { ST.with_borrow_mut(|s| { s.buf.clear(); s.buf.resize(n, 0); s.buf.as_mut_ptr() }) }
#[no_mangle] pub extern "C" fn answer() -> *const u8 { ST.with_borrow(|s| s.buf.as_ptr()) }
#[no_mangle] pub extern "C" fn why() -> i32 { ST.with_borrow_mut(|s| { s.buf = std::mem::take(&mut s.why).into_bytes(); s.buf.len() as i32 }) }
/// The buffer holds the server's name and, for the tests, a root of their own.
#[no_mangle] pub extern "C" fn open(name: usize) -> i32 {
    ST.with_borrow_mut(|s| {
        let b = std::mem::take(&mut s.buf);
        let Ok(host) = std::str::from_utf8(&b[..name]) else { return fail(s, "name") };
        let Ok(host) = ServerName::try_from(host.to_owned()) else { return fail(s, "name") };
        if s.config.is_none() { match config(&b[name..]) { Ok(c) => s.config = Some(c), Err(e) => return fail(s, e) } }
        match ClientConnection::new(s.config.clone().unwrap(), host) {
            Ok(c) => { let id = s.next; s.next += 1; s.conns.insert(id, c); id as i32 }
            Err(e) => fail(s, e),
        }
    })
}
/// n bytes from the wire are in the buffer. Then: plain bytes for the caller are.
#[no_mangle] pub extern "C" fn feed(id: u32, n: usize) -> i32 {
    ST.with_borrow_mut(|s| {
        let b = std::mem::take(&mut s.buf);
        let Some(c) = s.conns.get_mut(&id) else { return fail(s, "gone") };
        let (mut wire, mut out) = (&b[..n], Vec::with_capacity(n));
        while !wire.is_empty() {
            match c.read_tls(&mut wire) { Ok(0) => break, Ok(_) => {}, Err(e) => return fail(s, e) }
            match c.process_new_packets() {
                Ok(io) => { let at = out.len(); out.resize(at + io.plaintext_bytes_to_read(), 0); if let Err(e) = c.reader().read_exact(&mut out[at..]) { return fail(s, e) } }
                Err(e) => return fail(s, e),
            }
        }
        s.buf = out; s.buf.len() as i32
    })
}
/// n plain bytes to send are in the buffer (0: only what TLS itself wants to say). Then: what goes on the wire is.
#[no_mangle] pub extern "C" fn send(id: u32, n: usize) -> i32 {
    ST.with_borrow_mut(|s| {
        let b = std::mem::take(&mut s.buf);
        let Some(c) = s.conns.get_mut(&id) else { return fail(s, "gone") };
        // Nothing of ours goes out before the server has proved who it is.
        if n > 0 && c.is_handshaking() { return fail(s, "handshaking") }
        c.set_buffer_limit(None);
        if let Err(e) = c.writer().write_all(&b[..n]) { return fail(s, e) }
        let mut out = Vec::with_capacity(n + 512);
        while c.wants_write() { if let Err(e) = c.write_tls(&mut out) { return fail(s, e) } }
        s.buf = out; s.buf.len() as i32
    })
}
/// 1 once the server's certificate and name are proved, 0 before.
#[no_mangle] pub extern "C" fn ready(id: u32) -> i32 { ST.with_borrow(|s| s.conns.get(&id).map_or(-1, |c| !c.is_handshaking() as i32)) }
/// Say goodbye; the buffer has it.
#[no_mangle] pub extern "C" fn shut(id: u32) -> i32 {
    ST.with_borrow_mut(|s| { let mut out = Vec::new(); if let Some(mut c) = s.conns.remove(&id) { c.send_close_notify(); while c.wants_write() { if c.write_tls(&mut out).is_err() { break } } } s.buf = out; s.buf.len() as i32 })
}
