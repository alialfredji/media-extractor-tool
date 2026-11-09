"""Bounded HTTPS CONNECT relay. No HTTP proxying, arbitrary ports or private IPs."""

import ipaddress
import re
import select
import socket
import socketserver
import threading
import time

SLOTS = threading.BoundedSemaphore(32)
PAGE = {"youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com",
        "youtu.be", "youtube-nocookie.com", "www.youtube-nocookie.com"}
SUFFIXES = ("ytimg.com", "ggpht.com", "googleusercontent.com", "googlevideo.com")


def allowed(host):
    return host in PAGE or host == "img.youtube.com" or any(
        host == base or host.endswith("." + base) for base in SUFFIXES)


def destinations(host):
    addresses = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
    if not addresses or any(not ipaddress.ip_address(row[4][0]).is_global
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
    with Server(("0.0.0.0", 3128), Relay) as server:
        server.serve_forever()
