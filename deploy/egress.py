"""Bounded HTTPS CONNECT relay. No HTTP proxying, arbitrary ports or private IPs."""

import ipaddress
import os
import re
import select
import socket
import socketserver
import threading
import time

SLOTS = threading.BoundedSemaphore(32)
PAGE = {"youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com",
        "youtu.be", "youtube-nocookie.com", "www.youtube-nocookie.com",
        "instagram.com", "www.instagram.com", "m.instagram.com", "instagr.am", "www.instagr.am", "ig.me",
        "threads.com", "www.threads.com", "threads.net", "www.threads.net",
        "www.linkedin.com", "lnkd.in", "media.licdn.com", "dms.licdn.com"}
SUFFIXES = ("ytimg.com", "ggpht.com", "googleusercontent.com", "googlevideo.com",
            "cdninstagram.com", "fbcdn.net")
DENIED = tuple(ipaddress.ip_network(value) for value in (
    "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16",
    "172.16.0.0/12", "192.0.0.0/24", "192.0.2.0/24", "192.168.0.0/16",
    "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/4", "240.0.0.0/4",
    "2001::/32", "2001:db8::/32", "2001:10::/28", "2001:20::/28", "2002::/16"))


def access_jwks_host(value):
    if not value:
        return None
    if not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.cloudflareaccess\.com", value):
        raise ValueError("Signing-key host must be one exact Cloudflare team hostname")
    return value


AUTH_JWKS_HOST = access_jwks_host(os.environ.get("EXTRACTOR_ACCESS_JWKS_HOST"))


def public_address(value):
    address = ipaddress.ip_address(value)
    if not address.is_global or any(address.version == net.version and address in net for net in DENIED):
        return False
    return address.version == 4 or address in ipaddress.ip_network("2000::/3")


def allowed(host):
    # Exact speech API only; no Groq suffix or manifest-controlled policy.
    return (AUTH_JWKS_HOST is not None and host == AUTH_JWKS_HOST) or host == "api.groq.com" or host in PAGE or host == "img.youtube.com" or any(
        host == base or host.endswith("." + base) for base in SUFFIXES)


def destinations(host):
    addresses = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
    if not addresses or any(not public_address(row[4][0])
                            for row in addresses):
        raise ValueError("Non-public destination")
    return sorted(addresses, key=lambda row: row[0] != socket.AF_INET)


class Relay(socketserver.BaseRequestHandler):
    def handle(self):
        if not SLOTS.acquire(blocking=False):
            return
        upstream = None
        try:
            self.request.settimeout(10)
            header = b""
            while b"\r\n\r\n" not in header:
                chunk = self.request.recv(1024)
                if not chunk or len(header) + len(chunk) > 8192:
                    return
                header += chunk
            first, extra = header.split(b"\r\n\r\n", 1)
            line = first.split(b"\r\n", 1)[0].decode("ascii")
            match = re.fullmatch(r"CONNECT ([a-zA-Z0-9.-]+):443 HTTP/1\.[01]", line)
            if not match or not allowed(match[1].lower()):
                raise ValueError("Rejected destination")
            # Resolve and pin the actual connect address; no second DNS lookup.
            for family, kind, proto, _, address in destinations(match[1].lower()):
                upstream = socket.socket(family, kind, proto)
                upstream.settimeout(10)
                try:
                    upstream.connect(address)
                    break
                except OSError:
                    upstream.close()
                    upstream = None
            if upstream is None:
                raise ValueError("Unreachable destination")
            self.request.sendall(b"HTTP/1.1 200 Connection Established\r\n\r\n")
            if extra:
                upstream.sendall(extra)
            deadline, transferred = time.monotonic() + 300, 0
            while time.monotonic() < deadline:
                ready, _, _ = select.select([self.request, upstream], [], [], 20)
                if not ready:
                    break
                for source in ready:
                    chunk = source.recv(65536)
                    if not chunk:
                        return
                    transferred += len(chunk)
                    if transferred > 1024 * 1024 * 1024:
                        return
                    (upstream if source is self.request else self.request).sendall(chunk)
        except (OSError, ValueError, UnicodeError):
            # Do not log signed provider URLs, credentials or payloads.
            try:
                self.request.sendall(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n")
            except OSError:
                pass
        finally:
            if upstream is not None:
                upstream.close()
            SLOTS.release()


class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True
    request_queue_size = 32

    # Bound threads before accepting work, including clients that send no header.
    def process_request(self, request, client_address):
        if threading.active_count() > 40:
            request.close()
            return
        super().process_request(request, client_address)


if __name__ == "__main__":
    host = os.environ.get("EXTRACTOR_EGRESS_HOST", "0.0.0.0")
    if host not in ("127.0.0.1", "0.0.0.0"):
        raise ValueError("Egress bind host must be loopback or the isolated container listener")
    with Server((host, 3128), Relay) as server:
        server.serve_forever()
