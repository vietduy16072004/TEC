use anyhow::{bail, ensure, Result};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD as B64, Engine};
use serde_json::Value;
use snow::{Builder, TransportState};
use std::{
    io::{Read, Write},
    net::{IpAddr, Ipv4Addr, TcpStream, UdpSocket},
    time::Duration,
};
pub const PORT: u16 = if cfg!(test) && option_env!("TEC_TEST_LINK_PORT").is_some() {
    42660
} else if option_env!("TEC_PRODUCTION_URL").is_some() {
    42658
} else {
    42659
};
const MAX: usize = 5_000_000;
fn builder() -> Builder<'static> {
    Builder::new("Noise_XX_25519_ChaChaPoly_BLAKE2s".parse().unwrap())
}
pub fn keys() -> Result<Vec<u8>> {
    let k = builder().generate_keypair()?;
    Ok([k.private, k.public].concat())
}
pub fn public(keys: &[u8]) -> String {
    B64.encode(&keys[32..])
}
#[cfg(windows)]
pub fn windows_key(path: &std::path::Path) -> Result<Vec<u8>> {
    let exists = path.try_exists()?;
    let input = if exists {
        std::fs::read(path)?
    } else {
        keys()?
    };
    let bytes = protect(&input, exists)?;
    if exists {
        ensure!(bytes.len() == 64, "Invalid identity");
        Ok(bytes)
    } else {
        std::fs::write(path, bytes)?;
        Ok(input)
    }
}
#[cfg(windows)]
pub fn protect(input: &[u8], decrypt: bool) -> Result<Vec<u8>> {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::{Foundation::LocalFree, Security::Cryptography::*};
    let mut input = input.to_vec();
    let blob = CRYPT_INTEGER_BLOB {
        cbData: input.len() as u32,
        pbData: input.as_mut_ptr(),
    };
    let mut out = CRYPT_INTEGER_BLOB::default();
    // DPAPI owns the result buffer until LocalFree.
    let bytes = unsafe {
        let ok = if decrypt {
            CryptUnprotectData(&blob, null_mut(), null(), null(), null(), 1, &mut out)
        } else {
            CryptProtectData(&blob, null(), null(), null(), null(), 1, &mut out)
        };
        if ok == 0 {
            return Err(std::io::Error::last_os_error().into());
        }
        let data = std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec();
        LocalFree(out.pbData.cast());
        data
    };
    Ok(bytes)
}
pub fn vpn(ip: IpAddr) -> bool {
    matches!(ip,IpAddr::V4(v) if v.octets()[0]==100 && (64..=127).contains(&v.octets()[1]))
}
pub fn vpn_ips() -> Vec<String> {
    if_addrs::get_if_addrs()
        .unwrap_or_default()
        .into_iter()
        .filter(|i| vpn(i.ip()))
        .map(|i| i.ip().to_string())
        .collect()
}
pub fn lan(ip: IpAddr) -> bool {
    matches!(ip,IpAddr::V4(v) if v.is_private() || v.is_loopback() || v.is_link_local())
}
pub fn addresses() -> Vec<String> {
    if_addrs::get_if_addrs()
        .unwrap_or_default()
        .into_iter()
        .filter(|i| !i.is_loopback() && lan(i.ip()))
        .map(|i| i.ip().to_string())
        .collect()
}
fn frame(s: &mut TcpStream, bytes: &[u8]) -> Result<()> {
    s.write_all(&(bytes.len() as u16).to_be_bytes())?;
    s.write_all(bytes)?;
    Ok(())
}
fn read(s: &mut TcpStream) -> Result<Vec<u8>> {
    let mut len = [0; 2];
    s.read_exact(&mut len)?;
    let mut b = vec![0; u16::from_be_bytes(len) as usize];
    s.read_exact(&mut b)?;
    Ok(b)
}
pub struct Wire {
    socket: TcpStream,
    state: TransportState,
    pub peer: String,
}
impl Wire {
    pub fn wait_ai(&self) -> Result<()> {
        self.socket
            .set_read_timeout(Some(Duration::from_secs(90)))?;
        Ok(())
    }
    pub fn open(mut s: TcpStream, key: &[u8], expected: Option<&str>) -> Result<Self> {
        s.set_nonblocking(false)?;
        s.set_nodelay(true)?;
        s.set_read_timeout(Some(Duration::from_secs(5)))?;
        s.set_write_timeout(Some(Duration::from_secs(5)))?;
        let builder = builder().local_private_key(&key[..32]);
        let mut hs = if expected.is_some() {
            builder.build_initiator()?
        } else {
            builder.build_responder()?
        };
        let mut buf = [0; 65535];
        while !hs.is_handshake_finished() {
            if hs.is_my_turn() {
                if let (Some(pin), Some(remote)) = (expected, hs.get_remote_static()) {
                    ensure!(B64.encode(remote) == pin, "Wrong PC");
                }
                let n = hs.write_message(&[], &mut buf)?;
                frame(&mut s, &buf[..n])?;
            } else {
                hs.read_message(&read(&mut s)?, &mut buf)?;
            }
        }
        let peer = B64.encode(hs.get_remote_static().unwrap());
        if let Some(pin) = expected {
            ensure!(peer == pin, "Wrong PC");
        }
        Ok(Self {
            socket: s,
            state: hs.into_transport_mode()?,
            peer,
        })
    }
    pub fn send(&mut self, v: &Value) -> Result<()> {
        let data = serde_json::to_vec(v)?;
        ensure!(data.len() <= MAX, "Message too large");
        let mut buf = [0; 65535];
        for chunk in data.chunks(60000).chain(std::iter::once(&[][..])) {
            let n = self.state.write_message(chunk, &mut buf)?;
            frame(&mut self.socket, &buf[..n])?;
        }
        Ok(())
    }
    pub fn recv(&mut self) -> Result<Value> {
        let mut data = Vec::new();
        let mut buf = [0; 65535];
        loop {
            let n = self
                .state
                .read_message(&read(&mut self.socket)?, &mut buf)?;
            if n == 0 {
                break;
            }
            ensure!(data.len() + n <= MAX, "Message too large");
            data.extend_from_slice(&buf[..n]);
        }
        Ok(serde_json::from_slice(&data)?)
    }
}
pub fn connect(ips: &[String], pin: &str, key: &[u8]) -> Result<(Wire, String)> {
    let try_host = |ip: IpAddr| -> Result<Wire> {
        ensure!(lan(ip) || vpn(ip), "Private networks only");
        let s = TcpStream::connect_timeout(&(ip, PORT).into(), Duration::from_millis(900))?;
        Wire::open(s, key, Some(pin))
    };
    for addr in ips.iter().take(6) {
        if let Ok(ip) = addr.parse() {
            if let Ok(w) = try_host(ip) {
                return Ok((w, addr.clone()));
            }
        }
    }
    let udp = UdpSocket::bind("0.0.0.0:0")?;
    udp.set_broadcast(true)?;
    udp.set_read_timeout(Some(Duration::from_millis(900)))?;
    udp.send_to(b"TEC5?", (Ipv4Addr::BROADCAST, PORT))?;
    for _ in 0..6 {
        let mut b = [0; 64];
        let Ok((n, addr)) = udp.recv_from(&mut b) else {
            break;
        };
        if b[..n] == *pin.as_bytes() {
            if let Ok(w) = try_host(addr.ip()) {
                return Ok((w, addr.ip().to_string()));
            }
        }
    }
    bail!("PC unavailable. Check Wi-Fi, VPN and device pairing.")
}
