//! Requests to addresses people have typed in: only to the public internet, so that nobody reaches through the server what
//! stands next to it.

use reqwest::{Client, Url, redirect};
use std::{
    net::{IpAddr, Ipv6Addr, SocketAddr},
    time::Duration,
};

pub(crate) const NOT_PUBLIC: &str =
    "The address must begin with https:// and be open to the internet.";
pub(crate) const INSIDE: &str = "For the server of Domovoi this address is inside its own network. If the server is yours, add the host to TRUSTED_HOSTS in its settings.";
pub(crate) const SILENT: &str = "The address does not answer.";

/// A development build also talks to the computer it runs on.
const LOCAL: bool = cfg!(debug_assertions);

fn public(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            let [a, b, c, _] = v4.octets();
            !(v4.is_private()
                || v4.is_loopback()
                || v4.is_link_local()
                || v4.is_documentation()
                || a == 0
                || a >= 224
                || (a == 100 && (64..128).contains(&b))
                || (a == 192 && b == 0 && c == 0)
                || (a == 198 && (18..20).contains(&b)))
        }
        IpAddr::V6(v6) => {
            if let Some(v4) = v6.to_ipv4_mapped() {
                return public(v4.into());
            }
            let [a, b, ..] = v6.segments();
            // Of what is given out, without the ranges that carry other addresses inside.
            (0x2000..0x4000).contains(&a)
                && a != 0x2002
                && !(a == 0x2001 && (b < 0x200 || b == 0xdb8))
        }
    }
}

/// A client that goes only to the address and does not follow redirects. The name is looked up once, here, so it cannot
/// change its mind between the check and the request. `trusted` are hosts that may be next to the server: only their usual
/// port, the others belong to something else.
pub(crate) async fn client(
    address: &str,
    timeout: Duration,
    trusted: &[String],
) -> Result<(Client, Url), &'static str> {
    let url = Url::parse(address.trim()).map_err(|_| NOT_PUBLIC)?;
    let host = url.host_str().ok_or(NOT_PUBLIC)?.to_owned();
    let bare = host
        .trim_start_matches('[')
        .trim_end_matches(']')
        .to_owned();
    let port = url.port_or_known_default().ok_or(NOT_PUBLIC)?;
    let found: Vec<SocketAddr> = tokio::net::lookup_host((bare.as_str(), port))
        .await
        .map_err(|_| SILENT)?
        .collect();
    let home = |ip: IpAddr| ip.is_loopback() || ip == IpAddr::V6(Ipv6Addr::LOCALHOST);
    let local = LOCAL && !found.is_empty() && found.iter().all(|a| home(a.ip()));
    let secure = url.scheme() == "https";
    if !url.username().is_empty() || url.password().is_some() || !(local || secure) {
        return Err(NOT_PUBLIC);
    }
    let known = port == 443 && trusted.contains(&host);
    if !(local || known || found.iter().all(|a| public(a.ip()))) {
        return Err(INSIDE);
    }
    let client = Client::builder()
        .no_proxy()
        .redirect(redirect::Policy::none())
        .timeout(timeout)
        .resolve_to_addrs(&host, &found)
        .user_agent("Domovoi")
        .build()
        .map_err(|_| SILENT)?;
    Ok((client, url))
}

/// The body of an answer, up to a size: the rest is not read.
pub(crate) async fn body(mut response: reqwest::Response, most: usize) -> Option<String> {
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.ok()? {
        bytes.extend_from_slice(&chunk);
        if bytes.len() > most {
            bytes.truncate(most);
            break;
        }
    }
    Some(String::from_utf8_lossy(&bytes).into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_public_addresses_are_outside() {
        for ip in ["8.8.8.8", "2606:4700::1111", "::ffff:1.1.1.1"] {
            assert!(public(ip.parse().unwrap()), "{ip}");
        }
        for ip in [
            "127.0.0.1",
            "10.0.0.1",
            "172.16.0.1",
            "192.168.1.1",
            "169.254.169.254",
            "100.64.0.1",
            "0.0.0.0",
            "224.0.0.1",
            "198.18.0.1",
            "::1",
            "::",
            "fd00::1",
            "fe80::1",
            "::ffff:10.0.0.1",
            "64:ff9b::a00:1",
            "2002:a00:1::",
            "2001:db8::1",
        ] {
            assert!(!public(ip.parse().unwrap()), "{ip}");
        }
    }

    #[tokio::test]
    async fn a_plain_or_a_private_address_is_refused() {
        for address in [
            "http://8.8.8.8/x",
            "https://10.0.0.1/x",
            "https://me:pass@8.8.8.8/",
            "ftp://8.8.8.8",
            "blog",
        ] {
            assert!(
                client(address, Duration::from_secs(1), &[]).await.is_err(),
                "{address}"
            );
        }
    }

    #[tokio::test]
    async fn a_trusted_host_may_be_inside() {
        let trusted = ["10.0.0.1".to_owned()];
        let ask = |address| client(address, Duration::from_secs(1), &trusted);
        assert!(ask("https://10.0.0.1/x").await.is_ok());
        assert_eq!(ask("https://10.0.0.1:8443/x").await.err(), Some(INSIDE));
        assert_eq!(ask("https://10.0.0.2/x").await.err(), Some(INSIDE));
        assert_eq!(ask("http://10.0.0.1/x").await.err(), Some(NOT_PUBLIC));
    }
}
